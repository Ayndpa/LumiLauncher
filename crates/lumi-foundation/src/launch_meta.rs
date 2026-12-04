//! 跨领域共享的轻量启动记录摘要与 MultiMC 条目嗅探原语（L0 零业务耦合）。

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::fs::read_json;
use crate::paths::META_DIR;

const LAUNCHES_DIR: &str = "launches";
const MMC_PACK_FILE: &str = "mmc-pack.json";

/// 启动结局分类（供 `lumi-launch` 与 `lumi-content::timeline` 共用）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum LaunchOutcome {
    /// 还在运行
    Running,
    /// 正常退出
    Exited,
    /// 崩溃了
    Crashed,
    /// 玩家点了「结束游戏」
    Stopped,
    /// 没启动起来（准备文件、下载 Java、启动 Java 时出错）
    Failed,
    /// 记着「还在运行」，但启动器中途被关掉了，不知道结局
    Interrupted,
}

/// 时间线所需的轻量启动记录视图（直接兼容 `Lumi/launches/<id>.json` 结构）。
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSummary {
    pub id: String,
    pub started_at: f64,
    #[serde(default)]
    pub ended_at: Option<f64>,
    pub outcome: LaunchOutcome,
    #[serde(default)]
    pub reached_main_menu: bool,
    #[serde(default)]
    pub reached_world: bool,
    #[serde(default)]
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub game_version: String,
    #[serde(default)]
    pub loader: Option<String>,
    #[serde(default)]
    pub mods: Vec<serde_json::Value>,
    #[serde(default)]
    pub has_crash_report: bool,
    #[serde(default)]
    pub error: Option<String>,
}

/// 读取实例 `Lumi/launches/*.json` 的轻量摘要列表（按启动时间从新到旧）。
pub fn list_launch_summaries(instance_dir: &Path, running: Option<&str>) -> Vec<LaunchSummary> {
    let dir = instance_dir.join(META_DIR).join(LAUNCHES_DIR);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut records: Vec<LaunchSummary> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_owned();
            let id = name.strip_suffix(".json")?;
            if id.is_empty() {
                return None;
            }
            let path = dir.join(name);
            read_json::<LaunchSummary>(&path).ok().flatten()
        })
        .collect();
    for record in &mut records {
        if record.outcome == LaunchOutcome::Running && running != Some(record.id.as_str()) {
            record.outcome = LaunchOutcome::Interrupted;
        }
    }
    records.sort_by(|a, b| b.started_at.total_cmp(&a.started_at));
    records
}

/// 基于已归一化的压缩包条目名切片，快速判定是否为 MultiMC / Prism 实例包。
pub fn looks_like_multimc_entries(names: &[String]) -> bool {
    if names.iter().any(|n| n == MMC_PACK_FILE) {
        return true;
    }
    let mut single_top: Option<&str> = None;
    let mut has_nested_pack = false;
    for name in names {
        let Some((top, rest)) = name.split_once('/') else {
            return false;
        };
        if top.is_empty() {
            return false;
        }
        match single_top {
            None => single_top = Some(top),
            Some(prev) if prev != top => return false,
            Some(_) => {}
        }
        if rest == MMC_PACK_FILE {
            has_nested_pack = true;
        }
    }
    has_nested_pack
}
