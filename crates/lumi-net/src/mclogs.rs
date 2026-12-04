//! 日志手动上传至 mclo.gs。
//!
//! 严禁自动上传！必须由用户点击确认后调用；上传前强制经过
//! [`lumi_foundation::redact::sanitize_shared_log`] 执行统一全量脱敏，
//! 抹除凭据、JWT、三端用户主目录、非回环 IP 与联机服务器地址，保护玩家隐私。

use reqwest::Client;
use serde::{Deserialize, Serialize};

const MCLOGS_ENDPOINT: &str = "https://api.mclo.gs/1/log";
/// 上传最大字符数（mclo.gs 单条建议控制在 2 MiB 内，超出只保留尾部最新日志）
const MAX_UPLOAD_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct MclogsUpload {
    pub url: String,
    pub raw: String,
}

#[derive(Debug, thiserror::Error)]
pub enum MclogsError {
    #[error("日志内容为空，无法上传")]
    Empty,
    #[error("网络请求失败：{0}")]
    Http(#[from] reqwest::Error),
    #[error("mclo.gs 服务返回异常：{0}")]
    Service(String),
}

#[derive(Deserialize)]
struct MclogsResponse {
    success: bool,
    url: Option<String>,
    raw: Option<String>,
    error: Option<String>,
}

/// 脱敏并裁剪待上传日志：去令牌、去 JWT、隐藏三端主目录与非回环 IP，超出 2 MiB 保留尾部最新片段。
pub fn sanitize_for_upload(raw: &str) -> String {
    let masked = lumi_foundation::redact::sanitize_shared_log(raw, None, None, None);
    let text = masked.trim();
    if text.len() <= MAX_UPLOAD_BYTES {
        return text.to_owned();
    }
    // 截断时对齐 UTF-8 字符边界，保留尾部最新日志
    let mut start = text.len().saturating_sub(MAX_UPLOAD_BYTES);
    while start < text.len() && !text.is_char_boundary(start) {
        start += 1;
    }
    format!(
        "...(trimmed earlier lines to fit 2 MiB upload limit)...\n{}",
        &text[start..]
    )
}

/// 将脱敏后的日志手动上传至 mclo.gs，返回可分享的网页链接与纯文本链接。
pub async fn upload_log(client: &Client, raw_log: &str) -> Result<MclogsUpload, MclogsError> {
    let sanitized = sanitize_for_upload(raw_log);
    if sanitized.is_empty() {
        return Err(MclogsError::Empty);
    }
    let encoded = format!("content={}", super::url_encode(&sanitized));
    let response = client
        .post(MCLOGS_ENDPOINT)
        .header(
            reqwest::header::CONTENT_TYPE,
            "application/x-www-form-urlencoded",
        )
        .body(encoded)
        .send()
        .await?;
    let status = response.status();
    let bytes = response.bytes().await?;
    let parsed: MclogsResponse = serde_json::from_slice(&bytes)
        .map_err(|e| MclogsError::Service(format!("解析返回数据失败：{e}")))?;
    if !status.is_success() || !parsed.success {
        return Err(MclogsError::Service(
            parsed.error.unwrap_or_else(|| format!("HTTP {status}")),
        ));
    }
    let url = parsed
        .url
        .ok_or_else(|| MclogsError::Service("未返回日志链接".into()))?;
    let raw = parsed.raw.unwrap_or_else(|| url.clone());
    Ok(MclogsUpload { url, raw })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_tokens_paths_ips_and_preserves_java_versions() {
        let input = concat!(
            "Java 26.0.2.1 running from C",
            r":\Users\Alice\AppData\Roaming\.minecraft ",
            "and /Users/Bob/Library/lumi and /home/Player/mc and C:/Users/Steve/mods ",
            "Connecting to play.example.net, 25565 peer=203.0.113.10 ",
            "with --accessToken secret123 and Authorization: Bearer tok999",
        );
        let out = sanitize_for_upload(input);
        assert!(out.contains("Java 26.0.2.1"), "{out}");
        assert!(out.contains(r"<USER_HOME>\AppData"), "{out}");
        assert!(out.contains("<USER_HOME>/Library/lumi"), "{out}");
        assert!(out.contains("<USER_HOME>/mc"), "{out}");
        assert!(out.contains("<USER_HOME>/mods"), "{out}");
        for leaked in [
            "Alice",
            "Bob",
            "Player",
            "Steve",
            "secret123",
            "tok999",
            "play.example.net",
            "203.0.113.10",
        ] {
            assert!(!out.contains(leaked), "泄漏了 {leaked}：{out}");
        }
    }
}
