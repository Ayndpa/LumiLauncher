//! 小文件尾对冲、内存缓冲落盘、结构/SHA-1 校验与断点元信息。

use super::*;

impl Downloader {
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn attempt_hedged_small(
        &self,
        cand: &PlannedCandidate,
        item: &DownloadItem,
        cancel: &CancellationToken,
        counters: &Arc<Counters>,
        credit: &mut Credit<'_>,
        hedge_delay: Duration,
        tail_hedger: &Arc<BatchTailHedger>,
    ) -> Option<Result<u64, AttemptError>> {
        let engine = self.engine.as_ref()?;
        let size = item.size?;
        if size == 0 || size > TAIL_HEDGE_MAX_FILE_BYTES {
            return None;
        }
        let part = part_path(&item.path);
        if fs::metadata(&part).await.is_ok() {
            return None;
        }
        let permits_needed =
            u32::try_from(size.div_ceil(SMALL_FILE_THRESHOLD as u64).clamp(1, 2)).unwrap_or(1);
        let mem_permit = engine
            .mem_budget
            .clone()
            .try_acquire_many_owned(permits_needed)
            .ok()?;

        if let Some(parent) = item.path.parent()
            && let Err(e) = fs::create_dir_all(parent).await
        {
            return Some(Err(AttemptError::retry(format!("无法创建目录：{e}"))));
        }
        if let Some(p) = &self.pause
            && p.is_paused()
        {
            return Some(Err(AttemptError::Paused));
        }
        if cancel.is_cancelled() {
            return Some(Err(AttemptError::Cancelled));
        }

        let _transfer_guard = engine.metrics().begin_transfer();
        let _net_permit = match engine.acquire_net(self.priority, cancel).await {
            Some(p) => p,
            None => return Some(Err(AttemptError::Cancelled)),
        };
        let bundle = engine.bundle();
        let primary_client = bundle.next_h2_download(engine.next_h2_shard());
        let primary_rx = Arc::new(AtomicU64::new(0));
        let mut p_fut = Box::pin(self.fetch_small_into_ram(
            primary_client,
            cand,
            item,
            size,
            cancel,
            counters,
            &primary_rx,
        ));

        let mut wait_dur = hedge_delay;
        let winner_res = loop {
            let timer = tokio::time::sleep(wait_dur);
            tokio::pin!(timer);

            let first_outcome = tokio::select! {
                res = &mut p_fut => Some(res),
                () = &mut timer => None,
                () = async {
                    if let Some(p) = &self.pause {
                        p.paused_signal().await;
                    } else {
                        std::future::pending::<()>().await;
                    }
                } => return Some(Err(AttemptError::Paused)),
                () = cancel.cancelled() => return Some(Err(AttemptError::Cancelled)),
            };

            if let Some(res) = first_outcome {
                break res;
            }

            let sni_blocked = url_host(&cand.url).is_some_and(|h| engine.doh().is_sni_blocked(&h));
            if engine.is_metered()
                || engine.effective_speed_limit_kib() > 0
                || sni_blocked
                || primary_rx.load(Ordering::Acquire) >= size.saturating_mul(3) / 4
            {
                break tokio::select! {
                    res = &mut p_fut => res,
                    () = async {
                        if let Some(p) = &self.pause {
                            p.paused_signal().await;
                        } else {
                            std::future::pending::<()>().await;
                        }
                    } => Err(AttemptError::Paused),
                    () = cancel.cancelled() => Err(AttemptError::Cancelled),
                };
            }

            let done_now = counters.done_files.load(Ordering::Relaxed);
            if !tail_hedger.is_tail_window(done_now) {
                wait_dur = Duration::from_millis(200);
                continue;
            }

            let Some(hedge_permit) = engine.try_acquire_net(self.priority) else {
                break tokio::select! {
                    res = &mut p_fut => res,
                    () = async {
                        if let Some(p) = &self.pause {
                            p.paused_signal().await;
                        } else {
                            std::future::pending::<()>().await;
                        }
                    } => Err(AttemptError::Paused),
                    () = cancel.cancelled() => Err(AttemptError::Cancelled),
                };
            };

            if !tail_hedger.try_claim_hedge_slot() {
                drop(hedge_permit);
                break tokio::select! {
                    res = &mut p_fut => res,
                    () = async {
                        if let Some(p) = &self.pause {
                            p.paused_signal().await;
                        } else {
                            std::future::pending::<()>().await;
                        }
                    } => Err(AttemptError::Paused),
                    () = cancel.cancelled() => Err(AttemptError::Cancelled),
                };
            }

            engine.tail_hedges_launched.fetch_add(1, Ordering::Relaxed);
            let hedge_rx = Arc::new(AtomicU64::new(0));
            let mut h_fut = Box::pin(self.fetch_small_into_ram(
                bundle.spare,
                cand,
                item,
                size,
                cancel,
                counters,
                &hedge_rx,
            ));
            enum Branch {
                Primary(Result<RamFetchResult, AttemptError>),
                Hedge(Result<RamFetchResult, AttemptError>),
            }
            let first = tokio::select! {
                res = &mut p_fut => Branch::Primary(res),
                res = &mut h_fut => Branch::Hedge(res),
                () = async {
                    if let Some(p) = &self.pause {
                        p.paused_signal().await;
                    } else {
                        std::future::pending::<()>().await;
                    }
                } => return Some(Err(AttemptError::Paused)),
                () = cancel.cancelled() => return Some(Err(AttemptError::Cancelled)),
            };
            let race_res = match first {
                Branch::Primary(Ok(ok)) => Ok(ok),
                Branch::Hedge(Ok(ok)) => {
                    tail_hedger.record_hedge_win();
                    engine.tail_hedges_won.fetch_add(1, Ordering::Relaxed);
                    engine.metrics().push_event(
                        TransferMetricEventKind::WatchdogRecovery,
                        "批尾小文件对冲命中，已绕过慢连接",
                    );
                    Ok(ok)
                }
                Branch::Primary(Err(err)) => {
                    if matches!(err, AttemptError::Paused | AttemptError::Cancelled) {
                        Err(err)
                    } else {
                        let second = tokio::select! {
                            res = &mut h_fut => res,
                            () = async {
                                if let Some(p) = &self.pause {
                                    p.paused_signal().await;
                                } else {
                                    std::future::pending::<()>().await;
                                }
                            } => return Some(Err(AttemptError::Paused)),
                            () = cancel.cancelled() => return Some(Err(AttemptError::Cancelled)),
                        };
                        match second {
                            Ok(ok) => {
                                tail_hedger.record_hedge_win();
                                engine.tail_hedges_won.fetch_add(1, Ordering::Relaxed);
                                engine.metrics().push_event(
                                    TransferMetricEventKind::WatchdogRecovery,
                                    "批尾小文件对冲命中，已绕过慢连接",
                                );
                                Ok(ok)
                            }
                            Err(_) => Err(err),
                        }
                    }
                }
                Branch::Hedge(Err(err)) => {
                    if matches!(err, AttemptError::Paused | AttemptError::Cancelled) {
                        Err(err)
                    } else {
                        tokio::select! {
                            res = &mut p_fut => res,
                            () = async {
                                if let Some(p) = &self.pause {
                                    p.paused_signal().await;
                                } else {
                                    std::future::pending::<()>().await;
                                }
                            } => return Some(Err(AttemptError::Paused)),
                            () = cancel.cancelled() => return Some(Err(AttemptError::Cancelled)),
                        }
                    }
                }
            };
            drop(hedge_permit);
            break race_res;
        };

        drop(mem_permit);
        let fetched = match winner_res {
            Ok(ok) => ok,
            Err(e) => return Some(Err(e)),
        };
        let ram_len = fetched.bytes.len() as u64;
        if let Err(e) =
            commit_ram_buffer_to_disk(item, &part, &fetched.bytes, Some(engine), cancel).await
        {
            return Some(Err(e));
        }
        credit.sync_to(ram_len);
        let _ = (&fetched.ttfb_ms, &fetched.elapsed_secs);
        Some(Ok(fetched.received))
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) async fn fetch_small_into_ram(
        &self,
        client: Client,
        cand: &PlannedCandidate,
        item: &DownloadItem,
        expected_size: u64,
        cancel: &CancellationToken,
        counters: &Arc<Counters>,
        branch_rx: &Arc<AtomicU64>,
    ) -> Result<RamFetchResult, AttemptError> {
        struct RamMeter<'a>(usize, Option<&'a DownloadEngine>);
        impl Drop for RamMeter<'_> {
            fn drop(&mut self) {
                if self.0 > 0
                    && let Some(e) = self.1
                {
                    e.metrics().sub_mem_bytes(self.0);
                }
            }
        }

        let url = cand.url.as_str();
        let req_host = url_host(url);
        let req_started = Instant::now();
        let _h2_guard = self.engine.as_ref().map(|e| e.metrics().begin_h2_stream());

        let (response, final_url) = send_attempt_request(
            &client,
            cand,
            None,
            None,
            self.host_header.as_ref(),
            self.engine.as_deref(),
        )
        .await
        .map_err(|err| {
            classify_send_request_error(err, req_host.as_deref(), cand, self.engine.as_deref())
        })?;

        let ttfb_ms = req_started.elapsed().as_secs_f64() * 1000.0;
        if let Some(engine) = &self.engine
            && let Some(h) = url_host(&final_url).or(req_host.clone())
        {
            engine.doh().report_connect_ok(&h);
        }

        let status = response.status();
        let code = status.as_u16();
        let authorized = self.host_header.as_ref().filter(|h| h.applies_to(url));
        if status == StatusCode::TOO_MANY_REQUESTS {
            let wait = parse_retry_after(response.headers());
            let host_str = req_host.as_deref().unwrap_or("下载源");
            if let Some(e) = &self.engine {
                e.metrics().push_event(
                    TransferMetricEventKind::RateLimitCooldown,
                    format!("{host_str} 触发 429 限流，等待退避"),
                );
            }
            return Err(AttemptError::Retry {
                reason: format!("服务器返回 {status}"),
                delay_override: Some(wait),
                use_spare_next: false,
                stall_bump: false,
                connect_failed: false,
                diagnosis: Some(FailureDiagnosis::rate_limited_429(host_str)),
                http_status: Some(code),
            });
        }
        if !status.is_success() {
            if is_retryable(status) {
                return Err(AttemptError::Retry {
                    reason: format!("服务器返回 {status}"),
                    delay_override: None,
                    use_spare_next: false,
                    stall_bump: false,
                    connect_failed: false,
                    diagnosis: None,
                    http_status: Some(code),
                });
            }
            if authorized.is_some()
                && matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
            {
                let msg = format!("{DENIED_PREFIX}（服务器返回 {status}）");
                return Err(AttemptError::NextUrl {
                    diagnosis: Some(FailureDiagnosis::auth_denied(req_host.clone(), msg.clone())),
                    reason: msg,
                    http_status: Some(code),
                });
            }
            let msg = format!("服务器返回 {status}");
            let diag = matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
                .then(|| FailureDiagnosis::auth_denied(req_host.clone(), msg.clone()));
            return Err(AttemptError::NextUrl {
                reason: msg,
                diagnosis: diag,
                http_status: Some(code),
            });
        }

        let is_binary = is_binary_target(&item.path);
        if is_binary
            && response
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|ct| {
                    ct.trim_start()
                        .to_ascii_lowercase()
                        .starts_with("text/html")
                })
        {
            return Err(AttemptError::next_url(format!(
                "{STRUCTURE_MISMATCH}下载源返回了 HTML 网页而非目标文件"
            )));
        }

        let stream_started = Instant::now();
        let mut buf = Vec::with_capacity(expected_size.min(256 * 1024) as usize);
        let mut ram_meter = RamMeter(0, self.engine.as_deref());
        let mut hashers = LiveHashers::from_item(item);
        let mut body = response.bytes_stream();
        let stall_timeout = Duration::from_secs(STALL_TIMEOUTS_SECS[0]);

        while let Some(step) = tokio::time::timeout(stall_timeout, body.next())
            .await
            .map_err(|_| AttemptError::Retry {
                reason: "接收数据长时间停滞，准备重连".to_owned(),
                delay_override: Some(Duration::from_millis(200)),
                use_spare_next: true,
                stall_bump: true,
                connect_failed: false,
                diagnosis: None,
                http_status: None,
            })?
        {
            let chunk = step.map_err(|e| AttemptError::retry(format!("下载中断：{e}")))?;
            if let Some(engine) = &self.engine
                && !engine.throttle().consume(chunk.len(), cancel).await
            {
                return Err(AttemptError::Cancelled);
            }
            if buf.len().saturating_add(chunk.len()) as u64 > expected_size {
                return Err(AttemptError::retry(
                    "收到的内容比预期大，可能不是正确的文件",
                ));
            }
            hashers.update(&chunk);
            buf.extend_from_slice(&chunk);
            ram_meter.0 += chunk.len();
            let len_u64 = chunk.len() as u64;
            branch_rx.fetch_add(len_u64, Ordering::Release);
            counters.live_received.fetch_add(len_u64, Ordering::Relaxed);
            if let Some(engine) = &self.engine {
                engine.metrics().add_mem_bytes(chunk.len());
                engine.metrics().record_rx(len_u64);
            }
        }

        if is_binary && looks_like_html_payload(&buf) {
            return Err(AttemptError::next_url(format!(
                "{STRUCTURE_MISMATCH}下载源返回了 HTML 劫持页面"
            )));
        }
        if buf.len() as u64 != expected_size {
            return Err(AttemptError::retry(format!(
                "{SIZE_MISMATCH}应为 {expected_size} 字节，实际 {} 字节",
                buf.len()
            )));
        }
        let computed = hashers.finalize();
        if let Err(reason) = computed.verify_item(item) {
            return Err(AttemptError::retry(reason));
        }
        if !item.has_strong_hash()
            && let Err(reason) = verify_structure_bytes(&buf, &item.path)
        {
            return Err(AttemptError::retry(reason));
        }

        let received = buf.len() as u64;
        let elapsed_secs = stream_started.elapsed().as_secs_f64();
        drop(ram_meter);
        Ok(RamFetchResult {
            bytes: buf,
            ttfb_ms,
            received,
            elapsed_secs,
        })
    }
}

