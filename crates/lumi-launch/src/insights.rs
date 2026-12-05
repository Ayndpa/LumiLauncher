//! 从游戏输出里提取「游戏照常进了主菜单，但其实出了问题」的结构化结论。
//!
//! 崩溃诊断（[`super::diagnostics::classify`]）只在启动失败或崩溃时给结论；而很多问题根本不会让
//! 游戏崩溃：模组的 mixin 被整批丢弃、运行时 agent 没挂上、资源包元数据损坏、网络超时……
//! 这些特征串很稳定，在写启动记录时顺手统计「命中次数 + 首次出现时间 + 相关文件」，
//! 写进启动记录与诊断包，界面与看诊断包的人都不用再翻几千行日志。
//!
//! 同时解析几条有用的事实（LiteLoader 版本与 LiteMod 数量、Mixin 子系统版本、OptiFine 版本、
//! `Game took N seconds`、Lightload 的 `Startup summary`），供 `loader` 展示与性能排查。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// 每种结论最多记几个不同的样例
const MAX_SAMPLES: usize = 3;
/// 单个样例最长多少字符
const MAX_SAMPLE_CHARS: usize = 240;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum LogFindingKind {
    /// `Unsupported mixin class version`：Mixin 运行时版本过旧（LiteLoader 0.5.3 抢占、模组自带旧 Mixin），对应 mixin 全部失效
    MixinClassVersion,
    /// `Unsupported class file major version`：ASM / 依赖过旧，读不了新版本 Java 编译的类
    ClassFileVersion,
    /// 资源包 `pack.mcmeta` 损坏（`MalformedJsonException`）
    ResourcePackMalformed,
    /// 网络连接超时或被拒绝
    NetworkTimeout,
    /// 运行时 Java agent 没有挂上（例如 Lightload 找不到自己的 jar），相关优化静默失效
    AgentAttachFailed,
    /// LiteLoader 已加载，但一个 LiteMod 都没发现
    LiteLoaderNoMods,
}

/// 一类问题在这次启动里的统计。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LogFinding {
    pub kind: LogFindingKind,
    /// 命中次数
    pub count: u32,
    /// 首次出现时距游戏启动多少秒
    pub first_at_secs: u32,
    /// 最多几条去重后的样例（已脱敏前的原文片段，写盘/导出时还会再脱敏）
    pub samples: Vec<String>,
}

/// 从日志里解析出的事实（都是可选的，日志里没有就是空）。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LogFacts {
    /// `Bootstrapping LiteLoader 1.8.9` / `LiteLoader 1.8.9 starting up`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub liteloader_version: Option<String>,
    /// `Discovered N total mod(s)`（LiteMod 数量）
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub liteloader_mod_count: Option<u32>,
    /// `SpongePowered MIXIN Subsystem Version=0.7.11`（实际生效的 Mixin 运行时）
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mixin_version: Option<String>,
    /// `Forge Mod Loader has detected optifine OptiFine_1.8.9_HD_U_M5` / `OptiFine_1.20.1_HD_U_I6`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub optifine_version: Option<String>,
    /// ModernFix 等打印的 `Game took 270.238 seconds to start`
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game_took_secs: Option<f64>,
    /// `Startup summary: observed=268002 ms, minecraft=75570, firstReload=119526`（毫秒）
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub startup_summary: BTreeMap<String, u32>,
}

/// 一次启动的日志结论（启动记录里的 `insights`）。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LogInsights {
    #[serde(default)]
    pub findings: Vec<LogFinding>,
    #[serde(default)]
    pub facts: LogFacts,
}

impl LogInsights {
    pub fn is_empty(&self) -> bool {
        self.findings.is_empty() && self.facts == LogFacts::default()
    }

    /// 看一条日志（可能是带异常堆栈的多行消息）。
    pub fn observe(&mut self, elapsed_secs: u64, message: &str) {
        if super::log::is_jvm_class_load(message) {
            return;
        }
        let at = u32::try_from(elapsed_secs).unwrap_or(u32::MAX);
        if let Some(kind) = classify_line(message) {
            self.hit(kind, at, message);
        }
        self.observe_facts(message);
    }

