//! 共享资源包/服务器/选项管理与启动前后同步钩子。

use super::*;

/// 共享资源包 / 光影包条目（用于可视化管理弹窗）
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SharedPackEntry {
    pub name: String,
    pub is_dir: bool,
    pub bytes: f64,
}

/// 共享服务器条目（用于可视化管理弹窗）
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SharedServerEntry {
    pub name: String,
    pub address: String,
}

impl From<ServerEntry> for SharedServerEntry {
    fn from(entry: ServerEntry) -> Self {
        Self {
            name: entry.name,
            address: entry.address,
        }
    }
}

/// 共享库读取：当前已同步的 `options.txt` 全部键值
pub fn read_shared_options(game: &GameDir) -> BTreeMap<String, String> {
    read_options_map(&shared_root(game).join(OPTIONS_FILE))
}

/// 共享库保存：整体原子写回 `options.txt`（支持在可视化编辑器中增改或取消单条同步）
pub fn write_shared_options(
    game: &GameDir,
    entries: &BTreeMap<String, String>,
) -> Result<BTreeMap<String, String>, SyncError> {
    let root = shared_root(game);
    std::fs::create_dir_all(&root).map_err(io_err(&root))?;
    let mut cleaned = BTreeMap::new();
    for (k, v) in entries {
        let key = k.trim();
        if key.is_empty() || key.contains([':', '\r', '\n']) || is_forbidden_option_key(key) {
            continue;
        }
        let val: String = v.chars().filter(|c| !matches!(c, '\r' | '\n')).collect();
        cleaned.insert(key.to_owned(), val);
    }
    let path = root.join(OPTIONS_FILE);
    if cleaned.is_empty() {
        let _ = std::fs::remove_file(&path);
    } else {
        let mut lines: Vec<String> = cleaned.iter().map(|(k, v)| format!("{k}:{v}")).collect();
        lines.sort();
        let mut out = lines.join("\n");
        out.push('\n');
        write_atomic(&path, out.as_bytes())?;
    }
    Ok(cleaned)
}

/// 读取共享库中的服务器列表
pub fn list_shared_servers(game: &GameDir) -> Vec<SharedServerEntry> {
    servers::list_file(&shared_root(game).join(SERVERS_FILE))
        .into_iter()
        .map(SharedServerEntry::from)
        .collect()
}

/// 向共享库添加一条服务器
pub fn add_shared_server(
    game: &GameDir,
    name: &str,
    address: &str,
) -> Result<Vec<SharedServerEntry>, SyncError> {
    let root = shared_root(game);
    std::fs::create_dir_all(&root).map_err(io_err(&root))?;
    servers::add_to_file(&root.join(SERVERS_FILE), name, address)?;
    Ok(list_shared_servers(game))
}

/// 从共享库删除一条服务器
pub fn remove_shared_server(
    game: &GameDir,
    address: &str,
) -> Result<Vec<SharedServerEntry>, SyncError> {
    let path = shared_root(game).join(SERVERS_FILE);
    servers::remove_from_file(&path, address)?;
    Ok(list_shared_servers(game))
}

/// 读取共享库中的命令历史记录
pub fn read_shared_commands(game: &GameDir) -> Vec<String> {
    read_command_lines(&shared_root(game).join(COMMAND_HISTORY_FILE))
}

/// 保存共享库中的命令历史记录
pub fn write_shared_commands(game: &GameDir, lines: &[String]) -> Result<Vec<String>, SyncError> {
    let root = shared_root(game);
    std::fs::create_dir_all(&root).map_err(io_err(&root))?;
    let cleaned = dedupe_commands(lines.iter().cloned());
    write_command_lines(&root.join(COMMAND_HISTORY_FILE), &cleaned)?;
    Ok(cleaned)
}

/// 清空共享库中的创造模式物品栏快照
pub fn clear_shared_hotbar(game: &GameDir) -> Result<(), SyncError> {
    let path = shared_root(game).join(HOTBAR_FILE);
    if path.is_file() {
        std::fs::remove_file(&path).map_err(io_err(&path))?;
    }
    Ok(())
}

/// 列出共享资源包或共享光影包文件夹中的条目与大小
pub fn list_shared_packs(game: &GameDir, kind: SharedFolderKind) -> Vec<SharedPackEntry> {
    if kind == SharedFolderKind::Root {
        return Vec::new();
    }
    let dir = shared_folder_path(game, kind);
    list_pack_entries(&dir)
        .into_iter()
        .map(|name| {
            let path = dir.join(&name);
            let is_dir = path.is_dir();
            let bytes = entry_size_bytes(&path) as f64;
            SharedPackEntry {
                name,
                is_dir,
                bytes,
            }
        })
        .collect()
}

/// 从共享资源包或共享光影包文件夹安全删除单个包
pub fn remove_shared_pack(
    game: &GameDir,
    kind: SharedFolderKind,
    name: &str,
) -> Result<Vec<SharedPackEntry>, SyncError> {
    if kind == SharedFolderKind::Root {
        return Ok(Vec::new());
    }
    let clean_name = safe_file_name(name).map_err(|_| SyncError::SourceNotFound)?;
    let target = shared_folder_path(game, kind).join(clean_name);
    if target.is_dir() {
        std::fs::remove_dir_all(&target).map_err(io_err(&target))?;
    } else if target.is_file() {
        std::fs::remove_file(&target).map_err(io_err(&target))?;
    }
    Ok(list_shared_packs(game, kind))
}