pub(super) struct RamFetchResult {
    bytes: Vec<u8>,
    ttfb_ms: f64,
    received: u64,
    elapsed_secs: f64,
}

pub(super) fn classify_send_request_error(
    err: RedirectSendError,
    req_host: Option<&str>,
    cand: &PlannedCandidate,
    engine: Option<&DownloadEngine>,
) -> AttemptError {
    match err {
        RedirectSendError::Protocol(msg) => {
            let _ = cand;
            AttemptError::next_url(msg)
        }
        RedirectSendError::Request {
            url: failed_url,
            source,
        } => {
            let failed_host = url_host(&failed_url).or_else(|| req_host.map(str::to_owned));
            if let Some(eng) = engine {
                // 快切代理 0ms 自愈：建连出错立刻复查一次系统代理，若刚变更则用新池瞬间重试
                if source.is_connect() && eng.refresh_proxy_if_changed().is_some() {
                    return AttemptError::Retry {
                        reason: "检测到系统代理刚刚切换，已重建连接并重试".to_owned(),
                        delay_override: Some(Duration::from_millis(30)),
                        use_spare_next: true,
                        stall_bump: false,
                        connect_failed: false,
                        diagnosis: None,
                        http_status: None,
                    };
                }
                if let Some(h) = failed_host.as_deref() {
                    match eng.doh().report_connect_failure(h, &source) {
                        TransportDnsAction::SniBlockedSwitchSource => {
                            let diag = classify_reqwest_error(
                                &source,
                                Some(h),
                                Some(eng.doh()),
                                eng.proxy_mode(),
                            );
                            eng.metrics().push_event(
                                TransferMetricEventKind::SniBypass,
                                format!("{h} 握手重置，自动切换备选源"),
                            );
                            return AttemptError::NextUrl {
                                reason: format!("{}（已切换备选源）", diag.summary),
                                diagnosis: Some(diag),
                                http_status: None,
                            };
                        }
                        TransportDnsAction::RetryOnceSingleStream => {
                            let diag = classify_reqwest_error(
                                &source,
                                Some(h),
                                Some(eng.doh()),
                                eng.proxy_mode(),
                            );
                            return AttemptError::Retry {
                                reason: diag.summary.clone(),
                                delay_override: Some(Duration::from_millis(80)),
                                use_spare_next: true,
                                stall_bump: false,
                                connect_failed: true,
                                diagnosis: Some(diag),
                                http_status: None,
                            };
                        }
                        TransportDnsAction::None => {}
                    }
                }
                let diag = classify_reqwest_error(
                    &source,
                    failed_host.as_deref(),
                    Some(eng.doh()),
                    eng.proxy_mode(),
                );
                return AttemptError::Retry {
                    reason: diag.summary.clone(),
                    delay_override: None,
                    use_spare_next: false,
                    stall_bump: false,
                    connect_failed: true,
                    diagnosis: Some(diag),
                    http_status: None,
                };
            }
            AttemptError::Retry {
                reason: format!("连接失败：{source}"),
                delay_override: None,
                use_spare_next: false,
                stall_bump: false,
                connect_failed: true,
                diagnosis: None,
                http_status: None,
            }
        }
    }
}

