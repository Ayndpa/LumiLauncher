//! Mojang 官方新闻与 Java 版更新公告（IPC 薄包装，实际拉取与缓存逻辑在 `launcher_core::meta::news`）。

use launcher_core::meta::NewsEntry;
use tauri::State;

use crate::error::AppError;
use crate::state::AppState;

/// 获取 Mojang 官方启动器资讯与 Java 版更新公告（带 6 小时内存/磁盘缓存）。
#[tauri::command]
#[specta::specta]
pub async fn news_feed(state: State<'_, AppState>) -> Result<Vec<NewsEntry>, AppError> {
    let client = state.http_client();
    Ok(launcher_core::meta::fetch_news_feed(&client, &state.data_dir).await)
}
