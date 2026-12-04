//! 读 Modrinth App 的实例清单。
//!
//! SQLite 只读访问已收口至 `lumi-storage::modrinth_reader`，本模块仅负责将原始行映射为
//! 安全校验后的 [`ForeignInstance`]。

use std::path::{Path, PathBuf};

use lumi_storage::modrinth_reader::{ModrinthAppRow, read_modrinth_app_db};

use super::Launcher;
use super::foreign::ForeignInstance;
use crate::instance::{LoaderKind, LoaderRef};

/// Modrinth App 的数据库（跨 Windows / macOS / Linux + `theseus` 旧目录 + Flatpak）。
fn database() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA").map(PathBuf::from) {
        candidates.push(appdata.join("ModrinthApp").join("app.db"));
        candidates.push(appdata.join("com.modrinth.theseus").join("app.db"));
    }
    #[cfg(target_os = "macos")]
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        let support = home.join("Library").join("Application Support");
        candidates.push(support.join("ModrinthApp").join("app.db"));
        candidates.push(support.join("com.modrinth.theseus").join("app.db"));
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from) {
            candidates.push(xdg.join("ModrinthApp").join("app.db"));
            candidates.push(xdg.join("com.modrinth.theseus").join("app.db"));
        }
        if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            candidates.push(home.join(".local/share/ModrinthApp/app.db"));
            candidates.push(home.join(".config/com.modrinth.theseus/app.db"));
            candidates.push(home.join(".var/app/com.modrinth.ModrinthApp/data/ModrinthApp/app.db"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// 电脑上 Modrinth App 的全部实例；没装、读不了时是空的（读不了记日志）
pub fn instances() -> Vec<ForeignInstance> {
    let Some(db) = database() else {
        return Vec::new();
    };
    let Some(data_dir) = db.parent() else {
        return Vec::new();
    };
    match read_modrinth_app_db(&db, data_dir) {
        Ok(snapshot) => snapshot
            .rows
            .into_iter()
            .filter_map(|row| to_instance(&snapshot.profiles_base, row))
            .collect(),
        Err(error) => {
            tracing::warn!(%error, "读不了 Modrinth App 的实例清单");
            Vec::new()
        }
    }
}

fn to_instance(base: &Path, row: ModrinthAppRow) -> Option<ForeignInstance> {
    // 文件夹名来自别人的数据库：只认单层的名字，不让它指到 profiles/ 外面
    let folder_name = crate::fs::safe_file_name(&row.rel_path).ok()?;
    let folder = base.join(folder_name);
    if !folder.is_dir() {
        return None;
    }
    let game_version = row.game_version.filter(|v| !v.is_empty())?;
    let kind = match row
        .loader
        .as_deref()
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("neoforge") => Some(LoaderKind::NeoForge),
        Some("forge") => Some(LoaderKind::Forge),
        Some("fabric") => Some(LoaderKind::Fabric),
        Some("quilt") => Some(LoaderKind::Quilt),
        _ => None,
    };
    let loader = kind.and_then(|kind| {
        let version = row.loader_version.filter(|v| !v.is_empty())?;
        Some(LoaderRef { kind, version })
    });
    Some(ForeignInstance {
        launcher: Launcher::ModrinthApp,
        name: if row.name.trim().is_empty() {
            row.rel_path
        } else {
            row.name
        },
        game_version,
        loader,
        game_dir: folder.clone(),
        folder,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_valid_rows_and_rejects_traversal_or_missing_dirs() {
        let temp = tempfile::tempdir().unwrap();
        let profiles = temp.path().join("profiles");
        std::fs::create_dir_all(profiles.join("生存")).unwrap();

        let ok = to_instance(
            &profiles,
            ModrinthAppRow {
                rel_path: "生存".to_owned(),
                name: "我的生存".to_owned(),
                game_version: Some("1.21.1".to_owned()),
                loader: Some("neoforge".to_owned()),
                loader_version: Some("21.1.77".to_owned()),
            },
        )
        .unwrap();
        assert_eq!(ok.name, "我的生存");
        assert_eq!(ok.launcher, Launcher::ModrinthApp);
        assert_eq!(
            ok.loader,
            Some(LoaderRef {
                kind: LoaderKind::NeoForge,
                version: "21.1.77".into()
            })
        );

        assert!(
            to_instance(
                &profiles,
                ModrinthAppRow {
                    rel_path: "..".to_owned(),
                    name: "坏的".to_owned(),
                    game_version: Some("1.21.1".to_owned()),
                    loader: None,
                    loader_version: None,
                },
            )
            .is_none()
        );
        assert!(
            to_instance(
                &profiles,
                ModrinthAppRow {
                    rel_path: "没文件夹".to_owned(),
                    name: "x".to_owned(),
                    game_version: Some("1.20.1".to_owned()),
                    loader: Some("fabric".to_owned()),
                    loader_version: Some("0.15.3".to_owned()),
                },
            )
            .is_none()
        );
    }
}