pub(super) async fn commit_ram_buffer_to_disk(
    item: &DownloadItem,
    part: &Path,
    buf: &[u8],
    engine: Option<&DownloadEngine>,
    cancel: &CancellationToken,
) -> Result<(), AttemptError> {
    let mut disk_guard = engine.map(|e| e.metrics().begin_disk_write());
    let _disk_permit = if let Some(eng) = engine {
        Some(
            eng.acquire_disk(cancel)
                .await
                .ok_or(AttemptError::Cancelled)?,
        )
    } else {
        None
    };
    if let Some(g) = disk_guard.as_mut() {
        g.mark_active();
    }

    let started = Instant::now();
    let mut file = fs::File::create(part)
        .await
        .map_err(|e| AttemptError::retry(format!("无法保存临时文件：{e}")))?;
    file.write_all(buf)
        .await
        .map_err(|e| AttemptError::retry(format!("写入文件失败：{e}")))?;
    file.flush()
        .await
        .map_err(|e| AttemptError::retry(format!("刷新文件失败：{e}")))?;
    drop(file);
    if let Err(err) = rename_with_win_retry(part, &item.path, cancel).await {
        remove_quietly(part, cancel).await;
        if err.kind() == io::ErrorKind::Interrupted {
            return Err(AttemptError::Cancelled);
        }
        let diag = classify_io_error(&err);
        return Err(AttemptError::Retry {
            reason: format!("{}（{err}）", diag.summary),
            delay_override: None,
            use_spare_next: false,
            stall_bump: false,
            connect_failed: false,
            diagnosis: Some(diag),
            http_status: None,
        });
    }
    remove_quietly(&part_etag_path(&item.path), cancel).await;
    if let Some(eng) = engine {
        eng.record_disk_write_ms(started.elapsed().as_secs_f64() * 1000.0, buf.len() as u64);
        if let Some(sha1) = &item.sha1 {
            eng.hydrator()
                .record_file_async(item.path.clone(), sha1.clone(), buf.len() as u64)
                .await;
        }
    }
    Ok(())
}