    /// 日志结束后补上需要「整段看完」才能下的结论。
    pub fn finish(&mut self) {
        if self.facts.liteloader_version.is_some()
            && self.facts.liteloader_mod_count == Some(0)
            && !self
                .findings
                .iter()
                .any(|f| f.kind == LogFindingKind::LiteLoaderNoMods)
        {
            let version = self.facts.liteloader_version.clone().unwrap_or_default();
            self.findings.push(LogFinding {
                kind: LogFindingKind::LiteLoaderNoMods,
                count: 1,
                first_at_secs: 0,
                samples: vec![format!("LiteLoader {version}: Discovered 0 total mod(s)")],
            });
        }
    }

    /// 由日志确认真的跑起来了的辅助加载器（`LiteLoader 1.8.9`、`OptiFine 1.8.9_HD_U_M5`）。
    pub fn detected_loaders(&self) -> Vec<String> {
        let mut out = Vec::new();
        if let Some(v) = &self.facts.liteloader_version {
            out.push(format!("LiteLoader {v}"));
        }
        if let Some(v) = &self.facts.optifine_version {
            out.push(format!("OptiFine {v}"));
        }
        out
    }

    fn hit(&mut self, kind: LogFindingKind, at: u32, message: &str) {
        let sample = sample_of(kind, message);
        if let Some(found) = self.findings.iter_mut().find(|f| f.kind == kind) {
            found.count = found.count.saturating_add(1);
            if found.samples.len() < MAX_SAMPLES && !found.samples.contains(&sample) {
                found.samples.push(sample);
            }
            return;
        }
        self.findings.push(LogFinding {
            kind,
            count: 1,
            first_at_secs: at,
            samples: vec![sample],
        });
    }

    fn observe_facts(&mut self, message: &str) {
        let facts = &mut self.facts;
        if facts.liteloader_version.is_none() {
            if let Some(rest) = message
                .split_once("Bootstrapping LiteLoader ")
                .map(|(_, r)| r)
            {
                facts.liteloader_version = first_token(rest);
            } else if let Some((before, _)) = message.split_once(" starting up")
                && let Some(rest) = before.rsplit_once("LiteLoader ").map(|(_, r)| r)
            {
                facts.liteloader_version = first_token(rest);
            }
        }
        if let Some(rest) = message.split_once("Discovered ").map(|(_, r)| r)
            && let Some((num, tail)) = rest.split_once(' ')
            && tail.starts_with("total mod")
            && let Ok(n) = num.trim().parse::<u32>()
        {
            facts.liteloader_mod_count = Some(n);
        }
        if facts.mixin_version.is_none()
            && message.contains("MIXIN Subsystem")
            && let Some(rest) = message.split_once("Version=").map(|(_, r)| r)
        {
            facts.mixin_version = first_token(rest);
        }
        if facts.optifine_version.is_none() {
            let lower = message.to_ascii_lowercase();
            if let Some(pos) = lower.find("detected optifine ") {
                let rest = &message[pos + "detected optifine ".len()..];
                facts.optifine_version = first_token(rest).map(|v| {
                    v.trim_end_matches(',')
                        .strip_prefix("OptiFine_")
                        .map(str::to_owned)
                        .unwrap_or_else(|| v.trim_end_matches(',').to_owned())
                });
            }
        }
        if let Some(rest) = message.split_once("Game took ").map(|(_, r)| r)
            && let Some((num, tail)) = rest.split_once(' ')
            && tail.starts_with("second")
            && let Ok(secs) = num.parse::<f64>()
        {
            facts.game_took_secs = Some(secs);
        }
        if let Some(rest) = message.split_once("Startup summary:").map(|(_, r)| r) {
            for part in rest.split(',') {
                let Some((key, value)) = part.split_once('=') else {
                    continue;
                };
                let key = key.trim();
                let digits: String = value
                    .trim()
                    .chars()
                    .take_while(char::is_ascii_digit)
                    .collect();
                if !key.is_empty()
                    && key.len() <= 32
                    && let Ok(ms) = digits.parse::<u32>()
                {
                    facts.startup_summary.insert(key.to_owned(), ms);
                }
            }
        }
    }
}

