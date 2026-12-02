//! Lumi L4 安全扩展与声明式主题包契约（严格仅依赖 `lumi-foundation`）。
//!
//! - **Tier 1（`.lumitheme` 零脚本声明式主题包）**：纯 JSON Schema 声明 OKLCH 主色与安全图片路径，
//!   **严禁 CSS / JS / HTML / SVG**，图片路径强制经 `safe_join` 校验；
//! - **Tier 2（Default-Deny 能力沙箱权限模型）**：为后续 `wasmi` 插件沙箱预置最小权限与硬熔断配额契约，
//!   永久禁止暴露 Token / 密钥环 / 原始磁盘 / 子进程能力。

use std::path::Path;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use lumi_foundation::fs::{UnsafePath, safe_file_name, safe_join};

pub const MAX_THEME_MANIFEST_BYTES: usize = 64 * 1024;
pub const MAX_WASM_FUEL_BUDGET: u64 = 10_000_000;
pub const MAX_WASM_MEMORY_MIB: u32 = 32;
pub const MAX_WASM_TIMEOUT_MS: u64 = 2_000;

const ALLOWED_IMAGE_EXTS: &[&str] = &["png", "webp", "jpg", "jpeg"];
const FORBIDDEN_SCRIPT_EXTS: &[&str] = &[
    "js", "mjs", "cjs", "ts", "css", "html", "htm", "svg", "wasm", "exe", "dll", "bat", "ps1", "sh",
];

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ThemeValidationError {
    #[error("主题清单超过 64 KiB 上限")]
    ManifestTooLarge,
    #[error("主题清单 JSON 格式无效：{0}")]
    InvalidJson(String),
    #[error("主题 ID 不合法：{0}")]
    InvalidId(String),
    #[error("主题名称不能为空或超过 64 字")]
    InvalidName,
    #[error("OKLCH 色彩参数超出安全范围（hue 0..360，chroma 0.02..0.22）")]
    AccentOutOfRange,
    #[error("禁止在零脚本主题包中引用脚本/样式/SVG 文件：{0}")]
    ForbiddenAssetType(String),
    #[error("主题资源路径非法：{0}")]
    UnsafeAssetPath(#[from] UnsafePath),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThemeAccentSpec {
    pub hue: f32,
    pub chroma: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThemeManifest {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub author: String,
    pub version: String,
    pub accent: ThemeAccentSpec,
    #[serde(default)]
    pub background_image: Option<String>,
}

/// 严格校验一份 `.lumitheme` 清单字节：拒绝脚本/CSS/SVG/路径穿越与越界色彩参数。
pub fn validate_theme_manifest(raw: &[u8]) -> Result<ThemeManifest, ThemeValidationError> {
    if raw.len() > MAX_THEME_MANIFEST_BYTES {
        return Err(ThemeValidationError::ManifestTooLarge);
    }
    let manifest: ThemeManifest = serde_json::from_slice(raw)
        .map_err(|e| ThemeValidationError::InvalidJson(e.to_string()))?;

    let id_ok = !manifest.id.is_empty()
        && manifest.id.len() <= 48
        && safe_file_name(&manifest.id).is_ok()
        && manifest
            .id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_');
    if !id_ok {
        return Err(ThemeValidationError::InvalidId(manifest.id));
    }

    let name_trimmed = manifest.name.trim();
    if name_trimmed.is_empty() || name_trimmed.chars().count() > 64 {
        return Err(ThemeValidationError::InvalidName);
    }

    if !manifest.accent.hue.is_finite()
        || !manifest.accent.chroma.is_finite()
        || !(0.0..=360.0).contains(&manifest.accent.hue)
        || !(0.02..=0.22).contains(&manifest.accent.chroma)
    {
        return Err(ThemeValidationError::AccentOutOfRange);
    }

    if let Some(bg) = &manifest.background_image {
        validate_theme_image_entry(bg)?;
    }

    Ok(manifest)
}

/// 校验主题包内单个图片条目路径：仅允许位图扩展名，禁止路径穿越与 CSS/JS/SVG 注入。
pub fn validate_theme_image_entry(rel_path: &str) -> Result<(), ThemeValidationError> {
    let resolved = safe_join(Path::new("theme-root"), rel_path)?;
    let ext = resolved
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if FORBIDDEN_SCRIPT_EXTS.contains(&ext.as_str()) || !ALLOWED_IMAGE_EXTS.contains(&ext.as_str())
    {
        return Err(ThemeValidationError::ForbiddenAssetType(
            rel_path.to_owned(),
        ));
    }
    Ok(())
}

/// Tier 2 WASM 能力沙箱的最小权限清单（Default-Deny；永久不包含 Token / 磁盘 / 子进程能力）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum PluginCapability {
    ReadInstanceSummary,
    ProvideCrashRule,
    DeclareHomeWidget,
    HttpsReadPublicHost,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_zero_script_theme_manifest() {
        let json = r#"{
            "schemaVersion": 1,
            "id": "sakura-dusk",
            "name": "樱花微暮",
            "author": "Lumi",
            "version": "1.0.0",
            "accent": { "hue": 342.0, "chroma": 0.14 },
            "backgroundImage": "assets/bg.webp"
        }"#
        .as_bytes();
        let parsed = validate_theme_manifest(json);
        assert!(parsed.is_ok());
    }

    #[test]
    fn rejects_svg_css_js_and_path_traversal_in_theme_pack() {
        assert!(matches!(
            validate_theme_image_entry("assets/evil.svg"),
            Err(ThemeValidationError::ForbiddenAssetType(_))
        ));
        assert!(matches!(
            validate_theme_image_entry("inject.css"),
            Err(ThemeValidationError::ForbiddenAssetType(_))
        ));
        assert!(matches!(
            validate_theme_image_entry("../escape.png"),
            Err(ThemeValidationError::UnsafeAssetPath(_))
        ));
    }
}