pub(super) async fn finish_file(
    part: &Path,
    item: &DownloadItem,
    precomputed_sha1: Option<&str>,
    engine: Option<&DownloadEngine>,
    cancel: &CancellationToken,
) -> Result<(), AttemptError> {
    let precomputed = ComputedHashes {
        sha1: precomputed_sha1.map(str::to_owned),
        ..Default::default()
    };
    finish_file_with_hashes(part, item, &precomputed, engine, cancel).await
}

pub(super) async fn finish_file_with_hashes(
    part: &Path,
    item: &DownloadItem,
    precomputed: &ComputedHashes,
    engine: Option<&DownloadEngine>,
    cancel: &CancellationToken,
) -> Result<(), AttemptError> {
    match verify_with_precomputed_hashes(part, item, precomputed).await {
        Ok(Ok(())) => {}
        Ok(Err(mismatch)) => {
            remove_quietly(part, cancel).await;
            remove_quietly(&part_etag_path(&item.path), cancel).await;
            return Err(AttemptError::retry(mismatch));
        }
        Err(error) => return Err(AttemptError::retry(format!("无法读取下载的文件：{error}"))),
    }

    let mut disk_guard = engine.map(|e| e.metrics().begin_disk_write());
    let _disk_permit = if let Some(eng) = engine {
        Some(
            eng.acquire_disk(cancel)
                .await
                .ok_or(AttemptError::Cancelled)?,
        )
    } else {
        None
    };
    if let Some(g) = disk_guard.as_mut() {
        g.mark_active();
    }

    let started = Instant::now();
    let res = rename_with_win_retry(part, &item.path, cancel).await;
    if let Some(eng) = engine {
        eng.record_disk_write_ms(started.elapsed().as_secs_f64() * 1000.0, 0);
        if res.is_ok()
            && let Some(sha1) = &item.sha1
        {
            let size = fs::metadata(&item.path).await.map_or(0, |m| m.len());
            eng.hydrator()
                .record_file_async(item.path.clone(), sha1.clone(), size)
                .await;
        }
    }
    if res.is_ok() {
        remove_quietly(&part_etag_path(&item.path), cancel).await;
    }
    res.map_err(|e| {
        if e.kind() == io::ErrorKind::Interrupted {
            AttemptError::Cancelled
        } else {
            let diag = classify_io_error(&e);
            AttemptError::Retry {
                reason: format!("{}（{e}）", diag.summary),
                delay_override: None,
                use_spare_next: false,
                stall_bump: false,
                connect_failed: false,
                diagnosis: Some(diag),
                http_status: None,
            }
        }
    })
}

