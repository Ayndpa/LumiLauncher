//! Mojang 官方新闻与 Java 版更新公告（100% 直连官方 launchercontent.mojang.com）：
//! 仅在用户处于首页情报舱时按 6h 缓存懒加载，离线或受限网络静默回退本地缓存或空列表。

use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::error::AppError;
use crate::state::AppState;

const MOJANG_ORIGIN: &str = "https://launchercontent.mojang.com";
const NEWS_URL: &str = "https://launchercontent.mojang.com/v2/news.json";
const PATCH_NOTES_URL: &str = "https://launchercontent.mojang.com/v2/javaPatchNotes.json";
const CACHE_TTL: Duration = Duration::from_secs(6 * 3600);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const CACHE_FILE: &str = "news-cache.json";

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NewsEntry {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub date: String,
    pub category: String,
    pub image_url: Option<String>,
    pub link: Option<String>,
}

type NewsMemoryCache = Mutex<Option<(Instant, Vec<NewsEntry>)>>;

static MEMORY_CACHE: OnceLock<NewsMemoryCache> = OnceLock::new();

#[derive(Debug, Deserialize)]
struct RawImage {
    url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawNewsItem {
    id: Option<String>,
    title: Option<String>,
    text: Option<String>,
    date: Option<String>,
    category: Option<String>,
    read_more_link: Option<String>,
    news_page_image: Option<RawImage>,
    play_page_image: Option<RawImage>,
    image: Option<RawImage>,
}

#[derive(Debug, Deserialize)]
struct RawNewsFeed {
    #[serde(default)]
    entries: Vec<RawNewsItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPatchNote {
    id: Option<String>,
    title: Option<String>,
    version: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    date: Option<String>,
    image: Option<RawImage>,
    short_text: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawPatchNotesFeed {
    #[serde(default)]
    entries: Vec<RawPatchNote>,
}

fn sanitize_https(raw: Option<String>, allow_mojang_relative: bool) -> Option<String> {
    let trimmed = raw?.trim().to_owned();
    if trimmed.is_empty() {
        return None;
    }
    let resolved = if allow_mojang_relative && trimmed.starts_with('/') {
        format!("{MOJANG_ORIGIN}{trimmed}")
    } else {
        trimmed
    };
    if resolved.starts_with("https://") && !resolved.contains([' ', '\n', '\r', '\t']) {
        Some(resolved)
    } else {
        None
    }
}

fn short_date(raw: Option<&str>) -> String {
    let Some(s) = raw else {
        return String::new();
    };
    s.get(..10).unwrap_or(s).to_owned()
}

async fn read_bounded_json<T: DeserializeOwned>(
    response: reqwest::Response,
) -> Result<T, Box<dyn std::error::Error + Send + Sync>> {
    if let Some(len) = response.content_length()
        && len > MAX_RESPONSE_BYTES as u64
    {
        return Err("Mojang 资讯响应超出大小上限".into());
    }
    let mut response = response;
    let mut buf = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if buf.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
            return Err("Mojang 资讯流超出大小上限".into());
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(serde_json::from_slice(&buf)?)
}

async fn fetch_json<T: DeserializeOwned>(
    client: &reqwest::Client,
    url: &str,
) -> Result<T, Box<dyn std::error::Error + Send + Sync>> {
    let response = client
        .get(url)
        .timeout(REQUEST_TIMEOUT)
        .send()
        .await?
        .error_for_status()?;
    read_bounded_json(response).await
}

fn load_disk_cache(data_dir: &Path) -> Option<Vec<NewsEntry>> {
    let raw = std::fs::read(data_dir.join(CACHE_FILE)).ok()?;
    serde_json::from_slice::<Vec<NewsEntry>>(&raw).ok()
}

fn save_disk_cache(data_dir: &Path, items: &[NewsEntry]) {
    if let Ok(bytes) = serde_json::to_vec(items) {
        let _ = launcher_core::fs::write_atomic(&data_dir.join(CACHE_FILE), &bytes);
    }
}

fn normalize_entries(
    news: Option<RawNewsFeed>,
    patches: Option<RawPatchNotesFeed>,
) -> Vec<NewsEntry> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();

    if let Some(feed) = news {
        for item in feed.entries.into_iter().take(16) {
            let Some(title) = item
                .title
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let id = item
                .id
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| title.clone());
            if !seen.insert(id.clone()) {
                continue;
            }
            let image_url = sanitize_https(
                item.play_page_image
                    .and_then(|i| i.url)
                    .or_else(|| item.news_page_image.and_then(|i| i.url))
                    .or_else(|| item.image.and_then(|i| i.url)),
                true,
            );
            let link = sanitize_https(item.read_more_link, false);
            out.push(NewsEntry {
                id,
                title,
                summary: item.text.unwrap_or_default().trim().to_owned(),
                date: short_date(item.date.as_deref()),
                category: item
                    .category
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "news".to_owned()),
                image_url,
                link,
            });
            if out.len() >= 8 {
                break;
            }
        }
    }