/// 从指定实例导入设置、服务器、命令记录和/或创造模式物品栏到共享库
pub fn import_instance_to_shared(
    game: &GameDir,
    instance_id: &str,
    import_options: bool,
    import_servers: bool,
    import_commands: bool,
    import_hotbar: bool,
) -> Result<(), SyncError> {
    let inst = instance::load(game, instance_id)
        .ok()
        .flatten()
        .ok_or(SyncError::SourceNotFound)?;
    let dir = inst.game_dir(game).map_err(|_| SyncError::SourceNotFound)?;
    let root = shared_root(game);
    std::fs::create_dir_all(&root).map_err(io_err(&root))?;
    if import_options {
        let inst_opts = read_options_map(&dir.join(OPTIONS_FILE));
        write_options_filtered(
            &root.join(OPTIONS_FILE),
            &inst_opts,
            |k| classify_option_key(k).is_some(),
            true,
        )?;
    }
    if import_servers {
        let src_servers = dir.join(SERVERS_FILE);
        if src_servers.is_file() {
            servers::merge_files(&src_servers, &root.join(SERVERS_FILE))?;
        }
    }
    if import_commands {
        let src_cmds = dir.join(COMMAND_HISTORY_FILE);
        if src_cmds.is_file() {
            merge_command_files(&src_cmds, &root.join(COMMAND_HISTORY_FILE))?;
        }
    }
    if import_hotbar {
        let src_hotbar = dir.join(HOTBAR_FILE);
        if src_hotbar.is_file() {
            let bytes = std::fs::read(&src_hotbar).map_err(io_err(&src_hotbar))?;
            write_atomic(&root.join(HOTBAR_FILE), &bytes)?;
        }
    }
    Ok(())
}

pub(super) fn entry_size_bytes(path: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() || meta.file_type().is_symlink() {
        return 0;
    }
    let mut total = 0u64;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            total = total.saturating_add(entry_size_bytes(&entry.path()));
        }
    }
    total
}

/// 游戏启动前自动将共享库增量同步进该实例（开启总开关且该实例参与同步时生效）。
pub fn sync_before_launch(
    game: &GameDir,
    settings: &SyncSettings,
    instance: &Instance,
) -> Result<(), SyncError> {
    if !settings.enabled || !is_participating(instance) {
        return Ok(());
    }
    let root = shared_root(game);
    if !root.is_dir() {
        return Ok(());
    }
    let Ok(dir) = instance.game_dir(game) else {
        return Ok(());
    };
    let eff = effective_sync(settings, &instance.config.overrides.sync_exclusions);
    let _ = push_shared_to_instance(&root, &dir, eff, false)?;
    Ok(())
}

/// 游戏正常退出后自动将该实例改动的设置、新增服务器、命令历史与创造快捷栏增量回写共享库。
pub fn sync_after_exit(
    game: &GameDir,
    settings: &SyncSettings,
    instance: &Instance,
) -> Result<(), SyncError> {
    if !settings.enabled || !is_participating(instance) {
        return Ok(());
    }
    let Ok(dir) = instance.game_dir(game) else {
        return Ok(());
    };
    let eff = effective_sync(settings, &instance.config.overrides.sync_exclusions);
    let root = shared_root(game);
    std::fs::create_dir_all(&root).map_err(io_err(&root))?;

    if eff.options {
        let shared_path = root.join(OPTIONS_FILE);
        let shared_opts = read_options_map(&shared_path);
        let inst_opts = read_options_map(&dir.join(OPTIONS_FILE));
        if shared_opts.is_empty() {
            // 共享库初次为空时按默认种子分类采集，避免全新用户开着同步却零数据
            write_options_filtered(
                &shared_path,
                &inst_opts,
                |k| key_in_seed_categories(k, eff.categories),
                true,
            )?;
        } else {
            // 共享库已有明确配置时：严格只回写共享库中已启用同步的键（绝不重新塞入用户已取消同步的键）
            write_options_filtered(
                &shared_path,
                &inst_opts,
                |k| shared_opts.contains_key(k),
                true,
            )?;
        }
    }
    if eff.servers {
        let inst_servers = dir.join(SERVERS_FILE);
        if inst_servers.is_file() {
            servers::merge_files(&inst_servers, &root.join(SERVERS_FILE))?;
        }
    }
    if eff.command_history {
        let inst_cmds = dir.join(COMMAND_HISTORY_FILE);
        if inst_cmds.is_file() {
            merge_command_files(&inst_cmds, &root.join(COMMAND_HISTORY_FILE))?;
        }
    }
    if eff.hotbar {
        let inst_hotbar = dir.join(HOTBAR_FILE);
        let shared_hotbar = root.join(HOTBAR_FILE);
        if inst_hotbar.is_file() && !files_identical(&inst_hotbar, &shared_hotbar) {
            let bytes = std::fs::read(&inst_hotbar).map_err(io_err(&inst_hotbar))?;
            write_atomic(&shared_hotbar, &bytes)?;
        }
    }
    Ok(())
}
