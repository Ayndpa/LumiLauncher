//! 整合包无损更新执行与一键回滚实现。

use super::*;

pub(super) struct PreparedWrite {
    pub(super) disk_path: Option<String>,
    pub(super) rel_path: String,
    pub(super) staged_file: PathBuf,
    pub(super) sha1: String,
    pub(super) kind: WriteKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum WriteKind {
    Added,
    Updated,
    OverwrittenModified,
}

/// 执行整合包无损更新：
/// 1. 先安装目标加载器并补全游戏本体（失败/取消时零改动）；
/// 2. 下载、补件并解压所需目标文件到暂存目录（失败/取消时零改动）；
/// 3. 打改动前快照 + 备份旧文件到 `ContentStore` + 写入 `Lumi/pack-rollback.json`；
/// 4. 原子写入目标文件、更新 `Lumi/pack-origin.json`、`Lumi/patches.json` 与 `instance.json`。
pub async fn execute<F, C>(
    ctx: &LoaderContext<'_>,
    temp_root: &Path,
    plan: &PackUpdatePlan,
    options: &PackUpdateOptions,
    on_progress: F,
    mut on_claim: C,
) -> Result<PackUpdateOutcome, ModpackError>
where
    F: Fn(PackUpdateProgress) + Send + Sync,
    C: FnMut(String, Vec<ManualFile>) -> Option<ActiveClaim>,
{
    let game = ctx.game;
    let instance_id = &plan.preview.instance_id;
    let instance = instance::load(game, instance_id)?
        .ok_or_else(|| ModpackError::Invalid("找不到这个实例，可能已经被删除".to_owned()))?;
    if instance.config.link.is_some() {
        return Err(ModpackError::Invalid(
            "外部关联实例不能直接更新整合包，请先「复制成 Lumi 的实例」后再更新".to_owned(),
        ));
    }

    let staging = temp_root.join(format!("pack-update-{}", uuid::Uuid::new_v4().simple()));
    let files_staging = staging.join("files");
    tokio::fs::create_dir_all(&files_staging)
        .await
        .map_err(|source| ModpackError::Io {
            path: files_staging.clone(),
            source,
        })?;

    let result = async {
        // 1. 先安装目标加载器（已安装会自动跳过）
        let version_id = if let Some(loader) = &plan.target_plan.preview.loader
            && !plan.target_plan.skip_loader_install
        {
            let loader_work = staging.join("loader");
            let loader_ctx = LoaderContext {
                work_dir: &loader_work,
                ..*ctx
            };
            loaders::install(
                &loader_ctx,
                &plan.target_plan.preview.game_version,
                loader,
                |p| on_progress(PackUpdateProgress::Loader(p)),
            )
            .await?
        } else {
            plan.target_plan.preview.game_version.clone()
        };

        // 2. 补全目标游戏本体文件与补丁依赖库
        let mut version = load_or_fetch_version(game, &version_id, ctx.client).await?;
        let inst_dir = instance.game_dir(game)?;
        if let Some(bundle) = &plan.target_plan.patches {
            // 若新包带本地补丁库，先解压到暂存目录供补丁校验
            if !plan.target_plan.local_libraries.is_empty() {
                let pack = plan.target_plan.pack_path.clone();
                let libs = plan.target_plan.local_libraries.clone();
                let libs_dest = staging.join(META_DIR).join(LOCAL_LIBS_DIR);
                tokio::task::spawn_blocking(move || {
                    super::super::plan::extract_overrides(&pack, &libs, &libs_dest)
                })
                .await
                .map_err(|e| ModpackError::Invalid(format!("解压补丁库失败：{e}")))??;
            }
            let patch_root = if plan.target_plan.local_libraries.is_empty() {
                inst_dir.as_path()
            } else {
                staging.as_path()
            };
            version = patches::apply(version, bundle, patch_root)
                .map_err(lumi_install::InstallError::from)?;
        }
        install_files(
            version,
            game,
            &Environment::current(),
            ctx.downloader,
            ctx.cancel,
            |phase, p| on_progress(PackUpdateProgress::Game(phase, p)),
        )
        .await?;

        // 3. 确定实际需要下载/补件/解压/删除的操作集合
        let mut download_items = Vec::new();
        let mut manual_needed = Vec::new();
        let mut override_entries: Vec<(String, String)> = Vec::new();
        let mut writes: Vec<PreparedWrite> = Vec::new();
        let mut removals: Vec<String> = Vec::new();
        let mut preserved_player_modified = 0u32;

        let mut enqueue_target = |disk_path: Option<String>,
                                  tf: &TargetFile,
                                  kind: WriteKind|
         -> Result<(), ModpackError> {
            let dest_rel = if tf.keep_disabled
                && categorize(&tf.rel_path) == PackFileCategory::Mod
                && !tf.rel_path.ends_with(".disabled")
            {
                format!("{}.disabled", tf.rel_path)
            } else {
                tf.rel_path.clone()
            };
            let staged_file = safe_join(&files_staging, &dest_rel)?;
            match &tf.source {
                TargetSource::Download(pf) => {
                    download_items.push(DownloadItem {
                        urls: pf.urls.clone(),
                        path: staged_file.clone(),
                        sha1: pf.sha1.clone(),
                        sha512: pf.sha512.clone(),
                        size: pf.size,
                        ..Default::default()
                    });
                }
                TargetSource::Manual(m) => {
                    manual_needed.push(m.clone());
                }
                TargetSource::Override { entry_name } => {
                    override_entries.push((entry_name.clone(), dest_rel.clone()));
                }
            }
            writes.push(PreparedWrite {
                disk_path,
                rel_path: dest_rel,
                staged_file,
                sha1: tf.sha1.clone(),
                kind,
            });
            Ok(())
        };

        for op in &plan.ops {
            match op {
                PlannedOp::Install(tf) => {
                    enqueue_target(None, tf, WriteKind::Added)?;
                }
                PlannedOp::Update { disk_path, target } => {
                    enqueue_target(Some(disk_path.clone()), target, WriteKind::Updated)?;
                }
                PlannedOp::Remove { disk_path } => {
                    removals.push(disk_path.clone());
                }
                PlannedOp::ModifiedConflict { disk_path, target } => {
                    if options.overwrite_modified_configs
                        && let Some(tf) = target
                        && categorize(&tf.rel_path) == PackFileCategory::Config
                    {
                        enqueue_target(disk_path.clone(), tf, WriteKind::OverwrittenModified)?;
                    } else {
                        preserved_player_modified += 1;
                    }
                }
            }
        }

        // 4. 下载需要的远程文件
        if !download_items.is_empty() {
            ctx.downloader
                .download_all(&download_items, ctx.cancel, |p| {
                    on_progress(PackUpdateProgress::Files(p))
                })
                .await?;
        }

        // 5. 处理 CurseForge 作者禁止第三方下载的手动补件
        let mut skipped_manual = 0u32;
        let mut skipped_manual_keys: HashSet<String> = HashSet::new();
        if !manual_needed.is_empty() {
            let claim_title = format!(
                "{} {}",
                plan.preview.pack_name, plan.preview.target_pack_version
            );
            if let Some(active) = on_claim(claim_title, manual_needed.clone()) {
                let waiting = active
                    .session
                    .snapshot()
                    .entries
                    .iter()
                    .filter(|e| e.state != lumi_content::claim::ClaimState::Claimed)
                    .count();
                on_progress(PackUpdateProgress::WaitingManual(
                    u32::try_from(waiting).unwrap_or(u32::MAX),
                ));
                let claimed = active.session.wait(ctx.cancel).await?;
                let store = ContentStore::new(game.root().join(STORE_DIR));
                let claimed_paths: HashSet<String> = claimed
                    .iter()
                    .map(|f| normalize_rel(&f.path).to_lowercase())
                    .collect();
                for file in claimed {
                    let norm = normalize_rel(&file.path);
                    let dest = safe_join(&files_staging, &norm)?;
                    store
                        .restore(&file.sha1, &dest)
                        .await
                        .map_err(|source| ModpackError::Io { path: dest, source })?;
                }
                // 玩家跳过某些手动补件时，将其从待写入队列移除，并记录以校正 pack-origin.json
                writes.retain(|w| {
                    let canonical = w.rel_path.strip_suffix(".disabled").unwrap_or(&w.rel_path);
                    if w.staged_file.is_file() {
                        true
                    } else if manual_needed
                        .iter()
                        .any(|m| normalize_rel(&m.path).eq_ignore_ascii_case(canonical))
                        && !claimed_paths.contains(&canonical.to_lowercase())
                    {
                        skipped_manual += 1;
                        skipped_manual_keys.insert(canonical.to_lowercase());
                        false
                    } else {
                        true
                    }
                });
            } else {
                // 无宿主补件会话（如纯无头模式）：跳过手动补件并记录数量
                writes.retain(|w| {
                    let canonical = w.rel_path.strip_suffix(".disabled").unwrap_or(&w.rel_path);
                    let is_manual = manual_needed
                        .iter()
                        .any(|m| normalize_rel(&m.path).eq_ignore_ascii_case(canonical));
                    if is_manual {
                        skipped_manual += 1;
                        skipped_manual_keys.insert(canonical.to_lowercase());
                    }
                    !is_manual
                });
            }
        }

        // 6. 解压需要的覆盖文件到暂存目录
        if !override_entries.is_empty() {
            on_progress(PackUpdateProgress::Overrides);
            let pack = plan.target_plan.pack_path.clone();
            let dest = files_staging.clone();
            tokio::task::spawn_blocking(move || {
                super::super::plan::extract_overrides(&pack, &override_entries, &dest)
            })
            .await
            .map_err(|e| ModpackError::Invalid(format!("解压配置文件失败：{e}")))??;
        }

        // 7. 若新包带本地补丁库，先解压到暂存目录（后续纳入回滚快照与事务写盘）
        let local_libs_staged = if !plan.target_plan.local_libraries.is_empty() {
            let pack = plan.target_plan.pack_path.clone();
            let libs = plan.target_plan.local_libraries.clone();
            let libs_stage = staging.join("local-libs");
            tokio::task::spawn_blocking({
                let libs_stage = libs_stage.clone();
                move || super::super::plan::extract_overrides(&pack, &libs, &libs_stage)
            })
            .await
            .map_err(|e| ModpackError::Invalid(format!("解压补丁库失败：{e}")))??;
            Some(libs_stage)
        } else {
            None
        };

        // 8. 事务应用阶段：打快照、写回滚记录、落地文件与补丁库、更新元数据
        on_progress(PackUpdateProgress::Applying);
        apply_staged_update_with_extras(
            game,
            &instance,
            plan,
            version_id,
            writes,
            removals,
            preserved_player_modified,
            skipped_manual,
            &skipped_manual_keys,
            local_libs_staged.as_deref(),
        )
        .await
    }
    .await;

    // 无条件清理暂存目录及在线下载的临时整合包目录（计划已被启动消耗，避免报错时漏下整包数百 MB 残留）
    super::super::discard_staging(&staging).await;
    if let Some(temp_dir) = &plan.temp_pack_dir {
        super::super::discard_staging(temp_dir).await;
    }
    result
}

#[cfg_attr(not(test), allow(dead_code))]
#[allow(clippy::too_many_arguments)]
pub(super) async fn apply_staged_update(
    game: &GameDir,
    instance: &Instance,
    plan: &PackUpdatePlan,
    version_id: String,
    writes: Vec<PreparedWrite>,
    removals: Vec<String>,
    preserved_player_modified: u32,
    skipped_manual: u32,
) -> Result<PackUpdateOutcome, ModpackError> {
    apply_staged_update_with_extras(
        game,
        instance,
        plan,
        version_id,
        writes,
        removals,
        preserved_player_modified,
        skipped_manual,
        &HashSet::new(),
        None,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn apply_staged_update_with_extras(
    game: &GameDir,
    instance: &Instance,
    plan: &PackUpdatePlan,
    version_id: String,
    writes: Vec<PreparedWrite>,
    removals: Vec<String>,
    preserved_player_modified: u32,
    skipped_manual: u32,
    skipped_manual_keys: &HashSet<String>,
    local_libs_staged: Option<&Path>,
) -> Result<PackUpdateOutcome, ModpackError> {
    let inst_dir = instance.game_dir(game)?;
    let store = ContentStore::new(game.root().join(STORE_DIR));

    // 先对内容目录（mods/resourcepacks/shaderpacks）打一个既有快照，联动「改动历史」与时间线
    let content_mgr = InstanceContent::for_game(game, &inst_dir);
    content_mgr.snapshot_before_change().await;
    let tl_guard = content_mgr.begin_timeline_change().await;

    // 读取更新前的旧基线与旧补丁（用于无损回滚）
    let prev_origin = load_origin(&inst_dir)?;
    let prev_patches =
        patches::load_for_instance(&inst_dir).map_err(lumi_install::InstallError::from)?;

    // 第一阶段：把所有将被覆盖或移除的现有文件先复制/备份进 ContentStore，构造完整回滚清单
    let mut restored_files = Vec::new();
    let mut added_files = Vec::new();
    let mut backed_up_paths: HashSet<String> = HashSet::new();

    for disk_rel in &removals {
        let abs = safe_join(&inst_dir, disk_rel)?;
        if abs.is_file() {
            let sha1 = sha1_file(&abs).await.map_err(|source| ModpackError::Io {
                path: abs.clone(),
                source,
            })?;
            store
                .add_copy(&abs, &sha1)
                .await
                .map_err(|source| ModpackError::Io { path: abs, source })?;
            if backed_up_paths.insert(disk_rel.to_lowercase()) {
                restored_files.push(RollbackFile {
                    path: disk_rel.clone(),
                    sha1,
                });
            }
        }
    }

    for write in &writes {
        if let Some(old_rel) = &write.disk_path
            && !old_rel.eq_ignore_ascii_case(&write.rel_path)
        {
            let old_abs = safe_join(&inst_dir, old_rel)?;
            if old_abs.is_file() {
                let sha1 = sha1_file(&old_abs)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: old_abs.clone(),
                        source,
                    })?;
                store
                    .add_copy(&old_abs, &sha1)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: old_abs,
                        source,
                    })?;
                if backed_up_paths.insert(old_rel.to_lowercase()) {
                    restored_files.push(RollbackFile {
                        path: old_rel.clone(),
                        sha1,
                    });
                }
            }
        }