#[derive(Default)]
pub(crate) struct LiveHashers {
    pub(crate) sha1: Option<Sha1>,
    pub(crate) sha256: Option<sha2::Sha256>,
    pub(crate) sha512: Option<sha2::Sha512>,
}

#[derive(Default, Clone)]
pub(crate) struct ComputedHashes {
    pub(crate) sha1: Option<String>,
    pub(crate) sha256: Option<String>,
    pub(crate) sha512: Option<String>,
}

impl LiveHashers {
    pub(crate) fn from_item(item: &DownloadItem) -> Self {
        Self::new(
            item.sha1.is_some(),
            item.sha256.is_some(),
            item.sha512.is_some(),
        )
    }

    pub(crate) fn new(need_sha1: bool, need_sha256: bool, need_sha512: bool) -> Self {
        Self {
            sha1: need_sha1.then(Sha1::new),
            sha256: need_sha256.then(sha2_new_256),
            sha512: need_sha512.then(sha2_new_512),
        }
    }

    pub(crate) fn update(&mut self, data: &[u8]) {
        if let Some(h) = self.sha1.as_mut() {
            h.update(data);
        }
        if let Some(h) = self.sha256.as_mut() {
            sha2_update_256(h, data);
        }
        if let Some(h) = self.sha512.as_mut() {
            sha2_update_512(h, data);
        }
    }