/// 版本 JSON 里的辅助组件，能从库坐标读到版本号的带上版本
/// （`com.mumfrey:liteloader:1.8.9-SNAPSHOT` → `LiteLoader 1.8.9-SNAPSHOT`）。
pub fn auxiliary_loaders_with_versions(version: &lumi_meta::version::VersionJson) -> Vec<String> {
    version
        .detect_auxiliary_loaders()
        .into_iter()
        .map(|name| {
            let prefix = match name.as_str() {
                "LiteLoader" => "com.mumfrey:liteloader:",
                "OptiFine" => "optifine:optifine:",
                _ => return name,
            };
            version
                .libraries
                .iter()
                .find_map(|lib| {
                    let lower = lib.name.to_ascii_lowercase();
                    let rest = lower.strip_prefix(prefix)?;
                    let v = rest.split(':').next()?;
                    // 取原始大小写的版本号
                    let start = prefix.len();
                    Some(lib.name[start..start + v.len()].to_owned())
                })
                .filter(|v| !v.is_empty())
                .map_or(name.clone(), |v| format!("{name} {v}"))
        })
        .collect()
}

fn classify_line(message: &str) -> Option<LogFindingKind> {
    if message.contains("Unsupported mixin class version") {
        return Some(LogFindingKind::MixinClassVersion);
    }
    if message.contains("Unsupported class file major version") {
        return Some(LogFindingKind::ClassFileVersion);
    }
    if message.contains("MalformedJsonException")
        && (message.contains("pack metadata")
            || message.contains("pack.mcmeta")
            || message.contains("resource pack"))
    {
        return Some(LogFindingKind::ResourcePackMalformed);
    }
    let lower = message.to_ascii_lowercase();
    if lower.contains("agentloadexception")
        || lower.contains("agent attach failed")
        || lower.contains("agent jar not found")
        || lower.contains("failed to find premain-class")
        || lower.contains("error opening zip file or jar manifest missing")
    {
        return Some(LogFindingKind::AgentAttachFailed);
    }
    if lower.contains("sockettimeoutexception")
        || lower.contains("connect timed out")
        || lower.contains("java.net.connectexception")
        || lower.contains("unknownhostexception")
    {
        return Some(LogFindingKind::NetworkTimeout);
    }
    None
}

/// 样例：取最有信息量的那一行（Mixin 取含配置名的行，其它取第一行）。
fn sample_of(kind: LogFindingKind, message: &str) -> String {
    let pick = |needle: &str| {
        message
            .lines()
            .find(|l| l.contains(needle))
            .unwrap_or_else(|| message.lines().next().unwrap_or(message))
    };
    let line = match kind {
        LogFindingKind::MixinClassVersion => pick("Unsupported mixin class version"),
        LogFindingKind::ClassFileVersion => pick("Unsupported class file major version"),
        LogFindingKind::ResourcePackMalformed => pick("pack"),
        LogFindingKind::AgentAttachFailed => message
            .lines()
            .find(|l| {
                let lower = l.to_ascii_lowercase();
                lower.contains("jar manifest missing") || lower.contains("agent")
            })
            .unwrap_or_else(|| message.lines().next().unwrap_or(message)),
        LogFindingKind::NetworkTimeout | LogFindingKind::LiteLoaderNoMods => {
            message.lines().next().unwrap_or(message)
        }
    };
    line.trim().chars().take(MAX_SAMPLE_CHARS).collect()
}

