//! Zero-HEAD 动态分段下载、净增益门控爬坡、ETA 速度加权工作窃取与零 `set_len` Segment-0 活体哈希单趟合并。

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufWriter as SyncBufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::header;
use reqwest::{Response, StatusCode};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use tokio::io::{AsyncWriteExt, BufWriter};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use lumi_foundation::config::SegmentMode;
use lumi_foundation::fs::{
    AtomicWriteError, read_json, remove_with_win_retry, remove_with_win_retry_sync,
    rename_with_win_retry_sync, write_json_atomic_async,
};
use lumi_foundation::jobs::PauseControl;

use super::diagnosis::{classify_io_error, classify_reqwest_error};
use super::doh::{Doh, TransportDnsAction};
use super::download::{
    ComputedHashes, Counters, Credit, DENIED_PREFIX, DownloadEngine, DownloadItem,
    DownloadPriority, HostHeader, LiveHashers, SIZE_MISMATCH, STRUCTURE_MISMATCH, is_binary_target,
    looks_like_html_payload, parse_retry_after, verify_structure_bytes,
};
use super::http::{RedirectSendError, send_following_safe_redirects};
use super::metrics::{TransferMetricEventKind, TransferMetricsHub};
use super::profile::compute_network_signature;
use super::proxy_watch::classify_proxy_tag;
use super::throttle::{DiskMediaKind, TokenBucket};
use super::url_host;

pub const MIN_SEGMENT_FILE_SIZE: u64 = 4 * 1024 * 1024; // 4 MiB
const MIN_SPLIT_CHUNK: u64 = 512 * 1024; // 512 KiB
const MIN_VICTIM_REMAINING: u64 = 1024 * 1024; // 1 MiB
const WRITE_BUF_BYTES: usize = 128 * 1024; // 128 KiB
const RAMP_INTERVAL: Duration = Duration::from_millis(800);
const WARMUP_SKIP: Duration = Duration::from_millis(200);
const SEG_STALL_TIMEOUT: Duration = Duration::from_secs(12);
const DIRECT_RUNGS: &[u8] = &[1, 2, 4, 8, 12, 16, 24, 32];
const PROXIED_RUNGS: &[u8] = &[1, 2, 4];

pub fn align_4k_down(offset: u64) -> u64 {
    offset & !4095u64
}

pub fn part_seg_path(target: &Path, seg_id: u32) -> PathBuf {
    let mut name = target
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(format!(".part.s{seg_id}"));
    target.with_file_name(name)
}

pub fn part_meta_path(target: &Path) -> PathBuf {
    let mut name = target
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".part.meta");
    target.with_file_name(name)
}

