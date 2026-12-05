//! 启动前极速本地预检：拉起 JVM 前只读本地元数据，拦截高确定性必崩问题。
//!
//! 统一复用 `lumi_content::jar_probe`、`lumi_content::mod_scan` 与 `lumi_meta::range`：
//! 1. Java 版本下界与上界检查（`JavaTooOld` / `JavaIncompatible`，含 LaunchWrapper `[8, 8]` 约束）
//! 2. 加载器错配（含 OptiFine、LiteLoader、KotlinForForge 语言提供器、Sinytra Connector）
//! 3. `mods/` 与 `mods/<game_version>/` 中重复的 `modId`（`DuplicateModId`）
//! 4. 缺失前置与版本区间不匹配（`MissingDependency` / `IncompatibleDependencyVersion`）
//! 5. Mixin 与渲染链已知冲突（`MixinConflict`，如 OptiFine + Sodium/Iris 或 `breaks`）
//! 6. 多份 Mixin 运行时抢占（`MixinConflict`，如 LiteLoader 自带 Mixin 0.5.3 先于模组自带的 0.7.x 初始化）
//! 7. 老版本 OptiFine 与改渲染类的 Mixin 模组同时存在（`MixinConflict`，宁可误报的提示）

mod rules;

use std::path::Path;
use std::time::Instant;

use serde::Serialize;

use lumi_foundation::paths::GameDir;
use lumi_instance::{Instance, LoaderKind};
use lumi_meta::MetaError;
#[cfg(test)]
use lumi_meta::range::JavaVersionSet;
use lumi_meta::version::{self, VersionJson};