        let target_abs = safe_join(&inst_dir, &write.rel_path)?;
        if target_abs.is_file() {
            let sha1 = sha1_file(&target_abs)
                .await
                .map_err(|source| ModpackError::Io {
                    path: target_abs.clone(),
                    source,
                })?;
            store
                .add_copy(&target_abs, &sha1)
                .await
                .map_err(|source| ModpackError::Io {
                    path: target_abs,
                    source,
                })?;
            if backed_up_paths.insert(write.rel_path.to_lowercase()) {
                restored_files.push(RollbackFile {
                    path: write.rel_path.clone(),
                    sha1,
                });
            }
        } else {
            added_files.push(RollbackFile {
                path: write.rel_path.clone(),
                sha1: write.sha1.clone(),
            });
        }
    }

    // 备份将被新包本地补丁库覆盖的 Lumi/libraries/* 文件，并记录新增补丁库以便回滚删除
    let mut local_lib_copies: Vec<(PathBuf, String)> = Vec::new();
    if let Some(libs_stage) = local_libs_staged {
        for rel_sub in walk_rel_files_sync(libs_stage) {
            let staged = libs_stage.join(&rel_sub);
            let inst_rel = format!("{META_DIR}/{LOCAL_LIBS_DIR}/{}", normalize_rel(&rel_sub));
            let target_abs = safe_join(&inst_dir, &inst_rel)?;
            if target_abs.is_file() {
                let sha1 = sha1_file(&target_abs)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: target_abs.clone(),
                        source,
                    })?;
                store
                    .add_copy(&target_abs, &sha1)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: target_abs,
                        source,
                    })?;
                if backed_up_paths.insert(inst_rel.to_lowercase()) {
                    restored_files.push(RollbackFile {
                        path: inst_rel.clone(),
                        sha1,
                    });
                }
            } else {
                let sha1 = sha1_file(&staged)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: staged.clone(),
                        source,
                    })?;
                added_files.push(RollbackFile {
                    path: inst_rel.clone(),
                    sha1,
                });
            }
            local_lib_copies.push((staged, inst_rel));
        }
    }

    let from_version = instance
        .config
        .source
        .as_ref()
        .map(|s| s.version.clone())
        .unwrap_or_else(|| instance.config.game_version.clone());
    let from_pack_name = instance
        .config
        .source
        .as_ref()
        .map(|s| s.name.clone())
        .unwrap_or_else(|| instance.config.name.clone());

    let mut rollback_record = PackRollbackRecord {
        format_version: MANIFEST_FORMAT,
        created_at: lumi_foundation::now_millis() as f64,
        from_pack_name,
        from_pack_version: from_version.clone(),
        to_pack_version: plan.preview.target_pack_version.clone(),
        prev_game_version: instance.config.game_version.clone(),
        prev_loader: instance.config.loader.clone(),
        prev_version_id: instance.config.version_id.clone(),
        prev_source: instance.config.source.clone(),
        prev_recommended_memory_mb: instance.config.recommended_memory_mb,
        prev_origin,
        prev_patches,
        restored_files,
        added_files,
        in_progress: true,
    };

    // 在改动任何实例文件之前，先原子落盘带 `in_progress: true` 标记的回滚清单
    let rollback_path = inst_dir.join(META_DIR).join(ROLLBACK_FILE);
    write_json_atomic_async(&rollback_path, &rollback_record).await?;

    // 第二、三阶段包裹在事务块内：任何一步出错立即自动回滚，绝不留半新半旧实例
    let apply_result: Result<(u32, u32, u32, u32), ModpackError> = async {
        // 第二阶段：执行移除与原子写入
        let mut removed_done = 0u32;
        for disk_rel in &removals {
            let abs = safe_join(&inst_dir, disk_rel)?;
            if abs.is_file() {
                tokio::fs::remove_file(&abs)
                    .await
                    .map_err(|source| ModpackError::Io { path: abs, source })?;
                removed_done += 1;
            }
        }

        let mut added_done = 0u32;
        let mut updated_done = 0u32;
        let mut overwritten_modified = 0u32;
        for write in writes {
            if let Some(old_rel) = &write.disk_path
                && !old_rel.eq_ignore_ascii_case(&write.rel_path)
            {
                let old_abs = safe_join(&inst_dir, old_rel)?;
                if old_abs.is_file() {
                    tokio::fs::remove_file(&old_abs)
                        .await
                        .map_err(|source| ModpackError::Io {
                            path: old_abs,
                            source,
                        })?;
                }
            }
            let dest = safe_join(&inst_dir, &write.rel_path)?;
            if let Some(parent) = dest.parent() {
                tokio::fs::create_dir_all(parent)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: parent.to_path_buf(),
                        source,
                    })?;
            }
            // 同盘直接 rename，失败则放到阻塞线程池执行原子复制（避免卡住 Tokio 工作线程）
            if tokio::fs::rename(&write.staged_file, &dest).await.is_err() {
                let staged = write.staged_file.clone();
                let dest_copy = dest.clone();
                tokio::task::spawn_blocking(move || -> Result<(), ModpackError> {
                    let mut src =
                        std::fs::File::open(&staged).map_err(|source| ModpackError::Io {
                            path: staged,
                            source,
                        })?;
                    write_atomic_from(&dest_copy, &mut src)?;
                    Ok(())
                })
                .await
                .map_err(|e| ModpackError::Invalid(format!("写入文件任务失败：{e}")))??;
            }
            match write.kind {
                WriteKind::Added => added_done += 1,
                WriteKind::Updated => updated_done += 1,
                WriteKind::OverwrittenModified => overwritten_modified += 1,
            }
        }

        for (staged, inst_rel) in local_lib_copies {
            let dest = safe_join(&inst_dir, &inst_rel)?;
            if let Some(parent) = dest.parent() {
                tokio::fs::create_dir_all(parent)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: parent.to_path_buf(),
                        source,
                    })?;
            }
            if tokio::fs::rename(&staged, &dest).await.is_err() {
                let dest_copy = dest.clone();
                tokio::task::spawn_blocking(move || -> Result<(), ModpackError> {
                    let mut src =
                        std::fs::File::open(&staged).map_err(|source| ModpackError::Io {
                            path: staged,
                            source,
                        })?;
                    write_atomic_from(&dest_copy, &mut src)?;
                    Ok(())
                })
                .await
                .map_err(|e| ModpackError::Invalid(format!("写入补丁库失败：{e}")))??;
            }
        }

        // 第三阶段：更新基线清单（过滤被玩家跳过的手动补件）、补丁与 instance.json
        let mut effective_origin = plan.target_origin.clone();
        if !skipped_manual_keys.is_empty() {
            let prev_map: HashMap<String, (String, String)> = rollback_record
                .prev_origin
                .as_ref()
                .map(|po| {
                    po.files
                        .iter()
                        .map(|(k, v)| (normalize_rel(k).to_lowercase(), (k.clone(), v.clone())))
                        .collect()
                })
                .unwrap_or_default();
            effective_origin
                .files
                .retain(|k, _| !skipped_manual_keys.contains(&normalize_rel(k).to_lowercase()));
            for key_lower in skipped_manual_keys {
                if let Some((old_rel, old_sha1)) = prev_map.get(key_lower) {
                    effective_origin
                        .files
                        .insert(old_rel.clone(), old_sha1.clone());
                }
            }
        }
        let origin_path = inst_dir.join(META_DIR).join(ORIGIN_FILE);
        write_json_atomic_async(&origin_path, &effective_origin).await?;
        if let Some(bundle) = &plan.target_plan.patches {
            patches::save_for_instance(&inst_dir, bundle)?;
        } else {
            let patches_path = inst_dir.join(META_DIR).join(PATCHES_FILE);
            if patches_path.is_file() {
                tokio::fs::remove_file(&patches_path)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: patches_path,
                        source,
                    })?;
            }
        }

        let prev_cover_url = instance
            .config
            .source
            .as_ref()
            .and_then(|s| s.cover_url.clone());
        let next_source = PackSource {
            kind: plan.target_plan.preview.format.source_kind().to_owned(),
            name: plan.target_plan.preview.name.clone(),
            version: plan.target_plan.preview.version.clone(),
            project_id: plan.target_origin.project_id.clone(),
            version_id: plan.target_origin.version_id.clone(),
            cover_url: prev_cover_url,
        };
        let next_game_version = plan.target_plan.preview.game_version.clone();
        let next_loader = plan.target_plan.preview.loader.clone();
        let next_ram = plan
            .target_plan
            .preview
            .recommended_memory_mb
            .or(instance.config.recommended_memory_mb);

        instance::update(game, &instance.id, |config| {
            config.game_version = next_game_version;
            config.loader = next_loader;
            config.version_id = version_id;
            config.source = Some(next_source);
            config.recommended_memory_mb = next_ram;
        })?;

        Ok((removed_done, added_done, updated_done, overwritten_modified))
    }
    .await;

    let (removed_done, added_done, updated_done, overwritten_modified) = match apply_result {
        Ok(counts) => {
            // 全部落盘成功后清除事务进行中标记，保留记录供玩家手动一键回滚
            rollback_record.in_progress = false;
            write_json_atomic_async(&rollback_path, &rollback_record).await?;
            counts
        }
        Err(apply_err) => {
            tracing::warn!(
                instance = %instance.id,
                error = %apply_err,
                "整合包更新写盘阶段失败，正在自动回滚至更新前状态"
            );
            match rollback_with_record(game, &instance.id, &inst_dir, &rollback_record, false).await
            {
                Ok(_) => {
                    return Err(ModpackError::Invalid(format!(
                        "整合包更新中途失败，已自动恢复到更新前状态：{apply_err}"
                    )));
                }
                Err(rb_err) => {
                    tracing::error!(
                        instance = %instance.id,
                        apply_error = %apply_err,
                        rollback_error = %rb_err,
                        "自动回滚也未完成，保留事务标记待下次启动自动重试"
                    );
                    return Err(ModpackError::Invalid(format!(
                        "整合包更新中途失败（{apply_err}），自动恢复时也遇到问题（{rb_err}），下次打开启动器会自动重试恢复"
                    )));
                }
            }
        }
    };

    content_mgr
        .finish_timeline_change(
            tl_guard,
            format!("更新整合包至 {}", plan.preview.target_pack_version),
        )
        .await;

    tracing::info!(
        instance = %instance.id,
        from = %from_version,
        to = %plan.preview.target_pack_version,
        added = added_done,
        updated = updated_done,
        removed = removed_done,
        "整合包无损更新完成"
    );

    Ok(PackUpdateOutcome {
        instance_id: instance.id.clone(),
        from_version,
        to_version: plan.preview.target_pack_version.clone(),
        added: added_done,
        updated: updated_done,
        removed: removed_done,
        preserved_player_added: plan.preview.player_added_count,
        preserved_player_modified,
        overwritten_modified,
        skipped_manual,
    })
}