/// 分段准入总门控（零 HEAD 前置判定）。
#[allow(clippy::too_many_arguments)]
pub fn can_segment(
    item: &DownloadItem,
    segment_mode: SegmentMode,
    disk_kind: DiskMediaKind,
    disk_ewma_ms: f64,
    sni_blocked: bool,
    effective_limit_kib: u32,
) -> bool {
    if segment_mode == SegmentMode::Off || disk_kind == DiskMediaKind::Hdd {
        return false;
    }
    if disk_ewma_ms >= 50.0 || sni_blocked {
        return false;
    }
    if effective_limit_kib > 0 && effective_limit_kib < 2048 {
        return false;
    }
    item.size.is_some_and(|sz| sz >= MIN_SEGMENT_FILE_SIZE)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSegment {
    pub id: u32,
    pub start: u64,
    pub end: u64,
    pub written: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartMeta {
    pub total_size: u64,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub segments: Vec<SavedSegment>,
}

impl PartMeta {
    fn validator_matches(&self, etag: Option<&str>, last_modified: Option<&str>) -> bool {
        if let (Some(a), Some(b)) = (&self.etag, etag) {
            return a == b;
        }
        if let (Some(a), Some(b)) = (&self.last_modified, last_modified) {
            return a == b;
        }
        // 两者都没变或仅一方不存在时不误杀同体积强哈希文件
        self.etag.is_none() || etag.is_none()
    }
}

pub enum SegmentedOutcome {
    /// 成功落盘完成；返回新接收的字节数与使用过的候选主版本号。
    Done { received: u64 },
    /// 用户按下暂停；所有 `.part.s*` 与 `.part.meta` 已刷新落盘，等待恢复后重进。
    Paused,
    /// 下载取消。
    Cancelled,
    /// 当前 URL 不可继续或需换源。
    NextUrl(String),
    /// 可重试错误。
    Retry {
        reason: String,
        delay_override: Option<Duration>,
        connect_failed: bool,
    },
}

struct SegmentState {
    id: u32,
    start: u64,
    end: AtomicU64,
    written: AtomicU64,
    speed_bps: AtomicU64,
    last_rx_ms: AtomicU64,
    started_at: Instant,
    done: AtomicBool,
}

impl SegmentState {
    fn new(id: u32, start: u64, end: u64, written: u64, now_ms: u64) -> Self {
        Self {
            id,
            start,
            end: AtomicU64::new(end),
            written: AtomicU64::new(written),
            speed_bps: AtomicU64::new(0),
            last_rx_ms: AtomicU64::new(now_ms),
            started_at: Instant::now(),
            done: AtomicBool::new(false),
        }
    }

    fn cursor(&self) -> u64 {
        self.start
            .saturating_add(self.written.load(Ordering::Acquire))
    }

    fn remaining(&self) -> u64 {
        let end = self.end.load(Ordering::Acquire);
        let cursor = self.cursor();
        (end + 1).saturating_sub(cursor)
    }
}

struct Coordinator {
    segments: Mutex<Vec<Arc<SegmentState>>>,
    next_id: Mutex<u32>,
    started_epoch_ms: Instant,
}

impl Coordinator {
    fn new(initial: Vec<Arc<SegmentState>>, next_id: u32) -> Self {
        Self {
            segments: Mutex::new(initial),
            next_id: Mutex::new(next_id),
            started_epoch_ms: Instant::now(),
        }
    }

    fn now_rel_ms(&self) -> u64 {
        u64::try_from(self.started_epoch_ms.elapsed().as_millis()).unwrap_or(u64::MAX)
    }

    /// 按 ETA 工作窃取：选剩余 ETA 最大的慢活跃段，在 4 KiB 边界速度加权切分。
    fn try_steal(&self, thief_speed_bps: u64) -> Option<(Arc<SegmentState>, bool)> {
        let now = Instant::now();
        let now_ms = self.now_rel_ms();
        let mut guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        let mut best: Option<(usize, f64, bool)> = None;

        for (idx, seg) in guard.iter().enumerate() {
            if seg.done.load(Ordering::Acquire) {
                continue;
            }
            let written = seg.written.load(Ordering::Acquire);
            if now.saturating_duration_since(seg.started_at) < Duration::from_millis(1500)
                && written == 0
            {
                continue;
            }
            let rem = seg.remaining();
            let last_rx = seg.last_rx_ms.load(Ordering::Acquire);
            let stalled = now_ms.saturating_sub(last_rx) > 1000 && written > 0;
            if stalled {
                if rem < MIN_SPLIT_CHUNK {
                    continue;
                }
            } else if rem < MIN_VICTIM_REMAINING {
                continue;
            }
            let v_bps = if stalled {
                32 * 1024
            } else {
                seg.speed_bps.load(Ordering::Acquire).max(32 * 1024)
            };
            let eta = rem as f64 / v_bps as f64;
            if !stalled && eta < 1.0 {
                continue;
            }
            if best.is_none_or(|(_, best_eta, _)| eta > best_eta) {
                best = Some((idx, eta, stalled));
            }
        }

        let (victim_idx, _, stalled) = best?;
        let victim = guard[victim_idx].clone();
        let cursor = victim.cursor();
        let old_end = victim.end.load(Ordering::Acquire);
        let rem = (old_end + 1).saturating_sub(cursor);
        if rem < MIN_VICTIM_REMAINING {
            return None;
        }
        let v_victim = victim.speed_bps.load(Ordering::Acquire).max(32 * 1024) as f64;
        let v_thief = thief_speed_bps.max(32 * 1024) as f64;
        let ratio = v_victim / (v_victim + v_thief);
        let raw_victim_keep =
            (rem as f64 * ratio).clamp(MIN_SPLIT_CHUNK as f64, (rem - MIN_SPLIT_CHUNK) as f64);
        let mut split = align_4k_down(cursor + raw_victim_keep as u64);
        let min_split = cursor + MIN_SPLIT_CHUNK;
        let max_split = old_end + 1 - MIN_SPLIT_CHUNK;
        if split < min_split {
            split = min_split;
        }
        if split > max_split {
            split = max_split;
        }
        if split <= cursor || old_end < split {
            return None;
        }

        victim.end.store(split - 1, Ordering::Release);
        let seg_id = {
            let mut id_guard = self.next_id.lock().unwrap_or_else(|e| e.into_inner());
            let id = *id_guard;
            *id_guard += 1;
            id
        };
        let new_seg = Arc::new(SegmentState::new(seg_id, split, old_end, 0, now_ms));
        guard.push(new_seg.clone());
        Some((new_seg, stalled))
    }

    fn snapshot_meta(&self, total_size: u64, etag: Option<String>, lm: Option<String>) -> PartMeta {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        let segments = guard
            .iter()
            .filter_map(|s| {
                let end = s.end.load(Ordering::Acquire);
                let written = s.written.load(Ordering::Acquire).min(end + 1 - s.start);
                if end < s.start {
                    return None;
                }
                Some(SavedSegment {
                    id: s.id,
                    start: s.start,
                    end,
                    written,
                })
            })
            .collect();
        PartMeta {
            total_size,
            etag,
            last_modified: lm,
            segments,
        }
    }

    fn total_remaining(&self) -> u64 {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        guard.iter().map(|s| s.remaining()).sum()
    }

    fn max_segment_remaining(&self) -> u64 {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        guard.iter().map(|s| s.remaining()).max().unwrap_or(0)
    }

    fn segment_speed(&self, seg_id: u32) -> u64 {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .iter()
            .find(|s| s.id == seg_id)
            .map_or(0, |s| s.speed_bps.load(Ordering::Acquire))
    }

    fn active_count(&self) -> usize {
        let guard = self.segments.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .iter()
            .filter(|s| !s.done.load(Ordering::Acquire) && s.remaining() > 0)
            .count()
    }
}

/// 清理 `target` 所属的 `.part.s*` 与 `.part.meta` 碎片。
pub async fn clean_segment_artifacts(target: &Path, cancel: &CancellationToken) {
    let meta = part_meta_path(target);
    let _ = remove_with_win_retry(&meta, cancel).await;
    if let (Some(parent), Some(fname)) = (target.parent(), target.file_name()) {
        let prefix = format!("{}.part.s", fname.to_string_lossy());
        if let Ok(mut rd) = tokio::fs::read_dir(parent).await {
            while let Ok(Some(entry)) = rd.next_entry().await {
                if entry.file_name().to_string_lossy().starts_with(&prefix) {
                    let _ = remove_with_win_retry(&entry.path(), cancel).await;
                }
            }
        }
    }
}

/// 检查 `.part` / `.part.meta` 是否可续传（存在任意碎片文件）。
pub fn has_resumable_artifacts(target: &Path) -> bool {
    part_meta_path(target).is_file() || part_seg_path(target, 0).is_file()
}

/// 清理超过指定存活时间的孤儿 `.part` / `.part.s*` / `.part.meta` 文件（供启动延迟 GC 与存储清理面板复用）。
pub fn clean_orphan_part_files(root: &Path, min_age: Duration) -> (u64, u64) {
    process_orphan_parts(root, min_age, true)
}

/// 扫描超过指定存活时间的孤儿 `.part` / `.part.s*` / `.part.meta` 占用字节与数量。
pub fn scan_orphan_part_files(root: &Path, min_age: Duration) -> (u64, u64) {
    process_orphan_parts(root, min_age, false)
}

fn process_orphan_parts(root: &Path, min_age: Duration, delete: bool) -> (u64, u64) {
    const SUBDIRS: &[&str] = &[
        ".mcl-tmp",
        ".mcl-store",
        "libraries",
        "assets",
        "versions",
        "instances",
    ];
    let mut bytes = 0u64;
    let mut files = 0u64;

    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            let Ok(meta) = fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                if depth == 0 {
                    let name = entry.file_name();
                    if !SUBDIRS.iter().any(|s| name.to_string_lossy() == *s) {
                        continue;
                    }
                }
                if depth < 8 {
                    stack.push((p, depth + 1));
                }
                continue;
            }
            if !meta.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if !is_orphan_part_name(&name) {
                continue;
            }
            let old_enough = if min_age.is_zero() {
                true
            } else {
                meta.modified()
                    .ok()
                    .and_then(|t| t.elapsed().ok())
                    .is_some_and(|age| age >= min_age)
            };
            if !old_enough {
                continue;
            }
            let len = meta.len();
            if delete {
                if remove_with_win_retry_sync(&p).is_ok() {
                    bytes = bytes.saturating_add(len);
                    files = files.saturating_add(1);
                }
            } else {
                bytes = bytes.saturating_add(len);
                files = files.saturating_add(1);
            }
        }
    }
    (bytes, files)
}