    if let Some(feed) = patches {
        let mut added = 0usize;
        for note in feed.entries {
            let Some(title) = note
                .title
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let version = note.version.unwrap_or_default();
            let id = note
                .id
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| format!("patch:{title}"));
            if !seen.insert(id.clone()) {
                continue;
            }
            let category = match note.kind.as_deref() {
                Some("release") => "release".to_owned(),
                Some("snapshot") => "snapshot".to_owned(),
                _ => "patch".to_owned(),
            };
            let summary = note
                .short_text
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
                .unwrap_or(version);
            let image_url = sanitize_https(note.image.and_then(|i| i.url), true);
            out.push(NewsEntry {
                id,
                title,
                summary,
                date: short_date(note.date.as_deref()),
                category,
                image_url,
                link: Some("https://www.minecraft.net/en-us/articles".to_owned()),
            });
            added += 1;
            if added >= 4 {
                break;
            }
        }
    }

    out.sort_by(|a, b| b.date.cmp(&a.date));
    out.truncate(12);
    out
}

/// 获取 Mojang 官方启动器资讯与 Java 版更新公告（带 6 小时内存/磁盘缓存）。
#[tauri::command]
#[specta::specta]
pub async fn news_feed(state: State<'_, AppState>) -> Result<Vec<NewsEntry>, AppError> {
    let cache = MEMORY_CACHE.get_or_init(|| Mutex::new(None));
    if let Some((fetched_at, entries)) = cache.lock().unwrap_or_else(|e| e.into_inner()).as_ref()
        && fetched_at.elapsed() < CACHE_TTL
    {
        return Ok(entries.clone());
    }

    let client = state.http_client();
    let (news_res, patch_res) = tokio::join!(
        fetch_json::<RawNewsFeed>(&client, NEWS_URL),
        fetch_json::<RawPatchNotesFeed>(&client, PATCH_NOTES_URL),
    );
    let parsed = normalize_entries(news_res.ok(), patch_res.ok());

    if !parsed.is_empty() {
        *cache.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), parsed.clone()));
        let dir = state.data_dir.clone();
        let copy = parsed.clone();
        tauri::async_runtime::spawn_blocking(move || save_disk_cache(&dir, &copy));
        return Ok(parsed);
    }

    if let Some(disk) = load_disk_cache(&state.data_dir) {
        *cache.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), disk.clone()));
        return Ok(disk);
    }

    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_mojang_urls_and_normalizes_feed() {
        assert_eq!(
            sanitize_https(Some("/v2/image/hero.jpg".to_owned()), true).as_deref(),
            Some("https://launchercontent.mojang.com/v2/image/hero.jpg")
        );
        assert_eq!(
            sanitize_https(Some("http://insecure.example/x.png".to_owned()), true),
            None
        );
        assert_eq!(
            sanitize_https(Some("javascript:alert(1)".to_owned()), false),
            None
        );
    }
}
