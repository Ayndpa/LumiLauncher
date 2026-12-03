//! 第三方启动器来源标识（纯枚举 DTO，供外部关联与实例模型共用，消除 `external ↔ instance` 循环依赖）。

use serde::{Deserialize, Serialize};

/// 是哪家启动器的东西
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum Launcher {
    /// Minecraft 官方启动器
    Official,
    Pcl,
    Hmcl,
    Prism,
    /// MultiMC（和 Prism 同一种实例格式）
    MultiMc,
    CurseForge,
    AtLauncher,
    ModrinthApp,
    /// 认不出是谁的 `.minecraft`
    Other,
}

impl Launcher {
    /// 显示用的名字（专有名词，界面直接用）
    pub fn label(self) -> &'static str {
        match self {
            Launcher::Official => "官方启动器",
            Launcher::Pcl => "PCL",
            Launcher::Hmcl => "HMCL",
            Launcher::Prism => "Prism",
            Launcher::MultiMc => "MultiMC",
            Launcher::CurseForge => "CurseForge",
            Launcher::AtLauncher => "ATLauncher",
            Launcher::ModrinthApp => "Modrinth App",
            Launcher::Other => "其他启动器",
        }
    }
}