fn is_orphan_part_name(name: &str) -> bool {
    if name.ends_with(".part") || name.ends_with(".part.meta") || name.ends_with(".part.etag") {
        return true;
    }
    if let Some((_, suffix)) = name.rsplit_once(".part.s") {
        return !suffix.is_empty() && suffix.chars().all(|c| c.is_ascii_digit());
    }
    false
}

/// 执行 Zero-HEAD 分段下载并自动在 `200 OK` 时无缝退化为单流 + 活体哈希。
#[allow(clippy::too_many_arguments)]
pub(crate) async fn download_segmented(
    url: &str,
    item: &DownloadItem,
    engine: &Arc<DownloadEngine>,
    priority: DownloadPriority,
    host_header: Option<&HostHeader>,
    cancel: &CancellationToken,
    pause: Option<&PauseControl>,
    credit: &mut Credit<'_>,
    counters: &Arc<Counters>,
) -> SegmentedOutcome {
    let total_expected = item.size.unwrap_or(0);
    if total_expected < MIN_SEGMENT_FILE_SIZE {
        return SegmentedOutcome::Retry {
            reason: "文件体积不足分段阈值".to_owned(),
            delay_override: None,
            connect_failed: false,
        };
    }

    if let Some(parent) = item.path.parent()
        && let Err(e) = tokio::fs::create_dir_all(parent).await
    {
        return SegmentedOutcome::Retry {
            reason: format!("无法创建目录：{e}"),
            delay_override: None,
            connect_failed: false,
        };
    }

    let meta_path = part_meta_path(&item.path);
    let saved_meta = load_valid_saved_meta(&meta_path, &item.path, total_expected).await;
    let resuming = saved_meta.is_some();

    let mut initial_segments = if let Some(ref meta) = saved_meta {
        meta.segments.clone()
    } else {
        clean_segment_artifacts(&item.path, cancel).await;
        vec![SavedSegment {
            id: 0,
            start: 0,
            end: total_expected - 1,
            written: 0,
        }]
    };

    if initial_segments.is_empty() {
        initial_segments.push(SavedSegment {
            id: 0,
            start: 0,
            end: total_expected - 1,
            written: 0,
        });
    }

    // 续传时若全部分段已严丝合缝写满（例如在合并前取消），绝不再发超出 end 的 Range（会触发 416 清空全部分片）
    if resuming
        && initial_segments.iter().all(|s| s.start + s.written > s.end)
        && verify_contiguous_coverage(&initial_segments, total_expected)
    {
        credit.sync_to(total_expected);
        let saved_etag = saved_meta.as_ref().and_then(|m| m.etag.clone());
        let saved_lm = saved_meta.as_ref().and_then(|m| m.last_modified.clone());
        return finalize_completed_segments(
            item,
            engine,
            initial_segments,
            total_expected,
            0,
            None,
            &meta_path,
            saved_etag,
            saved_lm,
            cancel,
        )
        .await;
    }

    // 选择用于 Zero-HEAD 首包探测的未完成段（优先 seg_0；若续传中 seg_0 已满则挑首条未满段）
    let probe_idx = initial_segments
        .iter()
        .position(|s| s.start + s.written <= s.end)
        .unwrap_or(0);
    let probe_saved = initial_segments[probe_idx].clone();

    if let Some(p) = pause
        && p.is_paused()
    {
        return SegmentedOutcome::Paused;
    }

    let net_permit = match engine.acquire_net(priority, cancel).await {
        Some(p) => p,
        None => return SegmentedOutcome::Cancelled,
    };

    let bundle = engine.bundle();
    let probe_cursor = probe_saved.start + probe_saved.written;
    let probe_range = if resuming && (probe_saved.id != 0 || probe_cursor > 0) {
        format!("bytes={probe_cursor}-{}", probe_saved.end)
    } else {
        "bytes=0-".to_owned()
    };

    let req_host = url_host(url);
    let probe_fut =
        send_following_safe_redirects(&bundle.h1_segmented, url, Some(&probe_range), host_header);

    let (response, final_url) = match tokio::select! {
        res = probe_fut => res,
        () = async {
            if let Some(p) = pause {
                p.paused_signal().await;
            } else {
                std::future::pending::<()>().await;
            }
        } => {
            drop(net_permit);
            return SegmentedOutcome::Paused;
        }
        () = cancel.cancelled() => return SegmentedOutcome::Cancelled,
    } {
        Ok(ok) => ok,
        Err(RedirectSendError::Protocol(msg)) => return SegmentedOutcome::NextUrl(msg),
        Err(RedirectSendError::Request {
            url: failed_url,
            source,
        }) => {
            drop(net_permit);
            return handle_connect_error(engine, req_host.as_deref(), &failed_url, &source);
        }
    };

    if let Some(h) = url_host(&final_url).or(req_host.clone()) {
        engine.doh().report_connect_ok(&h);
    }

    let status = response.status();
    let authorized = host_header.filter(|h| h.applies_to(url));

    if status == StatusCode::TOO_MANY_REQUESTS {
        let wait = parse_retry_after(response.headers());
        engine.metrics().push_event(
            TransferMetricEventKind::RateLimitCooldown,
            "触发下载源 429 限流，等待退避恢复",
        );
        return SegmentedOutcome::Retry {
            reason: format!("服务器返回 {status}"),
            delay_override: Some(wait),
            connect_failed: false,
        };
    }

    if status == StatusCode::RANGE_NOT_SATISFIABLE {
        clean_segment_artifacts(&item.path, cancel).await;
        return SegmentedOutcome::Retry {
            reason: "断点位置失效，重置从头下载".to_owned(),
            delay_override: Some(Duration::from_millis(50)),
            connect_failed: false,
        };
    }

    if status != StatusCode::OK && status != StatusCode::PARTIAL_CONTENT {
        if status.is_server_error() || status == StatusCode::REQUEST_TIMEOUT {
            return SegmentedOutcome::Retry {
                reason: format!("服务器返回 {status}"),
                delay_override: None,
                connect_failed: false,
            };
        }
        if authorized.is_some()
            && matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
        {
            return SegmentedOutcome::NextUrl(format!("{DENIED_PREFIX}（服务器返回 {status}）"));
        }
        return SegmentedOutcome::NextUrl(format!("服务器返回 {status}"));
    }

    // HTML 劫持头防线
    if is_binary_target(&item.path)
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
        return SegmentedOutcome::NextUrl(format!(
            "{STRUCTURE_MISMATCH}下载源返回了 HTML 网页而非目标文件"
        ));
    }

    // 200 OK：服务端不支持 Range -> 直接顺流写完 .part.s0 + 活体 SHA-1（0 RTT 浪费）
    if status == StatusCode::OK {
        clean_segment_artifacts(&item.path, cancel).await;
        return finish_unranged_200_stream(
            response, item, engine, cancel, pause, credit, counters, net_permit,
        )
        .await;
    }

    // 206 Partial Content：核对 Content-Range 总长与 ETag / Last-Modified
    let etag = header_str(response.headers(), header::ETAG);
    let last_modified = header_str(response.headers(), header::LAST_MODIFIED);

    if let Some((_, _, Some(server_total))) = response
        .headers()
        .get(header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_content_range)
        && server_total != total_expected
    {
        return SegmentedOutcome::NextUrl(format!(
            "{SIZE_MISMATCH}期望 {total_expected} 字节，下载源返回总长 {server_total} 字节"
        ));
    }

    if let Some(ref meta) = saved_meta
        && !meta.validator_matches(etag.as_deref(), last_modified.as_deref())
    {
        clean_segment_artifacts(&item.path, cancel).await;
        return SegmentedOutcome::Retry {
            reason: "远端文件已更新，清理旧分片从头下载".to_owned(),
            delay_override: Some(Duration::from_millis(50)),
            connect_failed: false,
        };
    }

    // 已恢复写入字节与 Credit 差值对齐（零回弹，绝不双计）
    let already_written: u64 = initial_segments.iter().map(|s| s.written).sum();
    credit.sync_to(already_written);

    // 构造分段协调器
    let coord_states: Vec<Arc<SegmentState>> = initial_segments
        .iter()
        .map(|s| {
            let state = Arc::new(SegmentState::new(s.id, s.start, s.end, s.written, 0));
            if s.start + s.written > s.end {
                state.done.store(true, Ordering::Release);
            }
            state
        })
        .collect();
    let max_id = coord_states.iter().map(|s| s.id).max().unwrap_or(0) + 1;
    let coord = Arc::new(Coordinator::new(coord_states, max_id));

    let seg0_live_hash_valid = Arc::new(AtomicBool::new(!resuming && probe_saved.id == 0));
    let seg0_live_hasher: Arc<Mutex<Option<Sha1>>> = Arc::new(Mutex::new(None));

    // 判断通道能力与指纹热启动参数
    let cfg = engine.settings_snapshot();
    let proxied = engine.is_proxied_env();
    let (gamma, k_cap, rungs) = if proxied {
        let cap = 4u8.min(cfg.max_segments_per_file).max(1);
        (1.25f64, cap, PROXIED_RUNGS)
    } else {
        let mode_cap = match cfg.segment_mode {
            lumi_foundation::config::SegmentMode::Auto => cfg.max_segments_per_file.clamp(1, 16),
            lumi_foundation::config::SegmentMode::Aggressive => {
                cfg.max_segments_per_file.clamp(4, 32)
            }
            lumi_foundation::config::SegmentMode::Off => 1u8,
        };
        (1.10f64, mode_cap.max(1), DIRECT_RUNGS)
    };
    let net_cap = engine.max_net_permits().min(u32::from(k_cap)) as u8;
    let k_cap = k_cap.min(net_cap.max(1));

    let metered = engine.is_metered();
    let proxy_tag = classify_proxy_tag(
        &cfg.proxy,
        &engine.proxy_watcher().snapshot(),
        engine.doh().is_tun_active(),
    );
    let sig = compute_network_signature(proxy_tag, metered);
    let host_for_profile = url_host(&final_url)
        .or(req_host.clone())
        .unwrap_or_default();
    let cached_profile = if !resuming && !host_for_profile.is_empty() {
        engine.profiles().get_host(&sig, &host_for_profile)
    } else {
        None
    };

    // 首包确认 206 即并发起步（直连保底 4 段 / 代理保底 2 段，记忆历史更大最优档直接热启动）
    if !resuming && k_cap > 1 {
        let base_init = if proxied { 2u8 } else { 4u8 };
        let desired = cached_profile
            .as_ref()
            .map_or(base_init, |p| p.k_opt.max(base_init));
        let max_by_size = u8::try_from(total_expected / MIN_VICTIM_REMAINING).unwrap_or(k_cap);
        let k_init = desired.min(k_cap).min(max_by_size).max(1);
        if k_init > 1 {
            let seg0 = coord.segments.lock().unwrap_or_else(|e| e.into_inner())[0].clone();
            split_segment_evenly(&coord, &seg0, k_init as usize);
        }
    }

    // 为所有次级分段启动并发 worker
    let seg_cancel = cancel.child_token();
    let mut handles = Vec::new();
    let (done_tx, mut done_rx) = mpsc::unbounded_channel::<(u32, Result<u64, WorkerErr>)>();

    let newly_received = Arc::new(AtomicU64::new(0));
    let has_failed_fatal: Arc<Mutex<Option<WorkerErr>>> = Arc::new(Mutex::new(None));

    // 启动首段（复用已建连的 HTTP Response，零浪费首包）
    {
        let first_seg = {
            let guard = coord.segments.lock().unwrap_or_else(|e| e.into_inner());
            guard
                .iter()
                .find(|s| s.id == probe_saved.id)
                .cloned()
                .unwrap_or_else(|| guard[0].clone())
        };
        handles.push(spawn_existing_segment_worker(
            first_seg,
            response,
            net_permit,
            item.path.clone(),
            item.sha1.is_some(),
            seg0_live_hash_valid.clone(),
            seg0_live_hasher.clone(),
            coord.clone(),
            engine.clone_metrics_ctx(),
            counters.clone(),
            newly_received.clone(),
            final_url.clone(),
            host_header.cloned(),
            seg_cancel.clone(),
            pause.cloned(),
            done_tx.clone(),
            proxied,
            priority,
        ));
    }

    let worker_ctx = WorkerCtx {
        target_path: item.path.clone(),
        seg0_live_hash_valid: seg0_live_hash_valid.clone(),
        coord: coord.clone(),
        ctx: engine.clone_metrics_ctx(),
        counters: counters.clone(),
        newly_received: newly_received.clone(),
        url: final_url.clone(),
        host_header: host_header.cloned(),
        cancel: seg_cancel.clone(),
        pause: pause.cloned(),
        done_tx: done_tx.clone(),
        priority,
        expected_etag: etag.clone(),
        expected_lm: last_modified.clone(),
        total_expected,
    };

    // 续传或 WarmBurst 产生的其余段立即拉起并发 worker
    {
        let extra: Vec<Arc<SegmentState>> = {
            let guard = coord.segments.lock().unwrap_or_else(|e| e.into_inner());
            guard
                .iter()
                .filter(|s| s.id != probe_saved.id && !s.done.load(Ordering::Acquire))
                .cloned()
                .collect()
        };
        for seg in extra {
            handles.push(spawn_new_segment_worker(seg, false, worker_ctx.clone()));
        }
    }

    // Net-Gain Ramp 爬坡控制循环 + 等待全部段结束或 Pause/Cancel
    let mut ramp_k = coord.active_count().max(1) as u8;
    let mut steady = ramp_k >= k_cap || k_cap == 1;
    let mut prev_rx = newly_received.load(Ordering::Relaxed);
    let mut prev_bps = 0.0f64;
    let mut peak_bps = 0.0f64;
    let mut warmup_done = false;
    let mut epoch_seen = engine.proxy_watcher().epoch();
    let mut k_opt_recorded = ramp_k;

    let mut ramp_tick = tokio::time::interval(RAMP_INTERVAL);
    ramp_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    ramp_tick.tick().await; // consume instant tick 0

    let mut active_workers = handles.len();
    let mut paused_triggered = false;
    let mut final_err: Option<WorkerErr> = None;
    let mut steal_events_emitted = 0u8;

    let warmup_sleep = tokio::time::sleep(WARMUP_SKIP);
    tokio::pin!(warmup_sleep);

    loop {
        if active_workers == 0 {
            break;
        }
        tokio::select! {
            () = cancel.cancelled() => {
                seg_cancel.cancel();
                break;
            }
            () = async {
                if let Some(p) = pause {
                    p.paused_signal().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {
                paused_triggered = true;
                seg_cancel.cancel();
                break;
            }
            () = &mut warmup_sleep, if !warmup_done => {
                warmup_done = true;
                prev_rx = newly_received.load(Ordering::Relaxed);
            }
            _ = ramp_tick.tick(), if warmup_done => {
                let cur_epoch = engine.proxy_watcher().epoch();
                if cur_epoch != epoch_seen {
                    epoch_seen = cur_epoch;
                    prev_bps = 0.0;
                    prev_rx = newly_received.load(Ordering::Relaxed);
                    steady = false;
                    continue;
                }
                let cur_rx = newly_received.load(Ordering::Relaxed);
                let delta = cur_rx.saturating_sub(prev_rx);
                prev_rx = cur_rx;
                let v_n = delta as f64 / RAMP_INTERVAL.as_secs_f64();
                if v_n > peak_bps {
                    peak_bps = v_n;
                }
                if delta > 0 && !host_for_profile.is_empty() {
                    let hist_peak = cached_profile.as_ref().map(|p| p.peak_bps);
                    let outcome = engine.edge_optimizer().evaluate_active_pop_window(
                        &host_for_profile,
                        v_n,
                        Instant::now(),
                        engine.doh(),
                        engine.metrics(),
                    );
                    if matches!(outcome, super::edge_opt::PopWindowOutcome::NoActiveSelection) {
                        engine.edge_optimizer().maybe_spawn_probe(
                            engine,
                            &host_for_profile,
                            &final_url,
                            v_n,
                            hist_peak,
                        );
                    }
                }

                if !steady {
                    if prev_bps <= 1.0 {
                        // 首周期基线直接尝试扩到 2 档探测（仅当剩余够大且不违背尾段保护）
                        prev_bps = v_n;
                        let rem_total = coord.total_remaining();
                        let eta_file = rem_total as f64 / v_n.max(1.0);
                        if ramp_k == 1
                            && k_cap >= 2
                            && eta_file >= 1.5
                            && coord.max_segment_remaining() >= MIN_VICTIM_REMAINING
                            && engine.disk_ewma_ms() < 50.0
                            && let Some((stolen, use_spare)) = coord.try_steal(v_n as u64)
                        {
                            ramp_k = 2;
                            k_opt_recorded = 2;
                            active_workers += 1;
                            engine.metrics().push_event(
                                TransferMetricEventKind::RampUp,
                                "并发爬坡试探 2 条分段连接",
                            );
                            handles.push(spawn_new_segment_worker(
                                stolen,
                                use_spare,
                                worker_ctx.clone(),
                            ));
                        }
                    } else {
                        let ratio = v_n / prev_bps.max(1.0);
                        if ratio < 0.92 || engine.disk_ewma_ms() >= 50.0 {
                            steady = true;
                            k_opt_recorded = previous_rung(rungs, ramp_k);
                            engine.metrics().push_event(
                                TransferMetricEventKind::RampRollback,
                                format!("并发增益不足，稳态锁定 {k_opt_recorded} 条连接"),
                            );
                        } else if ratio < gamma {
                            steady = true;
                            k_opt_recorded = if ratio <= 1.03 {
                                previous_rung(rungs, ramp_k)
                            } else {
                                ramp_k
                            };
                        } else if ramp_k < k_cap && engine.disk_ewma_ms() < 50.0 {
                            let rem_total = coord.total_remaining();
                            let eta_file = rem_total as f64 / v_n.max(1.0);
                            if eta_file >= 1.5 && coord.max_segment_remaining() >= MIN_VICTIM_REMAINING {
                                let target_k = next_rung(rungs, ramp_k).min(k_cap);
                                let mut spawned = 0u8;
                                while ramp_k < target_k {
                                    if let Some((stolen, use_spare)) = coord.try_steal((v_n / f64::from(ramp_k.max(1))) as u64) {
                                        ramp_k += 1;
                                        spawned += 1;
                                        active_workers += 1;
                                        handles.push(spawn_new_segment_worker(
                                            stolen,
                                            use_spare,
                                            worker_ctx.clone(),
                                        ));
                                    } else {
                                        break;
                                    }
                                }
                                if spawned > 0 {
                                    k_opt_recorded = ramp_k;
                                    engine.metrics().push_event(
                                        TransferMetricEventKind::RampUp,
                                        format!("净增益达标，并发爬坡至 {ramp_k} 条分段连接"),
                                    );
                                }
                            } else {
                                steady = true;
                                k_opt_recorded = ramp_k;
                            }
                        } else {
                            steady = true;
                            k_opt_recorded = ramp_k;
                        }
                        prev_bps = v_n;
                    }
                }
            }
            res = done_rx.recv() => {
                match res {
                    Some((finished_seg_id, Ok(worker_rx))) => {
                        active_workers = active_workers.saturating_sub(1);
                        let _ = worker_rx;
                        // 完工触发即时 ETA 工作窃取：快连接立刻接管慢段尾部，防止单尾掉速
                        if active_workers > 0
                            && !paused_triggered
                            && !cancel.is_cancelled()
                            && engine.disk_ewma_ms() < 50.0
                        {
                            let fallback_bps = (prev_bps / f64::from(ramp_k.max(1))) as u64;
                            let thief_bps = coord
                                .segment_speed(finished_seg_id)
                                .max(fallback_bps)
                                .max(128 * 1024);
                            if let Some((stolen, use_spare)) = coord.try_steal(thief_bps) {
                                active_workers += 1;
                                handles.push(spawn_new_segment_worker(
                                    stolen,
                                    use_spare,
                                    worker_ctx.clone(),
                                ));
                                engine.metrics().record_work_steal();
                                if steal_events_emitted < 2 {
                                    steal_events_emitted += 1;
                                    engine.metrics().push_event(
                                        TransferMetricEventKind::WorkStolen,
                                        "快连接已接管慢分段尾部，保持满速收尾",
                                    );
                                }
                            }
                        }
                    }
                    Some((_seg_id, Err(err))) => {
                        active_workers = active_workers.saturating_sub(1);
                        if matches!(err, WorkerErr::Paused) {
                            paused_triggered = true;
                            seg_cancel.cancel();
                            break;
                        }
                        if final_err.is_none() {
                            final_err = Some(err);
                            seg_cancel.cancel();
                            break;
                        }
                    }
                    None => break,
                }
            }
        }
    }

    for h in handles {
        let _ = h.await;
    }

    let rx_sum = newly_received.load(Ordering::Relaxed);
    credit.account_external(rx_sum);
    let _ = has_failed_fatal;

    if cancel.is_cancelled() && !paused_triggered {
        // 取消时保存已下载分片进度供断点续传或清理
        let meta = coord.snapshot_meta(total_expected, etag, last_modified);
        let _ = write_json_atomic_async(&meta_path, &meta).await;
        return SegmentedOutcome::Cancelled;
    }

    if paused_triggered || pause.is_some_and(PauseControl::is_paused) {
        let meta = coord.snapshot_meta(total_expected, etag, last_modified);
        let _ = write_json_atomic_async(&meta_path, &meta).await;
        return SegmentedOutcome::Paused;
    }

    if let Some(err) = final_err {
        let meta = coord.snapshot_meta(total_expected, etag, last_modified);
        let _ = write_json_atomic_async(&meta_path, &meta).await;
        return match err {
            WorkerErr::NextUrl(msg) => {
                clean_segment_artifacts(&item.path, cancel).await;
                SegmentedOutcome::NextUrl(msg)
            }
            WorkerErr::Retry {
                reason,
                delay_override,
                connect_failed,
            } => SegmentedOutcome::Retry {
                reason,
                delay_override,
                connect_failed,
            },
            WorkerErr::Paused => SegmentedOutcome::Paused,
            WorkerErr::Cancelled => SegmentedOutcome::Cancelled,
        };
    }

    // 校验所有分段是否严丝合缝覆盖 [0..total_expected)
    let snapshot_segs = coord
        .snapshot_meta(total_expected, etag.clone(), last_modified.clone())
        .segments;
    if !verify_contiguous_coverage(&snapshot_segs, total_expected) {
        let meta = coord.snapshot_meta(total_expected, etag, last_modified);
        let _ = write_json_atomic_async(&meta_path, &meta).await;
        return SegmentedOutcome::Retry {
            reason: "分片区间尚未写满，准备继续补齐".to_owned(),
            delay_override: Some(Duration::from_millis(80)),
            connect_failed: false,
        };
    }

    // 仅在多段并发达到 >=2 且跑出峰值速率时写入指纹，避免小文件单段结束误锁 7 天并发为 1
    if !host_for_profile.is_empty() && k_opt_recorded >= 2 && peak_bps > 0.0 {
        engine
            .profiles()
            .record_host(&sig, &host_for_profile, k_opt_recorded, peak_bps);
    }

    let live_hasher = if seg0_live_hash_valid.load(Ordering::Acquire) {
        seg0_live_hasher
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
    } else {
        None
    };

    finalize_completed_segments(
        item,
        engine,
        snapshot_segs,
        total_expected,
        rx_sum,
        live_hasher,
        &meta_path,
        etag,
        last_modified,
        cancel,
    )
    .await
}

mod finalize;
mod worker;
use finalize::*;
use worker::*;
pub(crate) use worker::{header_str, parse_content_range};

#[cfg(test)]
mod tests;