    pub(crate) fn finalize(self) -> ComputedHashes {
        ComputedHashes {
            sha1: self.sha1.map(|h| to_hex(&h.finalize())),
            sha256: self.sha256.map(|h| to_hex(&sha2_finalize_256(h))),
            sha512: self.sha512.map(|h| to_hex(&sha2_finalize_512(h))),
        }
    }
}

impl ComputedHashes {
    pub(crate) fn verify_item(&self, item: &DownloadItem) -> Result<(), String> {
        if let Some(expected) = &item.sha1 {
            let actual = self.sha1.as_deref().unwrap_or("");
            if !actual.eq_ignore_ascii_case(expected) {
                return Err(format!("{SHA1_MISMATCH}应为 {expected}，实际 {actual}"));
            }
        }
        if let Some(expected) = &item.sha256 {
            let actual = self.sha256.as_deref().unwrap_or("");
            if !actual.eq_ignore_ascii_case(expected) {
                return Err(format!("{SHA256_MISMATCH}应为 {expected}，实际 {actual}"));
            }
        }
        if let Some(expected) = &item.sha512 {
            let actual = self.sha512.as_deref().unwrap_or("");
            if !actual.eq_ignore_ascii_case(expected) {
                return Err(format!("{SHA512_MISMATCH}应为 {expected}，实际 {actual}"));
            }
        }
        Ok(())
    }
}

fn sha2_new_256() -> sha2::Sha256 {
    <sha2::Sha256 as sha2::Digest>::new()
}

fn sha2_new_512() -> sha2::Sha512 {
    <sha2::Sha512 as sha2::Digest>::new()
}

fn sha2_update_256(h: &mut sha2::Sha256, data: &[u8]) {
    sha2::Digest::update(h, data);
}

fn sha2_update_512(h: &mut sha2::Sha512, data: &[u8]) {
    sha2::Digest::update(h, data);
}

fn sha2_finalize_256(h: sha2::Sha256) -> [u8; 32] {
    sha2::Digest::finalize(h).into()
}

fn sha2_finalize_512(h: sha2::Sha512) -> [u8; 64] {
    sha2::Digest::finalize(h).into()
}

pub(super) async fn verify_with_precomputed_hashes(
    path: &Path,
    item: &DownloadItem,
    precomputed: &ComputedHashes,
) -> io::Result<Result<(), String>> {
    let len = fs::metadata(path).await?.len();
    if let Some(size) = item.size
        && len != size
    {
        return Ok(Err(format!(
            "{SIZE_MISMATCH}应为 {size} 字节，实际 {len} 字节"
        )));
    }
    if item.has_strong_hash() {
        let need_sha1 = item.sha1.is_some() && precomputed.sha1.is_none();
        let need_sha256 = item.sha256.is_some() && precomputed.sha256.is_none();
        let need_sha512 = item.sha512.is_some() && precomputed.sha512.is_none();
        let mut computed = precomputed.clone();
        if need_sha1 || need_sha256 || need_sha512 {
            let path = path.to_path_buf();
            let freshly = tokio::task::spawn_blocking(move || {
                let mut file = std::fs::File::open(&path)?;
                let mut hashers = LiveHashers::new(need_sha1, need_sha256, need_sha512);
                let mut buffer = vec![0u8; 64 * 1024];
                loop {
                    let n = file.read(&mut buffer)?;
                    if n == 0 {
                        break;
                    }
                    hashers.update(&buffer[..n]);
                }
                io::Result::Ok(hashers.finalize())
            })
            .await
            .map_err(io::Error::other)??;
            if computed.sha1.is_none() {
                computed.sha1 = freshly.sha1;
            }
            if computed.sha256.is_none() {
                computed.sha256 = freshly.sha256;
            }
            if computed.sha512.is_none() {
                computed.sha512 = freshly.sha512;
            }
        }
        return Ok(computed.verify_item(item));
    }
    if let Err(reason) = verify_structure_file(path, &item.path, len).await? {
        return Ok(Err(reason));
    }
    Ok(Ok(()))
}