/// 一键无损回滚最近一次整合包更新：
/// 恢复所有旧文件与配置、移除本次更新新增的文件、还原 `pack-origin.json`、`patches.json` 与 `instance.json`。
pub async fn rollback(
    game: &GameDir,
    instance_id: &str,
) -> Result<PackRollbackOutcome, ModpackError> {
    let instance = instance::load(game, instance_id)?
        .ok_or_else(|| ModpackError::Invalid("找不到这个实例，可能已经被删除".to_owned()))?;
    if instance.config.link.is_some() {
        return Err(ModpackError::Invalid(
            "外部关联实例不支持回滚整合包更新".to_owned(),
        ));
    }
    let inst_dir = instance.game_dir(game)?;
    let record = load_rollback(&inst_dir)?
        .ok_or_else(|| ModpackError::Invalid("这个实例没有可回滚的整合包更新记录".to_owned()))?;
    rollback_with_record(game, instance_id, &inst_dir, &record, true).await
}

pub(super) async fn rollback_with_record(
    game: &GameDir,
    instance_id: &str,
    inst_dir: &Path,
    record: &PackRollbackRecord,
    record_timeline: bool,
) -> Result<PackRollbackOutcome, ModpackError> {
    let store = ContentStore::new(game.root().join(STORE_DIR));
    let content_mgr = InstanceContent::for_game(game, inst_dir);
    let tl_guard = if record_timeline {
        Some(content_mgr.begin_timeline_change().await)
    } else {
        None
    };

    // 先验证所有待恢复对象都在 ContentStore 中完好无损，避免回滚到一半失败
    for file in &record.restored_files {
        safe_join(inst_dir, &file.path)?;
        if !store.contains(&file.sha1) {
            return Err(ModpackError::Invalid(format!(
                "回滚所需的旧文件缓存已缺失（{}），无法完整回滚",
                file.path
            )));
        }
    }
    for file in &record.added_files {
        safe_join(inst_dir, &file.path)?;
    }

    // 1. 先移除本次更新新增的文件（移进 ContentStore，即便玩家之后改过也不丢字节）
    let mut removed_count = 0u32;
    for file in &record.added_files {
        let abs = safe_join(inst_dir, &file.path)?;
        if abs.is_file() {
            store
                .take(&abs)
                .await
                .map_err(|source| ModpackError::Io { path: abs, source })?;
            removed_count += 1;
        }
    }

    // 2. 从 ContentStore 恢复所有更新前被覆盖或移除的旧文件
    let mut restored_count = 0u32;
    for file in &record.restored_files {
        let dest = safe_join(inst_dir, &file.path)?;
        store
            .restore(&file.sha1, &dest)
            .await
            .map_err(|source| ModpackError::Io { path: dest, source })?;
        restored_count += 1;
    }

    // 3. 恢复 Lumi/pack-origin.json
    let origin_path = inst_dir.join(META_DIR).join(ORIGIN_FILE);
    match &record.prev_origin {
        Some(prev) => save_origin(inst_dir, prev)?,
        None => {
            if origin_path.is_file() {
                tokio::fs::remove_file(&origin_path)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: origin_path,
                        source,
                    })?;
            }
        }
    }

    // 4. 恢复 Lumi/patches.json
    let patches_path = inst_dir.join(META_DIR).join(PATCHES_FILE);
    match &record.prev_patches {
        Some(prev) => patches::save_for_instance(inst_dir, prev)?,
        None => {
            if patches_path.is_file() {
                tokio::fs::remove_file(&patches_path)
                    .await
                    .map_err(|source| ModpackError::Io {
                        path: patches_path,
                        source,
                    })?;
            }
        }
    }

    // 5. 恢复 instance.json
    let prev_game_version = record.prev_game_version.clone();
    let prev_loader = record.prev_loader.clone();
    let prev_version_id = record.prev_version_id.clone();
    let prev_source = record.prev_source.clone();
    let prev_ram = record.prev_recommended_memory_mb;
    instance::update(game, instance_id, |config| {
        config.game_version = prev_game_version;
        config.loader = prev_loader;
        config.version_id = prev_version_id;
        config.source = prev_source;
        config.recommended_memory_mb = prev_ram;
    })?;

    // 6. 删除已消费的回滚记录，并将回滚后状态记入时间线
    let rollback_path = inst_dir.join(META_DIR).join(ROLLBACK_FILE);
    if rollback_path.is_file() {
        tokio::fs::remove_file(&rollback_path)
            .await
            .map_err(|source| ModpackError::Io {
                path: rollback_path,
                source,
            })?;
    }
    if let Some(guard) = tl_guard {
        let label = if record.in_progress {
            format!("自动恢复中断的整合包更新至 {}", record.from_pack_version)
        } else {
            format!("回滚整合包至 {}", record.from_pack_version)
        };
        content_mgr.finish_timeline_change(guard, label).await;
    }

    tracing::info!(
        instance = %instance_id,
        restored_version = %record.from_pack_version,
        reverted_from = %record.to_pack_version,
        restored_files = restored_count,
        removed_files = removed_count,
        auto_recovery = record.in_progress,
        "整合包更新已无损回滚"
    );

    Ok(PackRollbackOutcome {
        instance_id: instance_id.to_owned(),
        restored_version: record.from_pack_version.clone(),
        reverted_from: record.to_pack_version.clone(),
        restored_files: restored_count,
        removed_files: removed_count,
    })
}
