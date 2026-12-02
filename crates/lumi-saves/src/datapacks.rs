//! 单人世界的数据包（`saves/<世界>/datapacks/`）本地管理：列出、启停、移除与安全安装。

use std::fs::Metadata;
use std::path::{Path, PathBuf};

use serde::Serialize;

use lumi_foundation::fs::{UnsafePath, safe_file_name, safe_join, write_atomic};

const DATAPACKS_DIR: &str = "datapacks";
const DISABLED_SUFFIX: &str = ".disabled";
const PACK_MCMETA: &str = "pack.mcmeta";
const PACK_MCMETA_DISABLED: &str = "pack.mcmeta.lumi-disabled";
/// 单份数据包压缩包上限（512 MiB）
const MAX_DATAPACK_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct DatapackEntry {
    pub file_name: String,
    pub name: String,
    pub enabled: bool,
    pub is_dir: bool,
    pub size: f64,
}

fn world_datapacks_dir(instance_dir: &Path, world: &str) -> Result<PathBuf, UnsafePath> {
    let world_dir = safe_join(&instance_dir.join("saves"), world)?;
    Ok(world_dir.join(DATAPACKS_DIR))
}

fn io_unsafe(err: UnsafePath) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidInput, err)
}

fn dir_size_limited(dir: &Path, depth: usize) -> u64 {
    if depth > 8 {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter_map(|e| {
            let meta = std::fs::symlink_metadata(e.path()).ok()?;
            if meta.is_symlink() {
                None
            } else if meta.is_dir() {
                Some(dir_size_limited(&e.path(), depth + 1))
            } else {
                Some(meta.len())
            }
        })
        .sum()
}

fn classify_entry(file_name: &str, meta: &Metadata, path: &Path) -> Option<DatapackEntry> {
    if meta.is_symlink() {
        return None;
    }
    if meta.is_dir() {
        // 原版 Minecraft 会加载任何包含 `pack.mcmeta` 的子目录（不看目录名后缀）；停用状态靠改名 `pack.mcmeta` 生效。
        let has_enabled = path.join(PACK_MCMETA).is_file();
        let has_disabled = path.join(PACK_MCMETA_DISABLED).is_file();
        if !has_enabled && !has_disabled {
            return None;
        }
        let enabled = has_enabled;
        let name = if !enabled {
            file_name
                .strip_suffix(DISABLED_SUFFIX)
                .filter(|base| !base.is_empty())
                .unwrap_or(file_name)
                .to_owned()
        } else {
            file_name.to_owned()
        };
        return Some(DatapackEntry {
            file_name: file_name.to_owned(),
            name,
            enabled,
            is_dir: true,
            size: dir_size_limited(path, 0) as f64,
        });
    }
    if !meta.is_file() {
        return None;
    }
    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with(".zip.disabled") {
        let trimmed = &file_name[..file_name.len() - ".zip.disabled".len()];
        return Some(DatapackEntry {
            file_name: file_name.to_owned(),
            name: trimmed.to_owned(),
            enabled: false,
            is_dir: false,
            size: meta.len() as f64,
        });
    }
    if lower.ends_with(".zip") {
        let trimmed = &file_name[..file_name.len() - ".zip".len()];
        return Some(DatapackEntry {
            file_name: file_name.to_owned(),
            name: trimmed.to_owned(),
            enabled: true,
            is_dir: false,
            size: meta.len() as f64,
        });
    }
    None
}

/// 列出世界里已安装的数据包。
pub fn list(instance_dir: &Path, world: &str) -> Result<Vec<DatapackEntry>, UnsafePath> {
    let dir = world_datapacks_dir(instance_dir, world)?;
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if let Some(parsed) = classify_entry(&name, &meta, &path) {
            out.push(parsed);
        }
    }
    out.sort_by(|a, b| {
        b.enabled
            .cmp(&a.enabled)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.file_name.cmp(&b.file_name))
    });
    Ok(out)
}

/// 启用或停用指定数据包，返回调整后的文件名。
pub fn set_enabled(
    instance_dir: &Path,
    world: &str,
    file_name: &str,
    enabled: bool,
) -> Result<String, std::io::Error> {
    let dir = world_datapacks_dir(instance_dir, world).map_err(io_unsafe)?;
    let current = safe_join(&dir, file_name).map_err(io_unsafe)?;
    let meta = std::fs::symlink_metadata(&current)?;
    if meta.is_symlink() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "拒绝操作符号链接",
        ));
    }
    if meta.is_dir() {
        let active_meta = current.join(PACK_MCMETA);
        let disabled_meta = current.join(PACK_MCMETA_DISABLED);
        if enabled {
            if !active_meta.exists() && disabled_meta.is_file() {
                std::fs::rename(&disabled_meta, &active_meta)?;
            } else if !active_meta.is_file() {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "找不到可启用的 pack.mcmeta",
                ));
            }
        } else if !disabled_meta.exists() && active_meta.is_file() {
            std::fs::rename(&active_meta, &disabled_meta)?;
        } else if !disabled_meta.is_file() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                "找不到可停用的 pack.mcmeta",
            ));
        }
        return Ok(file_name.to_owned());
    }
    let next_name = if enabled {
        if let Some(stripped) = file_name.strip_suffix(DISABLED_SUFFIX) {
            stripped.to_owned()
        } else {
            return Ok(file_name.to_owned());
        }
    } else if file_name.ends_with(DISABLED_SUFFIX) {
        return Ok(file_name.to_owned());
    } else {
        format!("{file_name}{DISABLED_SUFFIX}")
    };
    let next_path = safe_join(&dir, &next_name).map_err(io_unsafe)?;
    if next_path.exists() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            format!("已存在同名文件 {next_name}"),
        ));
    }
    std::fs::rename(&current, &next_path)?;
    Ok(next_name)
}