use rules::{
    ClasspathMixinRuntime, FabricDepOverrides, evaluate_mods, highest_mod_java,
    load_fabric_dep_overrides, scan_enabled_mods,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum PreflightIssueKind {
    JavaTooOld,
    JavaIncompatible,
    WrongLoader,
    DuplicateModId,
    MissingDependency,
    IncompatibleDependencyVersion,
    MixinConflict,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PreflightIssue {
    pub kind: PreflightIssueKind,
    /// 出问题的模组名称（版本整体 Java 检查时为空）
    pub mod_name: Option<String>,
    /// 缺失的前置 ID、重复的 modId、所需 Java 区间、版本范围或冲突目标
    pub target: String,
    /// 补充说明（涉及的文件名、实际版本或原因）
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PreflightReport {
    pub issues: Vec<PreflightIssue>,
    pub checked_mods: u32,
    pub elapsed_ms: u32,
}

/// 扫描实例 `mods/`（含 `mods/<game_version>/` 与嵌套 JiJ）声明的最高最低 Java 主版本要求。
pub fn mods_required_java(instance_dir: &Path) -> Option<u32> {
    let overrides = load_fabric_dep_overrides(instance_dir);
    let (_, parsed) = scan_enabled_mods(&instance_dir.join("mods"), None);
    highest_mod_java(&parsed, &overrides).map(|(major, _)| major)
}

/// 对一个实例做本地快速启动预检。
pub fn check(
    game: &GameDir,
    instance: &Instance,
    selected_java_major: Option<u32>,
) -> PreflightReport {
    let started = Instant::now();
    let mut issues = Vec::new();

    let instance_dir = instance.game_dir(game).ok();
    let loader_kind = instance.config.loader.as_ref().map(|l| l.kind);
    let fabric_overrides = instance_dir
        .as_deref()
        .map(load_fabric_dep_overrides)
        .unwrap_or_default();
    let (checked_mods, parsed) = instance_dir
        .as_deref()
        .map(|dir| scan_enabled_mods(&dir.join("mods"), Some(&instance.config.game_version)))
        .unwrap_or((0, Vec::new()));

    let version_info = resolve_local_version(
        &instance.files(game),
        &instance.version_id(),
        instance_dir.as_deref(),
    )
    .or_else(|| {
        resolve_local_version(
            &instance.files(game),
            &instance.config.game_version,
            instance_dir.as_deref(),
        )
    });
    let aux_loaders = version_info
        .as_ref()
        .map(VersionJson::detect_auxiliary_loaders)
        .unwrap_or_default();
    let classpath_mixin = version_info
        .as_ref()
        .map(|v| classpath_mixin_runtimes(&instance.files(game), v))
        .unwrap_or_default();

    // 1. Java 上下界区间检查（版本 JSON effective_java_range × 模组声明 java_range）
    if let Some(actual_major) = selected_java_major {
        check_java_compatibility(
            actual_major,
            version_info.as_ref(),
            &parsed,
            &fabric_overrides,
            &mut issues,
        );
    }

    // 2. 加载器、前置依赖、版本区间与 Mixin 冲突检查
    let mod_issues = evaluate_mods(
        &parsed,
        loader_kind,
        Some(&instance.config.game_version),
        &aux_loaders,
        &fabric_overrides,
    );
    issues.extend(mod_issues);

    // 3. 版本 JSON 类路径上的库（如 LiteLoader）自带的 Mixin 运行时会先于模组初始化
    issues.extend(rules::check_classpath_mixin_runtime(
        &parsed,
        &classpath_mixin,
    ));

    let elapsed_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    PreflightReport {
        issues,
        checked_mods,
        elapsed_ms,
    }
}

fn check_java_compatibility(
    actual_major: u32,
    version: Option<&VersionJson>,
    parsed: &[rules::ScannedMod],
    overrides: &FabricDepOverrides,
    issues: &mut Vec<PreflightIssue>,
) {
    let version_range = version.map(VersionJson::effective_java_range);
    let mod_major = highest_mod_java(parsed, overrides);

    if let Some(ref vr) = version_range
        && !vr.contains(actual_major)
    {
        let min_m = vr.min_major().unwrap_or(8);
        if actual_major < min_m {
            issues.push(PreflightIssue {
                kind: PreflightIssueKind::JavaTooOld,
                mod_name: None,
                target: format!("Java {min_m}"),
                detail: format!("Java {actual_major}"),
            });
        } else {
            issues.push(PreflightIssue {
                kind: PreflightIssueKind::JavaIncompatible,
                mod_name: None,
                target: vr.format_human(),
                detail: format!("Java {actual_major}（老版本 LaunchWrapper 仅支持 Java 8）"),
            });
        }
    }

    for m in parsed {
        let Some(ref mr) = m.java_range else {
            continue;
        };
        if overrides.is_ignored(&m.mod_ids, "java") || mr.contains(actual_major) {
            continue;
        }
        let min_m = mr.min_major();
        if let Some(min) = min_m
            && actual_major < min
        {
            // 若上面已经报出相同版本主版本号的错误则避免重复，但保留更高模组要求（如版本需 21，模组需 25）
            let already_covered = version_range
                .as_ref()
                .and_then(|vr| vr.min_major())
                .is_some_and(|vm| vm >= min && actual_major < vm);
            if !already_covered && mod_major.as_ref().is_none_or(|(best, _)| min >= *best) {
                issues.push(PreflightIssue {
                    kind: PreflightIssueKind::JavaTooOld,
                    mod_name: Some(m.display_name.clone()),
                    target: format!("Java {min}"),
                    detail: format!("Java {actual_major}"),
                });
            }
        } else {
            issues.push(PreflightIssue {
                kind: PreflightIssueKind::JavaIncompatible,
                mod_name: Some(m.display_name.clone()),
                target: mr.format_human(),
                detail: format!("Java {actual_major}"),
            });
        }
    }
}

/// 找出版本 JSON 类路径上自带 Mixin 运行时的库（例如 `com.mumfrey:liteloader` 内置 Mixin 0.5.3）。
///
/// 只读本地已下载的库文件；文件不存在时仍为 LiteLoader 记一条「版本未知」的条目，
/// 因为 LiteLoader 一定自带 Mixin。
pub(crate) fn classpath_mixin_runtimes(
    files: &GameDir,
    version: &VersionJson,
) -> Vec<ClasspathMixinRuntime> {
    let mut out = Vec::new();
    for lib in &version.libraries {
        if lib.download_only {
            continue;
        }
        let lower = lib.name.to_ascii_lowercase();
        let is_liteloader = lower.starts_with("com.mumfrey:liteloader:");
        let maybe_mixin = is_liteloader
            || lower.starts_with("org.spongepowered:mixin:")
            || lower.contains(":mixinbooter:");
        if !maybe_mixin {
            continue;
        }
        let path = lib.local_path.clone().or_else(|| {
            let rel = lib
                .downloads
                .as_ref()
                .and_then(|d| d.artifact.as_ref())
                .and_then(|a| a.path.clone())
                .or_else(|| lib.coord().map(|c| c.path()))?;
            files.library(&rel).ok()
        });
        let probe = path
            .as_deref()
            .and_then(|p| lumi_content::jar_probe::probe_jar(p).ok());
        let bundles = probe.as_ref().is_some_and(|p| p.bundles_mixin_runtime);
        if !bundles && !is_liteloader {
            continue;
        }
        let label = if is_liteloader {
            "LiteLoader".to_owned()
        } else {
            lib.coord()
                .map_or_else(|| lib.name.clone(), |c| c.file_name())
        };
        out.push(ClasspathMixinRuntime {
            label,
            library: lib.name.clone(),
            version: probe.and_then(|p| p.mixin_runtime_version),
        });
    }
    out
}

fn resolve_local_version(
    files: &GameDir,
    version_id: &str,
    instance_dir: Option<&Path>,
) -> Option<VersionJson> {
    let mut merged = version::resolve(version_id, |id| {
        let path = files
            .version_json(id)
            .map_err(|_| MetaError::InvalidId(id.to_owned()))?;
        let bytes = std::fs::read(&path).map_err(|_| MetaError::InvalidId(id.to_owned()))?;
        VersionJson::parse(id, &bytes)
    })
    .ok()?;
    if let Some(dir) = instance_dir
        && let Ok(Some(bundle)) = lumi_meta::patches::load_for_instance(dir)
        && let Ok(patched) = lumi_meta::patches::apply(merged.clone(), &bundle, dir)
    {
        merged = patched;
    }
    Some(merged)
}

/// 纯目录级检查（兼容传入 `mods/` 目录，自动识别其父实例目录结构与版本子目录）
pub fn check_mods_dir(
    mods_dir: &Path,
    instance_loader: Option<LoaderKind>,
) -> (u32, Vec<PreflightIssue>) {
    check_mods_dir_with_overrides(mods_dir, instance_loader, &FabricDepOverrides::default())
}

pub(crate) fn check_mods_dir_with_overrides(
    mods_dir: &Path,
    instance_loader: Option<LoaderKind>,
    overrides: &FabricDepOverrides,
) -> (u32, Vec<PreflightIssue>) {
    let (checked, parsed) = scan_enabled_mods(mods_dir, None);
    let issues = evaluate_mods(&parsed, instance_loader, None, &[], overrides);
    (checked, issues)
}

#[cfg(test)]
pub(crate) fn parse_java_version_range(spec: &str) -> Option<u32> {
    JavaVersionSet::parse_spec(spec).and_then(|s| s.min_major())
}

#[cfg(test)]
pub(crate) fn parse_fabric_java_requirement(val: &serde_json::Value) -> Option<u32> {
    JavaVersionSet::parse_fabric_json(val).and_then(|s| s.min_major())
}

#[cfg(test)]
mod tests;