pub(super) async fn verify(path: &Path, item: &DownloadItem) -> io::Result<Result<(), String>> {
    verify_with_precomputed_hashes(path, item, &ComputedHashes::default()).await
}

pub(super) async fn is_valid_existing(item: &DownloadItem, quick: bool) -> bool {
    let Ok(metadata) = fs::metadata(&item.path).await else {
        return false;
    };
    if quick && let Some(size) = item.size {
        return metadata.len() == size;
    }
    matches!(verify(&item.path, item).await, Ok(Ok(())))
}

pub(crate) fn is_binary_target(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    matches!(
        ext.as_deref(),
        Some(
            "jar" | "zip" | "mrpack" | "exe" | "dll" | "so" | "gz" | "xz" | "png" | "ogg" | "class"
        )
    )
}

pub(crate) fn looks_like_html_payload(bytes: &[u8]) -> bool {
    let trimmed = bytes.trim_ascii_start();
    if trimmed.is_empty() {
        return false;
    }
    let prefix = trimmed.get(..16).unwrap_or(trimmed).to_ascii_lowercase();
    prefix.starts_with(b"<!doctype html") || prefix.starts_with(b"<html")
}

/// 内存内微秒级结构验尸（仅用于无强哈希文件）。
pub(crate) fn verify_structure_bytes(bytes: &[u8], target: &Path) -> Result<(), String> {
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("jar" | "zip" | "mrpack") => verify_zip_eocd(bytes, bytes.len() as u64),
        Some("json") => serde_json::from_slice::<serde::de::IgnoredAny>(bytes)
            .map(|_| ())
            .map_err(|e| format!("{STRUCTURE_MISMATCH}JSON 语法损坏：{e}")),
        Some("xml") => verify_xml_bytes(bytes),
        _ => Ok(()),
    }
}

/// 磁盘大文件微秒级结构验尸（只读头/尾 64 KiB，绝不二次全盘重读，JSON/XML 上限读 8 MiB）。
pub(super) async fn verify_structure_file(
    path: &Path,
    target: &Path,
    len: u64,
) -> io::Result<Result<(), String>> {
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("jar" | "zip" | "mrpack") => {
            if len < 22 {
                return Ok(Err(format!("{STRUCTURE_MISMATCH}压缩包过短（{len} 字节）")));
            }
            let mut file = fs::File::open(path).await?;
            let mut head = [0u8; 4];
            file.read_exact(&mut head).await?;
            if &head != b"PK\x03\x04" {
                return Ok(Err(format!("{STRUCTURE_MISMATCH}缺少 ZIP PK 文件头")));
            }
            let tail_len = usize::try_from(len.min(65_557)).unwrap_or(65_557);
            file.seek(io::SeekFrom::End(-(tail_len as i64))).await?;
            let mut tail = vec![0u8; tail_len];
            file.read_exact(&mut tail).await?;
            Ok(find_and_validate_eocd(&tail, len))
        }
        Some("json") if len <= 8 * 1024 * 1024 => {
            let bytes = fs::read(path).await?;
            Ok(serde_json::from_slice::<serde::de::IgnoredAny>(&bytes)
                .map(|_| ())
                .map_err(|e| format!("{STRUCTURE_MISMATCH}JSON 语法损坏：{e}")))
        }
        Some("xml") => {
            let mut file = fs::File::open(path).await?;
            let read_len = usize::try_from(len.min(512)).unwrap_or(512);
            let mut head = vec![0u8; read_len];
            file.read_exact(&mut head).await?;
            Ok(verify_xml_bytes(&head))
        }
        _ => Ok(Ok(())),
    }
}

pub(super) fn verify_zip_eocd(bytes: &[u8], total_len: u64) -> Result<(), String> {
    if bytes.len() < 22 {
        return Err(format!(
            "{STRUCTURE_MISMATCH}压缩包过短（{} 字节）",
            bytes.len()
        ));
    }
    if !bytes.starts_with(b"PK\x03\x04") {
        return Err(format!("{STRUCTURE_MISMATCH}缺少 ZIP PK 文件头"));
    }
    let tail_start = bytes.len().saturating_sub(65_557);
    find_and_validate_eocd(&bytes[tail_start..], total_len)
}

