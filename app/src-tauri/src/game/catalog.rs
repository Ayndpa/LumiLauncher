//! 游戏版本与加载器版本目录查询命令。

use launcher_core::install::loaders::{self, LoaderVersion};
use launcher_core::install::neoforge::{self, NeoForgeVersion};
use launcher_core::instance::LoaderKind;
use launcher_core::meta::{GameVersionEntry, fetch_manifest};
use tauri::State;

use crate::error::AppError;
use crate::state::AppState;

// ---------- 版本列表（新建实例向导用）----------

async fn populate_game_catalog(
    state: &State<'_, AppState>,
) -> Result<(Vec<String>, Vec<GameVersionEntry>), AppError> {
    let manifest = match fetch_manifest(&state.http_client()).await {
        Ok(m) => m,
        Err(_) if state.refresh_proxy_if_changed().is_some() => {
            fetch_manifest(&state.http_client()).await?
        }
        Err(err) => return Err(err.into()),
    };
    let entries = manifest.version_entries();
    let mut versions: Vec<String> = manifest
        .versions
        .into_iter()
        .filter(|v| v.is_release())
        .map(|v| v.id)
        .collect();
    if let Some(latest) = versions.iter().position(|v| v == &manifest.latest.release) {
        versions[..=latest].rotate_right(1);
    }
    *state
        .catalog
        .game_versions
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(versions.clone());
    *state
        .catalog
        .game_version_entries
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(entries.clone());
    Ok((versions, entries))
}

/// 正式版列表（新的在前）
#[tauri::command]
#[specta::specta]
pub async fn catalog_game_versions(state: State<'_, AppState>) -> Result<Vec<String>, AppError> {
    if let Some(cached) = state
        .catalog
        .game_versions
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
    {
        return Ok(cached);
    }
    let (versions, _) = populate_game_catalog(&state).await?;
    Ok(versions)
}

/// 全量 Mojang 版本清单（含正式版 / 快照版 / 愚人节版 / 远古版分类与最新发布标记）
#[tauri::command]
#[specta::specta]
pub async fn catalog_game_version_entries(
    state: State<'_, AppState>,
) -> Result<Vec<GameVersionEntry>, AppError> {
    if let Some(cached) = state
        .catalog
        .game_version_entries
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
    {
        return Ok(cached);
    }
    let (_, entries) = populate_game_catalog(&state).await?;
    Ok(entries)
}

/// 某个游戏版本可用的 NeoForge（新的在前，仅供 `catalog_loader_versions` 内部复用）
async fn fetch_neoforge_versions(
    state: &AppState,
    game_version: &str,
) -> Result<Vec<NeoForgeVersion>, AppError> {
    let cached = state
        .catalog
        .neoforge
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let all = match cached {
        Some(all) => all,
        None => {
            let all =
                match neoforge::fetch_versions_with_doh(&state.http_client(), Some(&state.doh))
                    .await
                {
                    Ok(v) => v,
                    Err(_) if state.refresh_proxy_if_changed().is_some() => {
                        neoforge::fetch_versions_with_doh(&state.http_client(), Some(&state.doh))
                            .await?
                    }
                    Err(err) => return Err(err.into()),
                };
            *state
                .catalog
                .neoforge
                .lock()
                .unwrap_or_else(|e| e.into_inner()) = Some(all.clone());
            all
        }
    };
    Ok(all
        .into_iter()
        .filter(|v| v.game_version == game_version)
        .collect())
}

/// 当前游戏版本可选的加载器版本。None 表示 Lumi 尚未支持这个组合的安装。
#[tauri::command]
#[specta::specta]
pub async fn catalog_loader_versions(
    state: State<'_, AppState>,
    game_version: String,
    kind: LoaderKind,
) -> Result<Option<Vec<LoaderVersion>>, AppError> {
    if !kind.installable_for(&game_version) {
        return Ok(None);
    }
    if kind == LoaderKind::NeoForge {
        return Ok(Some(
            fetch_neoforge_versions(&state, &game_version)
                .await?
                .into_iter()
                .map(|v| LoaderVersion {
                    version: v.version,
                    stable: v.stable,
                })
                .collect(),
        ));
    }
    let versions = match loaders::fetch_versions(&state.http_client(), &game_version, kind).await {
        Ok(v) => v,
        Err(_) if state.refresh_proxy_if_changed().is_some() => {
            loaders::fetch_versions(&state.http_client(), &game_version, kind).await?
        }
        Err(err) => return Err(err.into()),
    };
    Ok(Some(versions))
}