fn first_token(text: &str) -> Option<String> {
    let token = text
        .split(|c: char| c.is_whitespace() || c == ',' || c == ';' || c == ')' || c == '(')
        .find(|t| !t.is_empty())?;
    (token.len() <= 64).then(|| token.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(lines: &[&str]) -> LogInsights {
        let mut insights = LogInsights::default();
        for (i, line) in lines.iter().enumerate() {
            insights.observe(i as u64, line);
        }
        insights.finish();
        insights
    }

    #[test]
    fn liteloader_mixin_preemption_and_zero_litemods() {
        let insights = run(&[
            "Bootstrapping LiteLoader 1.8.9",
            "SpongePowered MIXIN Subsystem Version=0.5.3 Source=file:/C:/mc/libraries/com/mumfrey/liteloader/1.8.9-SNAPSHOT/liteloader-1.8.9-SNAPSHOT.jar",
            "Forge Mod Loader has detected optifine OptiFine_1.8.9_HD_U_M5, enabling compatibility features",
            "Discovered 0 total mod(s)",
            "Mixin config entityculling.mixins.json failed\norg.spongepowered.asm.mixin.transformer.throwables.InvalidMixinException: Unsupported mixin class version 52 in RenderManagerMixin",
            "Mixin config entityculling.mixins.json failed\norg.spongepowered.asm.mixin.transformer.throwables.InvalidMixinException: Unsupported mixin class version 52 in WorldRendererMixin",
        ]);
        assert_eq!(insights.facts.liteloader_version.as_deref(), Some("1.8.9"));
        assert_eq!(insights.facts.liteloader_mod_count, Some(0));
        assert_eq!(insights.facts.mixin_version.as_deref(), Some("0.5.3"));
        assert_eq!(
            insights.facts.optifine_version.as_deref(),
            Some("1.8.9_HD_U_M5")
        );
        assert_eq!(
            insights.detected_loaders(),
            ["LiteLoader 1.8.9", "OptiFine 1.8.9_HD_U_M5"]
        );

        let mixin = insights
            .findings
            .iter()
            .find(|f| f.kind == LogFindingKind::MixinClassVersion)
            .unwrap();
        assert_eq!(mixin.count, 2);
        assert_eq!(mixin.first_at_secs, 4);
        assert_eq!(mixin.samples.len(), 2);
        assert!(mixin.samples[0].contains("Unsupported mixin class version 52"));
        assert!(
            insights
                .findings
                .iter()
                .any(|f| f.kind == LogFindingKind::LiteLoaderNoMods)
        );
    }

    #[test]
    fn agent_resource_pack_network_and_timings() {
        let insights = run(&[
            "Error opening zip file or JAR manifest missing: D:\\mc\\mods\\lightload-1.0.1.jar",
            "[Lightload] Runtime agent attach failed: Exception in thread \"main\" com.sun.tools.attach.AgentLoadException: Agent JAR not found or no Agent-Class attribute",
            "Couldn't load pack metadata from file/foo.zip\ncom.google.gson.stream.MalformedJsonException: Unterminated object",
            "java.net.SocketTimeoutException: Connect timed out",
            "[Lightload] Startup summary: observed=268002 ms, minecraft=75570, firstReload=119526",
            "Game took 270.238 seconds to start",
        ]);
        let kinds: Vec<LogFindingKind> = insights.findings.iter().map(|f| f.kind).collect();
        assert_eq!(
            kinds,
            [
                LogFindingKind::AgentAttachFailed,
                LogFindingKind::ResourcePackMalformed,
                LogFindingKind::NetworkTimeout,
            ]
        );
        assert_eq!(insights.findings[0].count, 2);
        assert!(insights.findings[0].samples[0].contains("lightload-1.0.1.jar"));
        assert_eq!(insights.facts.game_took_secs, Some(270.238));
        assert_eq!(
            insights.facts.startup_summary.get("observed"),
            Some(&268_002)
        );
        assert_eq!(
            insights.facts.startup_summary.get("firstReload"),
            Some(&119_526)
        );
    }

    #[test]
    fn auxiliary_loaders_carry_library_versions() {
        let version = lumi_meta::version::VersionJson::parse(
            "1.8.9-LL",
            br#"{"id":"1.8.9-LL","type":"release","mainClass":"net.minecraft.launchwrapper.Launch","libraries":[{"name":"net.minecraft:launchwrapper:1.12"},{"name":"com.mumfrey:liteloader:1.8.9-SNAPSHOT"}]}"#,
        )
        .unwrap();
        assert_eq!(
            auxiliary_loaders_with_versions(&version),
            ["LiteLoader 1.8.9-SNAPSHOT"]
        );
    }

    #[test]
    fn healthy_log_has_no_findings() {
        let insights = run(&[
            "Forge Mod Loader has successfully loaded 10 mods",
            "Sound engine started",
            "Stopping!",
        ]);
        assert!(insights.is_empty());
    }
}