#[cfg(windows)]
fn move_to_trash(path: &Path) -> Result<(), std::io::Error> {
    trash::delete(path).map_err(|e| std::io::Error::other(format!("移入回收站失败：{e}")))
}

#[cfg(not(windows))]
fn move_to_trash(path: &Path) -> Result<(), std::io::Error> {
    let meta = std::fs::symlink_metadata(path)?;
    if meta.is_dir() {
        std::fs::remove_dir_all(path)
    } else {
        std::fs::remove_file(path)
    }
}

/// 从世界中安全移除指定数据包（Windows 下移入系统回收站，绝不静默永久删除）。
pub fn remove(instance_dir: &Path, world: &str, file_name: &str) -> Result<(), std::io::Error> {
    let dir = world_datapacks_dir(instance_dir, world).map_err(io_unsafe)?;
    let target = safe_join(&dir, file_name).map_err(io_unsafe)?;
    let meta = std::fs::symlink_metadata(&target)?;
    if meta.is_symlink() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "拒绝删除符号链接",
        ));
    }
    move_to_trash(&target)
}

/// 将已校验的 `.zip` 数据包安全放入 `saves/<世界>/datapacks/`。
pub fn install_zip(
    instance_dir: &Path,
    world: &str,
    source_zip: &Path,
    suggested_name: &str,
) -> Result<String, std::io::Error> {
    let dir = world_datapacks_dir(instance_dir, world).map_err(io_unsafe)?;
    let meta = std::fs::metadata(source_zip)?;
    if !meta.is_file() || meta.len() > MAX_DATAPACK_BYTES {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "数据包文件大小不合法",
        ));
    }
    let clean = safe_file_name(suggested_name).unwrap_or("datapack.zip");
    let ensured = if clean.to_ascii_lowercase().ends_with(".zip") {
        clean.to_owned()
    } else {
        format!("{clean}.zip")
    };
    std::fs::create_dir_all(&dir)?;
    let stem = ensured.strip_suffix(".zip").unwrap_or(&ensured);
    let mut candidate = ensured.clone();
    let mut seq = 2u32;
    while safe_join(&dir, &candidate).map_err(io_unsafe)?.exists()
        || safe_join(&dir, &format!("{candidate}{DISABLED_SUFFIX}"))
            .map_err(io_unsafe)?
            .exists()
    {
        candidate = format!("{stem} ({seq}).zip");
        seq += 1;
        if seq > 200 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::AlreadyExists,
                "同名数据包过多",
            ));
        }
    }
    let dest = safe_join(&dir, &candidate).map_err(io_unsafe)?;
    let bytes = std::fs::read(source_zip)?;
    write_atomic(&dest, &bytes).map_err(std::io::Error::other)?;
    Ok(candidate)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_toggles_and_removes_datapacks_without_traversal() {
        let root = tempfile::tempdir().unwrap();
        let src = root.path().join("terralith.zip");
        std::fs::write(&src, b"PK\x03\x04demo").unwrap();

        let world_dir = root.path().join("saves/world1");
        std::fs::create_dir_all(world_dir.join("datapacks/folder_pack")).unwrap();
        std::fs::write(world_dir.join("datapacks/folder_pack/pack.mcmeta"), "{}").unwrap();

        let installed = install_zip(root.path(), "world1", &src, "terralith.zip").unwrap();
        assert_eq!(installed, "terralith.zip");
        let second = install_zip(root.path(), "world1", &src, "terralith.zip").unwrap();
        assert_eq!(second, "terralith (2).zip");

        let items = list(root.path(), "world1").unwrap();
        assert_eq!(items.len(), 3);
        assert!(items.iter().all(|e| e.enabled));

        let disabled_name = set_enabled(root.path(), "world1", "terralith.zip", false).unwrap();
        assert_eq!(disabled_name, "terralith.zip.disabled");
        let disabled_folder = set_enabled(root.path(), "world1", "folder_pack", false).unwrap();
        assert_eq!(disabled_folder, "folder_pack");
        assert!(
            !world_dir.join("datapacks/folder_pack/pack.mcmeta").exists(),
            "文件夹数据包停用后不能保留 pack.mcmeta，否则原版 Minecraft 仍会加载"
        );
        assert!(
            world_dir
                .join("datapacks/folder_pack/pack.mcmeta.lumi-disabled")
                .is_file()
        );
        let listed_after_disable = list(root.path(), "world1").unwrap();
        assert!(
            listed_after_disable
                .iter()
                .any(|e| e.file_name == "folder_pack" && e.is_dir && !e.enabled)
        );
        let reenabled_folder = set_enabled(root.path(), "world1", "folder_pack", true).unwrap();
        assert_eq!(reenabled_folder, "folder_pack");
        assert!(
            world_dir
                .join("datapacks/folder_pack/pack.mcmeta")
                .is_file()
        );
        assert!(
            set_enabled(root.path(), "../escape", "terralith.zip", false).is_err(),
            "必须拒绝世界名路径穿越"
        );
        assert!(
            remove(root.path(), "world1", "../outside.zip").is_err(),
            "必须拒绝文件名路径穿越"
        );

        let reenabled = set_enabled(root.path(), "world1", "terralith.zip.disabled", true).unwrap();
        assert_eq!(reenabled, "terralith.zip");

        let folder_zip_path = world_dir.join("datapacks/terralith (2).zip");
        std::fs::remove_file(&folder_zip_path).ok();
        assert_eq!(list(root.path(), "world1").unwrap().len(), 2);
    }
}
