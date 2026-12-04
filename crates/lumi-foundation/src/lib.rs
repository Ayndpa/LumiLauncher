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
pub mod jsonc;
pub mod launch_meta;
pub mod launcher;
pub mod paths;
pub mod redact;
pub mod zip_name;

/// 当前毫秒级 Unix 时间戳。
pub fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(0)
}

/// 解析正式版 Minecraft 版本号为可比较三元组 `(major, minor, patch)`，
/// 支持经典 `1.x[.y]`（如 `1.8.9`、`1.21.11`）与年份版 `26.x[.y]`；拒绝含 `-` 或 `w` 的快照/预发布号。
pub fn parse_release_version(version: &str) -> Option<(u32, u32, u32)> {
    let trimmed = version.trim();
    if trimmed.is_empty() || trimmed.contains(['-', 'w', '+']) {
        return None;
    }
    let mut parts = trimmed.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next()?.parse::<u32>().ok()?;
    let patch = match parts.next() {
        Some(seg) => seg.parse::<u32>().ok()?,
        None => 0,
    };
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}
