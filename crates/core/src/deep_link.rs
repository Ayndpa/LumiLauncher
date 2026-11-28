//! `lumi://` 安全深链协议解析与防轰炸节流。
//!
//! 仅允许只读预览白名单路径 `lumi://project/<modrinth|curseforge>/<project_id>`：
//! 长度上限 2048 字节、拒绝路径穿越与控制字符、绝不触发任何静默下载或安装。

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::content::ContentSource;

const MAX_DEEP_LINK_BYTES: usize = 2048;
const THROTTLE_WINDOW: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct DeepLinkTarget {
    pub source: ContentSource,
    pub project_id: String,
    pub kind: Option<String>,
}

/// 严格白名单解析 `lumi://project/<source>/<project_id>[?kind=...]`。
pub fn parse_deep_link(raw: &str) -> Option<DeepLinkTarget> {
    if raw.chars().any(char::is_control) {
        return None;
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_DEEP_LINK_BYTES {
        return None;
    }
    let parsed = reqwest::Url::parse(trimmed).ok()?;
    if !parsed.scheme().eq_ignore_ascii_case("lumi") {
        return None;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.port().is_some() {
        return None;
    }
    if parsed.host_str()? != "project" {
        return None;
    }
    let segments: Vec<&str> = parsed.path_segments()?.filter(|s| !s.is_empty()).collect();
    if segments.len() != 2 {
        return None;
    }
    let source = match segments[0].to_ascii_lowercase().as_str() {
        "modrinth" => ContentSource::Modrinth,
        "curseforge" => ContentSource::CurseForge,
        _ => return None,
    };
    let project_id = segments[1];
    if project_id.is_empty()
        || project_id.len() > 64
        || !project_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
    {
        return None;
    }
    let kind = parsed
        .query_pairs()
        .find(|(k, _)| k == "kind")
        .map(|(_, v)| v.into_owned())
        .filter(|k| {
            matches!(
                k.as_str(),
                "mod" | "modpack" | "resourcePack" | "shader" | "map"
            )
        });
    Some(DeepLinkTarget {
        source,
        project_id: project_id.to_owned(),
        kind,
    })
}

/// 从 CLI 参数数组提取第一条合法的 `lumi://` 深链。
pub fn parse_deep_link_args<I, S>(args: I) -> Option<DeepLinkTarget>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .find_map(|arg| parse_deep_link(arg.as_ref()))
}

/// 1 秒防连续轰炸节流器。
#[derive(Default)]
pub struct DeepLinkThrottle {
    last_accepted: Option<Instant>,
}

impl DeepLinkThrottle {
    pub fn allow(&mut self, now: Instant) -> bool {
        if let Some(prev) = self.last_accepted
            && now.saturating_duration_since(prev) < THROTTLE_WINDOW
        {
            return false;
        }
        self.last_accepted = Some(now);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_project_deep_links_only() {
        assert_eq!(
            parse_deep_link("lumi://project/modrinth/AANobbMI?kind=mod"),
            Some(DeepLinkTarget {
                source: ContentSource::Modrinth,
                project_id: "AANobbMI".to_owned(),
                kind: Some("mod".to_owned()),
            })
        );
        assert_eq!(
            parse_deep_link("lumi://project/curseforge/394468"),
            Some(DeepLinkTarget {
                source: ContentSource::CurseForge,
                project_id: "394468".to_owned(),
                kind: None,
            })
        );
    }

    #[test]
    fn rejects_injection_traversal_and_oversized_deep_links() {
        let too_long = format!("lumi://project/modrinth/{}", "a".repeat(2040));
        for bad in [
            "",
            "https://modrinth.com/mod/sodium",
            "lumi://install/modrinth/sodium",
            "lumi://launch/default",
            "lumi://project/modrinth/../secrets",
            "lumi://project/modrinth/a/b",
            "lumi://user:pass@project/modrinth/sodium",
            "lumi://project/unknown/sodium",
            "lumi://project/modrinth/sodium\n",
            too_long.as_str(),
        ] {
            assert_eq!(parse_deep_link(bad), None, "should reject {bad}");
        }
    }

    #[test]
    fn throttle_blocks_burst_within_one_second() {
        let mut t = DeepLinkThrottle::default();
        let t0 = Instant::now();
        assert!(t.allow(t0));
        assert!(!t.allow(t0 + Duration::from_millis(400)));
        assert!(t.allow(t0 + Duration::from_millis(1001)));
    }
}
