//! Lumi L0 纯底座（零 HTTP、零 SQLite、零 Tauri）。
//!
//! 为所有上层领域 Crate 提供统一的安全路径、原子写盘、日志脱敏、全局设置、
//! 任务注册、结构化失败诊断类型、十六进制编码以及本地内容水合 Trait。

pub mod config;
pub mod diagnosis;
pub mod fs;
pub mod hex;
pub mod hydrator;
pub mod jobs;
pub mod launch_meta;
pub mod launcher;
pub mod paths;
pub mod redact;

/// 当前毫秒级 Unix 时间戳。
pub fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}
