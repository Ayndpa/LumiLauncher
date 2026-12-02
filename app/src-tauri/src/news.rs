//! Mojang 官方新闻与 Java 版更新公告（100% 直连官方 launchercontent.mojang.com）：
//! 仅在用户处于首页情报舱时按 6h 缓存懒加载，离线或受限网络静默回退本地缓存或空列表。
//! 只留 Java 版（Bedrock、Dungeons、Legends 这些不出现在首页）；每条归成一类
//! （`update` 更新 / `snapshot` 快照 / `patch` 发行说明 / `article` 文章 / `event` 活动），界面按类显示中文标签。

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
/// 联网失败、拿磁盘上的旧缓存顶上时，过这么久再试一次（不能当成新拿到的，一等 6 小时）
const RETRY_AFTER_FALLBACK: Duration = Duration::from_secs(10 * 60);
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

/// 内存缓存：到期时间 + 条目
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
    tag: Option<String>,
    news_type: Option<Vec<String>>,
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

/// 这条新闻是不是 Java 版的（`newsType` 里有 Java，或分类写着 Java Edition）
fn is_java_news(item: &RawNewsItem) -> bool {
    let mentions_java = |s: &str| s.to_ascii_lowercase().contains("java");
    item.news_type
        .as_deref()
        .is_some_and(|types| types.iter().any(|t| mentions_java(t)))
        || item.category.as_deref().is_some_and(mentions_java)
}

/// 新闻归类：看标签和标题里的关键词
fn news_kind(tag: Option<&str>, title: &str) -> &'static str {
    let tag = tag.unwrap_or_default().to_ascii_lowercase();
    let title = title.to_ascii_lowercase();
    if tag.contains("snapshot")
        || title.contains("snapshot")
        || title.contains("pre-release")
        || title.contains("release candidate")
    {
        "snapshot"
    } else if tag.contains("update") || tag.contains("release") {
        "update"
    } else if tag.contains("event") || tag.contains("live") || title.contains("minecraft live") {
        "event"
    } else {
        "article"
    }
}

fn normalize_entries(
    news: Option<RawNewsFeed>,
    patches: Option<RawPatchNotesFeed>,
) -> Vec<NewsEntry> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();

    if let Some(feed) = news {
        for item in feed.entries.into_iter().filter(is_java_news).take(16) {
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
            let category = news_kind(item.tag.as_deref(), &title).to_owned();
            out.push(NewsEntry {
                id,
                title,
                summary: item.text.unwrap_or_default().trim().to_owned(),
                date: short_date(item.date.as_deref()),
                category,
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
    if let Some((expires_at, entries)) = cache.lock().unwrap_or_else(|e| e.into_inner()).as_ref()
        && Instant::now() < *expires_at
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
        *cache.lock().unwrap_or_else(|e| e.into_inner()) =
            Some((Instant::now() + CACHE_TTL, parsed.clone()));
        let dir = state.data_dir.clone();
        let copy = parsed.clone();
        tauri::async_runtime::spawn_blocking(move || save_disk_cache(&dir, &copy));
        return Ok(parsed);
    }

    if let Some(disk) = load_disk_cache(&state.data_dir) {
        // 旧缓存只是顶一下：10 分钟后再联网试
        *cache.lock().unwrap_or_else(|e| e.into_inner()) =
            Some((Instant::now() + RETRY_AFTER_FALLBACK, disk.clone()));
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

    fn sample_news() -> RawNewsFeed {
        serde_json::from_str(
            r#"{"version":1,"entries":[
              {"id":"a","title":"Minecraft 1.21.11 Spring Drop","tag":"Update","category":"Minecraft: Java Edition","newsType":["News page","Java"],"date":"2025-11-24T10:00:00Z","text":"New mobs.","readMoreLink":"https://www.minecraft.net/article/a","playPageImage":{"url":"/v2/img/a.jpg"}},
              {"id":"b","title":"Dungeons anniversary","tag":"News","category":"Minecraft Dungeons","newsType":["News page","Dungeons"],"date":"2025-11-23T10:00:00Z","text":"Not Java."},
              {"id":"c","title":"Builder Showcase","tag":"News","category":"Minecraft: Java Edition","newsType":["News page"],"date":"2025-11-16T10:00:00Z","text":"Cozy builds."},
              {"id":"c","title":"Builder Showcase (duplicate)","category":"Minecraft: Java Edition","date":"2025-11-16T10:00:00Z"},
              {"id":"d","title":"Minecraft Live returns","tag":"Event","newsType":["Java","Bedrock"],"date":"2025-11-10T10:00:00Z"},
              {"id":"e","title":"Bedrock beta","category":"Minecraft: Bedrock Edition","newsType":["Bedrock"],"date":"2025-11-25T10:00:00Z"}
            ]}"#,
        )
        .expect("样例新闻能解析")
    }

    fn sample_patches() -> RawPatchNotesFeed {
        serde_json::from_str(
            r#"{"version":1,"entries":[
              {"id":"p1","title":"Minecraft Java Edition 1.21.11","version":"1.21.11","type":"release","date":"2025-11-20T09:00:00Z","shortText":"Graphics fixes."},
              {"id":"p2","title":"Minecraft Snapshot 25w46a","version":"25w46a","type":"snapshot","date":"2025-11-12T09:00:00Z"},
              {"id":"a","title":"Same id as a news item","type":"release","date":"2025-11-01T09:00:00Z"}
            ]}"#,
        )
        .expect("样例补丁说明能解析")
    }

    #[test]
    fn keeps_only_java_news_dedups_and_sorts_newest_first() {
        let out = normalize_entries(Some(sample_news()), Some(sample_patches()));
        let ids: Vec<&str> = out.iter().map(|e| e.id.as_str()).collect();
        // Dungeons、Bedrock 被滤掉；重复的 c、和新闻同 id 的补丁只留一条；按日期从新到旧
        assert_eq!(ids, ["a", "p1", "c", "p2", "d"]);
        assert_eq!(out[0].date, "2025-11-24");
        assert_eq!(
            out[0].image_url.as_deref(),
            Some("https://launchercontent.mojang.com/v2/img/a.jpg")
        );
        // 补丁说明没写摘要时用版本号
        assert_eq!(out[3].summary, "25w46a");
    }

    #[test]
    fn every_entry_gets_one_of_the_five_kinds() {
        let out = normalize_entries(Some(sample_news()), Some(sample_patches()));
        let kind = |id: &str| {
            out.iter()
                .find(|e| e.id == id)
                .map(|e| e.category.as_str())
                .unwrap_or_default()
        };
        assert_eq!(kind("a"), "update");
        assert_eq!(kind("c"), "article");
        assert_eq!(kind("d"), "event");
        assert_eq!(kind("p1"), "patch");
        assert_eq!(kind("p2"), "snapshot");
        assert_eq!(news_kind(None, "Minecraft 1.22 Pre-Release 1"), "snapshot");
    }

    #[test]
    fn empty_or_missing_feeds_give_an_empty_list() {
        assert!(normalize_entries(None, None).is_empty());
        let only_bedrock: RawNewsFeed = serde_json::from_str(
            r#"{"entries":[{"id":"x","title":"Bedrock only","newsType":["Bedrock"]}]}"#,
        )
        .expect("能解析");
        assert!(normalize_entries(Some(only_bedrock), None).is_empty());
    }
}