pub(super) fn find_and_validate_eocd(tail: &[u8], total_len: u64) -> Result<(), String> {
    let sig = [0x50u8, 0x4b, 0x05, 0x06];
    let Some(pos) = tail
        .windows(4)
        .rposition(|w| w == sig)
        .filter(|&p| p + 22 <= tail.len())
    else {
        return Err(format!("{STRUCTURE_MISMATCH}缺少 ZIP 结束目录标记（EOCD）"));
    };
    let eocd = &tail[pos..];
    let cd_size = u64::from(u32::from_le_bytes([eocd[12], eocd[13], eocd[14], eocd[15]]));
    let cd_offset = u64::from(u32::from_le_bytes([eocd[16], eocd[17], eocd[18], eocd[19]]));
    if cd_offset != u64::from(u32::MAX)
        && cd_size != u64::from(u32::MAX)
        && cd_offset.saturating_add(cd_size) > total_len
    {
        return Err(format!(
            "{STRUCTURE_MISMATCH}ZIP 中央目录越界（文件被截断）"
        ));
    }
    Ok(())
}

pub(super) fn verify_xml_bytes(bytes: &[u8]) -> Result<(), String> {
    let trimmed = bytes.trim_ascii_start();
    if !trimmed.starts_with(b"<") || looks_like_html_payload(trimmed) {
        return Err(format!("{STRUCTURE_MISMATCH}XML 文件头无效或被劫持为 HTML"));
    }
    Ok(())
}

pub(crate) fn parse_retry_after(headers: &header::HeaderMap) -> Duration {
    let secs = headers
        .get(header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .unwrap_or(3)
        .clamp(1, 60);
    Duration::from_secs(secs)
}

/// 计算文件的 SHA-1（小写十六进制），在后台线程里读，不阻塞异步任务。
pub async fn sha1_file(path: &Path) -> io::Result<String> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || {
        let mut file = std::fs::File::open(&path)?;
        let mut hasher = Sha1::new();
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hasher.update(&buffer[..n]);
        }
        Ok(to_hex(&hasher.finalize()))
    })
    .await
    .map_err(io::Error::other)?
}

/// 计算文件的 SHA-256（小写十六进制），在后台线程里读，不阻塞异步任务。
pub async fn sha256_file(path: &Path) -> io::Result<String> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || {
        let mut file = std::fs::File::open(&path)?;
        let mut hashers = LiveHashers::new(false, true, false);
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hashers.update(&buffer[..n]);
        }
        Ok(hashers.finalize().sha256.unwrap_or_default())
    })
    .await
    .map_err(io::Error::other)?
}

/// 计算文件的 SHA-512（小写十六进制），在后台线程里读，不阻塞异步任务。
pub async fn sha512_file(path: &Path) -> io::Result<String> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || {
        let mut file = std::fs::File::open(&path)?;
        let mut hashers = LiveHashers::new(false, false, true);
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hashers.update(&buffer[..n]);
        }
        Ok(hashers.finalize().sha512.unwrap_or_default())
    })
    .await
    .map_err(io::Error::other)?
}

pub(super) fn part_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".part");
    path.with_file_name(name)
}

pub(super) fn part_etag_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".part.etag");
    path.with_file_name(name)
}

pub(super) fn validator_matches(
    saved_etag: Option<&str>,
    saved_lm: Option<&str>,
    resp_etag: Option<&str>,
    resp_lm: Option<&str>,
) -> bool {
    if let (Some(a), Some(b)) = (saved_etag, resp_etag) {
        return a == b;
    }
    if let (Some(a), Some(b)) = (saved_lm, resp_lm) {
        return a == b;
    }
    true
}

pub(super) async fn read_part_validators(path: &Path) -> (Option<String>, Option<String>) {
    let Ok(text) = fs::read_to_string(path).await else {
        return (None, None);
    };
    let mut lines = text.lines();
    let etag = lines
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let lm = lines
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    (etag, lm)
}

pub(super) async fn save_part_validators(path: &Path, etag: Option<&str>, lm: Option<&str>) {
    if etag.is_none() && lm.is_none() {
        return;
    }
    let content = format!("{}\n{}", etag.unwrap_or_default(), lm.unwrap_or_default());
    let _ = fs::write(path, content).await;
}

pub(super) fn is_retryable(status: StatusCode) -> bool {
    status.is_server_error()
        || matches!(
            status,
            StatusCode::REQUEST_TIMEOUT | StatusCode::TOO_EARLY | StatusCode::TOO_MANY_REQUESTS
        )
}

pub(super) async fn remove_quietly(path: &Path, cancel: &CancellationToken) {
    if let Err(error) = remove_with_win_retry(path, cancel).await
        && error.kind() != io::ErrorKind::Interrupted
    {
        tracing::debug!(path = %path.display(), %error, "删除临时文件失败");
    }
}
