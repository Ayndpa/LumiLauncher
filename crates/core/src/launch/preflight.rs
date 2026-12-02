//! 启动前极速本地预检：拉起 JVM 前只读本地元数据，拦截高确定性必崩问题。
//!
//! 检查四类硬伤：
//! 1. 手动指定的 Java 大版本低于版本要求（`JavaTooOld`）
//! 2. 加载器明显错配（例如纯 Fabric 模组放进 NeoForge / Forge 实例，装了 Sinytra Connector 时跳过）
//! 3. `mods/` 内存在重复的 `modId`（常见于手动拖入新版但未删旧版）
//! 4. 缺失必需前置模组（会识别嵌套 JiJ 子模组与内置运行时 ID，尽量避免误报）

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::time::Instant;

use serde::Serialize;

use crate::instance::{Instance, LoaderKind};
use crate::meta::MetaError;
use crate::meta::version::{self, VersionJson};
use crate::paths::GameDir;

/// 单个元信息文件读取上限（防止恶意巨型条目拖慢预检）
const MAX_META_BYTES: u64 = 2 * 1024 * 1024;
/// 单次预检最多扫多少个 JAR（避免异常目录拖慢启动）
const MAX_MOD_JARS: usize = 600;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum PreflightIssueKind {
    JavaTooOld,
    WrongLoader,
    DuplicateModId,
    MissingDependency,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PreflightIssue {
    pub kind: PreflightIssueKind,
    /// 出问题的模组名称（Java 检查时为空）
    pub mod_name: Option<String>,
    /// 缺失的前置 ID、重复的 modId、所需 Java 版本或模组声明的加载器
    pub target: String,
    /// 补充说明（例如涉及的两个文件名、当前 Java 版本）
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ModEco {
    Fabric,
    Quilt,
    NeoForge,
    Forge,
}

impl ModEco {
    fn label(self) -> &'static str {
        match self {
            Self::Fabric => "Fabric",
            Self::Quilt => "Quilt",
            Self::NeoForge => "NeoForge",
            Self::Forge => "Forge",
        }
    }
}

#[derive(Debug, Clone)]
struct ParsedMod {
    file_name: String,
    mod_ids: Vec<String>,
    display_name: String,
    ecos: Vec<ModEco>,
    provides: Vec<String>,
    required_deps: Vec<String>,
    embedded_ids: Vec<String>,
    min_java: Option<u32>,
}

/// 扫描实例 `mods/` 中已启用模组（含 Fabric 嵌套 JiJ）声明的最高最低 Java 主版本要求（例如 `java >= 25`）。
pub fn mods_required_java(instance_dir: &Path) -> Option<u32> {
    let mods_dir = instance_dir.join("mods");
    let overrides = load_fabric_dep_overrides(instance_dir);
    let (_, parsed) = scan_mods_dir(&mods_dir);
    highest_mod_java(&parsed, &overrides).map(|(major, _)| major)
}

fn highest_mod_java(parsed: &[ParsedMod], overrides: &FabricDepOverrides) -> Option<(u32, String)> {
    let mut best: Option<(u32, String)> = None;
    for m in parsed {
        let Some(major) = m.min_java else {
            continue;
        };
        if overrides.is_ignored(&m.mod_ids, "java") {
            continue;
        }
        if best.as_ref().is_none_or(|(cur, _)| major > *cur) {
            best = Some((major, m.display_name.clone()));
        }
    }
    best
}

/// 对一个实例做本地快速启动预检。
/// `selected_java_major`：仅当用户明确固定了某个 Java（实例指定或该大版本默认）且已测得其主版本号时传入。
pub fn check(
    game: &GameDir,
    instance: &Instance,
    selected_java_major: Option<u32>,
) -> PreflightReport {
    let started = Instant::now();
    let mut issues = Vec::new();

    // 1. 扫描实例 `mods/` 中已启用的 .jar（同时提取模组声明的 Java 主版本要求）
    let instance_dir = instance.game_dir(game).ok();
    let loader_kind = instance.config.loader.as_ref().map(|l| l.kind);
    let mods_dir = instance_dir
        .as_deref()
        .map(|d| d.join("mods"))
        .unwrap_or_default();
    let fabric_overrides = instance_dir
        .as_deref()
        .map(load_fabric_dep_overrides)
        .unwrap_or_default();
    let (checked_mods, parsed) = scan_mods_dir(&mods_dir);

    // 2. Java 主版本预检（结合版本 JSON 与模组声明的最低 Java 要求，取更高者）
    if let Some(actual_major) = selected_java_major {
        let version_major = local_required_java(
            &instance.files(game),
            &instance.version_id(),
            instance_dir.as_deref(),
        );
        let mod_major = highest_mod_java(&parsed, &fabric_overrides);
        let effective = match (version_major, mod_major) {
            (Some(v), Some((m, name))) if m > v => Some((m, Some(name))),
            (Some(v), _) => Some((v, None)),
            (None, Some((m, name))) => Some((m, Some(name))),
            (None, None) => None,
        };
        if let Some((required_major, mod_name)) = effective
            && actual_major < required_major
        {
            issues.push(PreflightIssue {
                kind: PreflightIssueKind::JavaTooOld,
                mod_name,
                target: format!("Java {required_major}"),
                detail: format!("Java {actual_major}"),
            });
        }
    }

    let mod_issues = evaluate_mods(&parsed, loader_kind, &fabric_overrides);
    issues.extend(mod_issues);

    let elapsed_ms = u32::try_from(started.elapsed().as_millis()).unwrap_or(u32::MAX);
    PreflightReport {
        issues,
        checked_mods,
        elapsed_ms,
    }
}

fn local_required_java(
    files: &GameDir,
    version_id: &str,
    instance_dir: Option<&Path>,
) -> Option<u32> {
    let mut merged = version::resolve(version_id, |id| {
        let path = files
            .version_json(id)
            .map_err(|_| MetaError::InvalidId(id.to_owned()))?;
        let bytes = std::fs::read(&path).map_err(|_| MetaError::InvalidId(id.to_owned()))?;
        VersionJson::parse(id, &bytes)
    })
    .ok()?;
    if let Some(dir) = instance_dir
        && let Ok(Some(bundle)) = crate::meta::patches::load_for_instance(dir)
        && let Ok(patched) = crate::meta::patches::apply(merged.clone(), &bundle, dir)
    {
        merged = patched;
    }
    Some(merged.required_java())
}

/// 纯目录级检查（方便单元测试直接构造假 `mods/` 目录验证）
pub fn check_mods_dir(
    mods_dir: &Path,
    instance_loader: Option<LoaderKind>,
) -> (u32, Vec<PreflightIssue>) {
    check_mods_dir_with_overrides(mods_dir, instance_loader, &FabricDepOverrides::default())
}

fn scan_mods_dir(mods_dir: &Path) -> (u32, Vec<ParsedMod>) {
    let Ok(entries) = std::fs::read_dir(mods_dir) else {
        return (0, Vec::new());
    };
    let mut jars: Vec<_> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("jar"))
        })
        .collect();
    jars.sort();
    jars.truncate(MAX_MOD_JARS);

    let mut parsed = Vec::with_capacity(jars.len());
    for jar in &jars {
        if let Some(info) = inspect_jar(jar) {
            parsed.push(info);
        }
    }
    let checked = u32::try_from(jars.len()).unwrap_or(u32::MAX);
    (checked, parsed)
}

fn check_mods_dir_with_overrides(
    mods_dir: &Path,
    instance_loader: Option<LoaderKind>,
    overrides: &FabricDepOverrides,
) -> (u32, Vec<PreflightIssue>) {
    let (checked, parsed) = scan_mods_dir(mods_dir);
    let issues = evaluate_mods(&parsed, instance_loader, overrides);
    (checked, issues)
}

#[derive(Debug, Default)]
struct FabricDepOverrides {
    /// 全局忽略的前置依赖 ID（`overrides["*"]["-depends"]`）
    global_ignored: HashSet<String>,
    /// 按模组 ID 忽略的前置依赖 ID（`overrides[<mod_id>]["-depends"]`）
    per_mod_ignored: HashMap<String, HashSet<String>>,
}

impl FabricDepOverrides {
    fn is_ignored(&self, mod_ids: &[String], dep_lower: &str) -> bool {
        if self.global_ignored.contains(dep_lower) {
            return true;
        }
        mod_ids.iter().any(|id| {
            self.per_mod_ignored
                .get(&id.to_ascii_lowercase())
                .is_some_and(|deps| deps.contains(dep_lower))
        })
    }
}

/// 读取 Fabric 官方依赖覆写文件 `config/fabric_loader_dependencies.json` 中的 `-depends`。
fn load_fabric_dep_overrides(instance_dir: &Path) -> FabricDepOverrides {
    let path = instance_dir
        .join("config")
        .join("fabric_loader_dependencies.json");
    let Ok(file) = File::open(&path) else {
        return FabricDepOverrides::default();
    };
    let mut bytes = Vec::new();
    if file.take(MAX_META_BYTES).read_to_end(&mut bytes).is_err() {
        return FabricDepOverrides::default();
    }
    let Some(json) = parse_lenient_json(&bytes) else {
        return FabricDepOverrides::default();
    };
    let Some(overrides) = json["overrides"].as_object() else {
        return FabricDepOverrides::default();
    };
    let mut out = FabricDepOverrides::default();
    for (mod_id, rule) in overrides {
        let Some(removed) = rule.get("-depends").and_then(|v| v.as_object()) else {
            continue;
        };
        let keys: Vec<String> = removed
            .keys()
            .map(|k| k.trim().to_ascii_lowercase())
            .filter(|k| !k.is_empty())
            .collect();
        if mod_id == "*" {
            out.global_ignored.extend(keys);
        } else {
            out.per_mod_ignored
                .entry(mod_id.trim().to_ascii_lowercase())
                .or_default()
                .extend(keys);
        }
    }
    out
}

fn evaluate_mods(
    mods: &[ParsedMod],
    instance_loader: Option<LoaderKind>,
    overrides: &FabricDepOverrides,
) -> Vec<PreflightIssue> {
    let mut issues = Vec::new();
    let mut seen_ids: HashMap<String, Vec<String>> = HashMap::new();
    let mut all_present: HashSet<String> = HashSet::new();

    for m in mods {
        for id in &m.mod_ids {
            let key = id.to_ascii_lowercase();
            seen_ids
                .entry(key.clone())
                .or_default()
                .push(m.file_name.clone());
            all_present.insert(key);
        }
        for p in &m.provides {
            all_present.insert(p.to_ascii_lowercase());
        }
        for emb in &m.embedded_ids {
            all_present.insert(emb.to_ascii_lowercase());
        }
    }

    // Fabric API 在不同模组里可能写作 `fabric` 或 `fabric-api`
    if all_present.contains("fabric-api") || all_present.contains("fabric") {
        all_present.insert("fabric".to_owned());
        all_present.insert("fabric-api".to_owned());
    }
    if all_present.contains("quilted_fabric_api") {
        all_present.insert("fabric".to_owned());
        all_present.insert("fabric-api".to_owned());
    }

    let has_connector = all_present.contains("connector")
        || all_present.contains("connectormod")
        || all_present.contains("forgified_fabric_api");

    // 1. 重复 modId
    let mut duplicate_keys: Vec<_> = seen_ids
        .iter()
        .filter(|(id, files)| files.len() > 1 && !is_ignorable_dup_id(id))
        .collect();
    duplicate_keys.sort_by(|a, b| a.0.cmp(b.0));
    for (mod_id, files) in duplicate_keys {
        issues.push(PreflightIssue {
            kind: PreflightIssueKind::DuplicateModId,
            mod_name: Some(mod_id.clone()),
            target: mod_id.clone(),
            detail: files.join(" / "),
        });
    }

    // 2. 加载器错配（仅当实例有明确加载器，且未装 Sinytra Connector 兼容层）
    if let Some(loader) = instance_loader
        && !has_connector
    {
        for m in mods {
            if !m.ecos.is_empty() && !ecos_compatible(&m.ecos, loader) {
                let declared = m
                    .ecos
                    .iter()
                    .map(|e| e.label())
                    .collect::<Vec<_>>()
                    .join(" / ");
                issues.push(PreflightIssue {
                    kind: PreflightIssueKind::WrongLoader,
                    mod_name: Some(m.display_name.clone()),
                    target: declared,
                    detail: format!("{} ({})", m.file_name, loader.label()),
                });
            }
        }
    }

    // 3. 缺失必需前置
    let mut reported_missing: HashSet<(String, String)> = HashSet::new();
    for m in mods {
        for dep in &m.required_deps {
            let key = dep.to_ascii_lowercase();
            if is_builtin_dep(&key)
                || all_present.contains(&key)
                || overrides.is_ignored(&m.mod_ids, &key)
            {
                continue;
            }
            if matches_fabric_submodule(&key, &all_present) {
                continue;
            }
            let dedup = (m.display_name.clone(), key.clone());
            if reported_missing.insert(dedup) {
                issues.push(PreflightIssue {
                    kind: PreflightIssueKind::MissingDependency,
                    mod_name: Some(m.display_name.clone()),
                    target: dep.clone(),
                    detail: m.file_name.clone(),
                });
            }
        }
    }

    issues
}

fn ecos_compatible(ecos: &[ModEco], loader: LoaderKind) -> bool {
    match loader {
        LoaderKind::Fabric | LoaderKind::LegacyFabric | LoaderKind::Babric => {
            ecos.contains(&ModEco::Fabric)
        }
        // Quilt 原生兼容大部分 Fabric 模组
        LoaderKind::Quilt => ecos.contains(&ModEco::Quilt) || ecos.contains(&ModEco::Fabric),
        LoaderKind::NeoForge => ecos.contains(&ModEco::NeoForge) || ecos.contains(&ModEco::Forge),
        LoaderKind::Forge => ecos.contains(&ModEco::Forge),
    }
}

fn is_ignorable_dup_id(id: &str) -> bool {
    matches!(
        id,
        "examplemod" | "minecraft" | "java" | "forge" | "neoforge"
    )
}

fn is_builtin_dep(id: &str) -> bool {
    matches!(
        id,
        "minecraft"
            | "java"
            | "forge"
            | "neoforge"
            | "fabricloader"
            | "fabric-loader"
            | "quilt_loader"
            | "fmlcore"
            | "lowcodeloader"
            | "mclanguage"
            | "javafml"
            | "mixinextras"
            | "optifine"
    )
}

/// Fabric API 打包了所有 `fabric-*` 子模块（如 `fabric-resource-loader-v0`）
fn matches_fabric_submodule(dep: &str, present: &HashSet<String>) -> bool {
    (dep.starts_with("fabric-") || dep.starts_with("quilted_fabric_"))
        && (present.contains("fabric-api") || present.contains("fabric"))
}

fn inspect_jar(path: &Path) -> Option<ParsedMod> {
    let file_name = path.file_name()?.to_str()?.to_owned();
    let handle = File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(handle).ok()?;

    let mut read_entry = |name: &str| -> Option<Vec<u8>> {
        let entry = archive.by_name(name).ok()?;
        let mut buf = Vec::new();
        entry.take(MAX_META_BYTES + 1).read_to_end(&mut buf).ok()?;
        if buf.len() as u64 > MAX_META_BYTES {
            return None;
        }
        Some(buf)
    };

    let fabric_raw = read_entry("fabric.mod.json");
    let quilt_raw = read_entry("quilt.mod.json");
    let neo_raw = read_entry("META-INF/neoforge.mods.toml");
    let forge_raw = read_entry("META-INF/mods.toml");
    let jarjar_raw = read_entry("META-INF/jarjar/metadata.json");

    if fabric_raw.is_none() && quilt_raw.is_none() && neo_raw.is_none() && forge_raw.is_none() {
        return None;
    }

    let mut ecos = Vec::new();
    let mut mod_ids = Vec::new();
    let mut display_name = None;
    let mut provides = Vec::new();
    let mut required_deps = Vec::new();
    let mut embedded_ids = Vec::new();
    let mut min_java: Option<u32> = None;

    if let Some(bytes) = fabric_raw {
        ecos.push(ModEco::Fabric);
        if let Some(json) = parse_lenient_json(&bytes) {
            if let Some(id) = json["id"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
                mod_ids.push(id.to_owned());
            }
            if display_name.is_none() {
                display_name = json["name"]
                    .as_str()
                    .or_else(|| json["id"].as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned);
            }
            collect_fabric_provides(&json, &mut provides);
            if let Some(deps) = json["depends"].as_object() {
                for (dep_id, dep_spec) in deps {
                    let dep_id = dep_id.trim();
                    if dep_id.eq_ignore_ascii_case("java") {
                        merge_min_java(&mut min_java, parse_fabric_java_requirement(dep_spec));
                    }
                    if !dep_id.is_empty() {
                        required_deps.push(dep_id.to_owned());
                    }
                }
            }
            // Fabric JiJ 嵌套模组：读取嵌套 jar 的 fabric.mod.json 中的 id、provides、java 要求与二层嵌套
            if let Some(jars) = json["jars"].as_array() {
                for item in jars {
                    if let Some(nested) = item["file"].as_str() {
                        collect_nested_jar_ids(
                            &mut archive,
                            nested,
                            2,
                            &mut embedded_ids,
                            &mut min_java,
                        );
                        if let Some(stem) = jar_file_stem_id(nested) {
                            embedded_ids.push(stem);
                        }
                    }
                }
            }
        } else {
            // 某些汉化改包后的 fabric.mod.json 含未转义换行等非标写法；宽松兜底提取 id 与 provides，避免误报缺前置
            extract_fabric_ids_fallback(&bytes, &mut mod_ids, &mut provides);
        }
    }

    if let Some(bytes) = quilt_raw
        && let Some(json) = parse_lenient_json(&bytes)
    {
        ecos.push(ModEco::Quilt);
        if let Some(id) = json["quilt_loader"]["id"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            && !mod_ids
                .iter()
                .any(|existing| existing.eq_ignore_ascii_case(id))
        {
            mod_ids.push(id.to_owned());
        }
        if display_name.is_none() {
            display_name = json["quilt_loader"]["metadata"]["name"]
                .as_str()
                .or_else(|| json["quilt_loader"]["id"].as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
        }
        if let Some(deps) = json["quilt_loader"]["depends"].as_array() {
            for dep in deps {
                let is_java = dep["id"]
                    .as_str()
                    .is_some_and(|id| id.trim().eq_ignore_ascii_case("java"));
                let optional = dep["optional"].as_bool().unwrap_or(false);
                if is_java && !optional {
                    merge_min_java(
                        &mut min_java,
                        parse_fabric_java_requirement(&dep["versions"]),
                    );
                }
            }
        }
    }

    if let Some(bytes) = neo_raw {
        let text = String::from_utf8_lossy(&bytes);
        ecos.push(ModEco::NeoForge);
        parse_mods_toml(
            &text,
            &mut mod_ids,
            &mut display_name,
            &mut required_deps,
            true,
        );
    }

    if let Some(bytes) = forge_raw {
        let text = String::from_utf8_lossy(&bytes);
        ecos.push(ModEco::Forge);
        parse_mods_toml(
            &text,
            &mut mod_ids,
            &mut display_name,
            &mut required_deps,
            false,
        );
    }

    // NeoForge / Forge Jar-in-Jar 嵌套库
    if let Some(bytes) = jarjar_raw
        && let Ok(json) = serde_json::from_slice::<serde_json::Value>(&bytes)
        && let Some(jars) = json["jars"].as_array()
    {
        for item in jars {
            if let Some(artifact) = item["identifier"]["artifact"].as_str() {
                embedded_ids.push(artifact.to_owned());
            }
            if let Some(nested) = item["path"].as_str() {
                collect_nested_jar_ids(&mut archive, nested, 1, &mut embedded_ids, &mut min_java);
            }
        }
    }

    let display_name = display_name
        .or_else(|| mod_ids.first().cloned())
        .unwrap_or_else(|| file_name.clone());

    Some(ParsedMod {
        file_name,
        mod_ids,
        display_name,
        ecos,
        provides,
        required_deps,
        embedded_ids,
        min_java,
    })
}

fn merge_min_java(slot: &mut Option<u32>, candidate: Option<u32>) {
    if let Some(major) = candidate
        && slot.is_none_or(|cur| major > cur)
    {
        *slot = Some(major);
    }
}

/// 解析 Fabric / Quilt 模组声明的 `depends.java` 最低主版本要求。
/// - 字符串内空格分隔为「与（AND）」条件，取最高下界；
/// - JSON 数组为「或（OR）」分支，所有分支均带下界时取最低下界，含通配符或无下界分支时返回 `None`。
fn parse_fabric_java_requirement(val: &serde_json::Value) -> Option<u32> {
    if let Some(s) = val.as_str() {
        return parse_java_version_range(s);
    }
    if let Some(arr) = val.as_array() {
        if arr.is_empty() {
            return None;
        }
        let mut branch_min: Option<u32> = None;
        for item in arr {
            let major = item.as_str().and_then(parse_java_version_range)?;
            branch_min = Some(branch_min.map_or(major, |cur| cur.min(major)));
        }
        return branch_min;
    }
    None
}

fn parse_java_version_range(spec: &str) -> Option<u32> {
    let trimmed = spec.trim();
    if trimmed.is_empty() || trimmed == "*" {
        return None;
    }
    // 兼容 Maven 范围写法，如 `[25,)`、`(24,)`
    if (trimmed.starts_with('[') || trimmed.starts_with('('))
        && let Some((left, _)) = trimmed.split_once(',')
    {
        let exclusive = left.starts_with('(');
        let bound = left[1..].trim();
        let major = parse_java_major(bound)?;
        let eff = if exclusive {
            major.saturating_add(1)
        } else {
            major
        };
        return (8..=99).contains(&eff).then_some(eff);
    }

    let mut min_req: Option<u32> = None;
    for token in trimmed.split_whitespace() {
        let lower = if let Some(rest) = token.strip_prefix(">=") {
            parse_java_major(rest)
        } else if let Some(rest) = token.strip_prefix('>') {
            parse_java_major(rest).map(|v| v.saturating_add(1))
        } else if let Some(rest) = token.strip_prefix('^') {
            parse_java_major(rest)
        } else if let Some(rest) = token.strip_prefix('~') {
            parse_java_major(rest)
        } else if let Some(rest) = token.strip_prefix('=') {
            parse_java_major(rest)
        } else if token.starts_with('<') || token.starts_with('!') || token == "*" {
            None
        } else {
            parse_java_major(token)
        };
        if let Some(v) = lower
            && (8..=99).contains(&v)
        {
            min_req = Some(min_req.map_or(v, |cur| cur.max(v)));
        }
    }
    min_req
}

fn parse_java_major(raw: &str) -> Option<u32> {
    let s = raw.trim().trim_start_matches(['v', 'V']);
    let mut parts = s.split(['.', '-', '+']);
    let first: u32 = parts.next()?.parse().ok()?;
    let major = if first == 1 {
        parts.next()?.parse().ok()?
    } else {
        first
    };
    (8..=99).contains(&major).then_some(major)
}

/// 单层嵌套 JiJ 读取上限（防恶意压缩包）
const MAX_NESTED_JAR_BYTES: u64 = 16 * 1024 * 1024;

fn collect_fabric_provides(json: &serde_json::Value, out: &mut Vec<String>) {
    if let Some(arr) = json["provides"].as_array() {
        for item in arr {
            if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                out.push(s.to_owned());
            }
        }
    } else if let Some(s) = json["provides"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        out.push(s.to_owned());
    }
}

/// 宽松解析 JSON（兼容 UTF-8 BOM、`//` / `/* */` 注释与尾逗号，贴近 Fabric Gson Lenient 模式）。
fn parse_lenient_json(bytes: &[u8]) -> Option<serde_json::Value> {
    let trimmed = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if let Ok(v) = serde_json::from_slice::<serde_json::Value>(trimmed) {
        return Some(v);
    }
    let text = String::from_utf8_lossy(trimmed);
    let cleaned = clean_lenient_json(&text);
    serde_json::from_str(&cleaned).ok()
}

/// 剥离 JSON 字符串之外的 `//`、`/* */` 注释和 `]` / `}` 前的尾逗号。
fn clean_lenient_json(input: &str) -> String {
    let bytes = input.as_bytes();
    let len = bytes.len();
    let mut no_comments = String::with_capacity(len);
    let mut i = 0;
    let mut in_string = false;
    let mut escape = false;

    while i < len {
        let b = bytes[i];
        if in_string {
            let ch = input[i..].chars().next().unwrap_or('\0');
            if escape {
                escape = false;
                no_comments.push(ch);
            } else if ch == '\\' {
                escape = true;
                no_comments.push(ch);
            } else if ch == '"' {
                in_string = false;
                no_comments.push(ch);
            } else if ch == '\n' {
                no_comments.push_str("\\n");
            } else if ch == '\r' {
                // 跳过字符串内裸 CR
            } else {
                no_comments.push(ch);
            }
            i += ch.len_utf8();
            continue;
        }
        if b == b'"' {
            in_string = true;
            no_comments.push('"');
            i += 1;
        } else if b == b'/' && i + 1 < len && bytes[i + 1] == b'/' {
            i += 2;
            while i < len && bytes[i] != b'\n' {
                i += 1;
            }
        } else if b == b'/' && i + 1 < len && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < len && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(len);
        } else {
            let ch = input[i..].chars().next().unwrap_or('\0');
            no_comments.push(ch);
            i += ch.len_utf8();
        }
    }

    // 移除紧跟在 `]` 或 `}` 前的尾逗号
    let out_bytes = no_comments.as_bytes();
    let out_len = out_bytes.len();
    let mut result = String::with_capacity(out_len);
    let mut j = 0;
    let mut in_str = false;
    let mut esc = false;
    while j < out_len {
        let ch = no_comments[j..].chars().next().unwrap_or('\0');
        if in_str {
            if esc {
                esc = false;
            } else if ch == '\\' {
                esc = true;
            } else if ch == '"' {
                in_str = false;
            }
            result.push(ch);
            j += ch.len_utf8();
            continue;
        }
        if ch == '"' {
            in_str = true;
            result.push(ch);
            j += 1;
            continue;
        }
        if ch == ',' {
            let mut k = j + 1;
            while k < out_len && out_bytes[k].is_ascii_whitespace() {
                k += 1;
            }
            if k < out_len && matches!(out_bytes[k], b']' | b'}') {
                j += 1;
                continue;
            }
        }
        result.push(ch);
        j += ch.len_utf8();
    }
    result
}

/// 当非标 `fabric.mod.json` 仍无法被 JSON 解析器读出时，兜底提取 `"id"` 与 `"provides"`，避免误报缺前置。
fn extract_fabric_ids_fallback(
    bytes: &[u8],
    mod_ids: &mut Vec<String>,
    provides: &mut Vec<String>,
) {
    let text = String::from_utf8_lossy(bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes));
    if let Ok(re) = regex::Regex::new(r#""id"\s*:\s*"([A-Za-z0-9_.\-]+)""#)
        && let Some(cap) = re.captures(&text)
        && let Some(m) = cap.get(1)
    {
        mod_ids.push(m.as_str().to_owned());
    }
    if let Ok(re) = regex::Regex::new(r#""provides"\s*:\s*\[([^\]]*)\]"#)
        && let Some(cap) = re.captures(&text)
        && let Some(list) = cap.get(1)
        && let Ok(item_re) = regex::Regex::new(r#""([A-Za-z0-9_.\-]+)""#)
    {
        for item in item_re.captures_iter(list.as_str()) {
            if let Some(m) = item.get(1) {
                provides.push(m.as_str().to_owned());
            }
        }
    }
}

fn collect_nested_jar_ids<R: Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    nested_path: &str,
    depth: u8,
    out: &mut Vec<String>,
    min_java: &mut Option<u32>,
) {
    if depth == 0 {
        return;
    }
    let normalized = nested_path.trim_start_matches("./").trim_start_matches('/');
    let Ok(entry) = archive.by_name(normalized) else {
        return;
    };
    let mut bytes = Vec::new();
    if entry
        .take(MAX_NESTED_JAR_BYTES + 1)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() as u64 > MAX_NESTED_JAR_BYTES
    {
        return;
    }
    let Ok(mut inner) = zip::ZipArchive::new(std::io::Cursor::new(bytes)) else {
        return;
    };
    let mut nested_children = Vec::new();
    if let Ok(f) = inner.by_name("fabric.mod.json") {
        let mut s = Vec::new();
        if f.take(MAX_META_BYTES + 1).read_to_end(&mut s).is_ok()
            && s.len() as u64 <= MAX_META_BYTES
        {
            if let Some(v) = parse_lenient_json(&s) {
                if let Some(id) = v["id"].as_str().map(str::trim).filter(|id| !id.is_empty()) {
                    out.push(id.to_owned());
                }
                collect_fabric_provides(&v, out);
                if let Some(java_spec) = v["depends"].as_object().and_then(|deps| deps.get("java"))
                {
                    merge_min_java(min_java, parse_fabric_java_requirement(java_spec));
                }
                if depth > 1
                    && let Some(jars) = v["jars"].as_array()
                {
                    for item in jars {
                        if let Some(child) = item["file"].as_str() {
                            nested_children.push(child.to_owned());
                        }
                    }
                }
            } else {
                let mut ids = Vec::new();
                extract_fabric_ids_fallback(&s, &mut ids, out);
                out.extend(ids);
            }
        }
    }
    for child in nested_children {
        collect_nested_jar_ids(&mut inner, &child, depth - 1, out, min_java);
        if let Some(stem) = jar_file_stem_id(&child) {
            out.push(stem);
        }
    }
    for toml in ["META-INF/neoforge.mods.toml", "META-INF/mods.toml"] {
        if let Ok(f) = inner.by_name(toml) {
            let mut s = Vec::new();
            if f.take(MAX_META_BYTES + 1).read_to_end(&mut s).is_ok()
                && s.len() as u64 <= MAX_META_BYTES
            {
                let text = String::from_utf8_lossy(&s);
                let mut ids = Vec::new();
                let mut name = None;
                let mut deps = Vec::new();
                parse_mods_toml(
                    &text,
                    &mut ids,
                    &mut name,
                    &mut deps,
                    toml.contains("neoforge"),
                );
                out.extend(ids);
            }
        }
    }
}

fn jar_file_stem_id(path: &str) -> Option<String> {
    let name = Path::new(path).file_stem()?.to_str()?;
    let prefix = name.split(['-', '_']).next()?.trim();
    (!prefix.is_empty()).then(|| prefix.to_owned())
}

/// 轻量解析 `mods.toml` / `neoforge.mods.toml`：提取 `[[mods]]` 与必需的 `[[dependencies.*]]`
fn parse_mods_toml(
    text: &str,
    mod_ids: &mut Vec<String>,
    display_name: &mut Option<String>,
    required_deps: &mut Vec<String>,
    is_neoforge: bool,
) {
    #[derive(PartialEq, Eq)]
    enum Section {
        None,
        Mod,
        Dep,
    }
    let mut section = Section::None;
    let mut dep_id: Option<String> = None;
    let mut dep_required: Option<bool> = None;
    let mut dep_side: Option<String> = None;

    let flush_dep = |dep_id: &mut Option<String>,
                     dep_required: &mut Option<bool>,
                     dep_side: &mut Option<String>,
                     out: &mut Vec<String>| {
        let is_client_relevant = dep_side
            .as_deref()
            .is_none_or(|s| !s.eq_ignore_ascii_case("SERVER"));
        if dep_required.unwrap_or(false)
            && is_client_relevant
            && let Some(id) = dep_id.take()
            && !id.is_empty()
            && !out
                .iter()
                .any(|existing| existing.eq_ignore_ascii_case(&id))
        {
            out.push(id);
        }
        *dep_id = None;
        *dep_required = None;
        *dep_side = None;
    };

    for raw in text.lines() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('[') {
            if section == Section::Dep {
                flush_dep(&mut dep_id, &mut dep_required, &mut dep_side, required_deps);
            }
            if line == "[[mods]]" {
                section = Section::Mod;
            } else if line.starts_with("[[dependencies.") && line.ends_with("]]") {
                section = Section::Dep;
            } else {
                section = Section::None;
            }
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let val = unquote_toml(v.trim());
        match section {
            Section::Mod => {
                if key == "modId"
                    && !val.is_empty()
                    && !mod_ids
                        .iter()
                        .any(|existing| existing.eq_ignore_ascii_case(&val))
                {
                    mod_ids.push(val);
                } else if key == "displayName" && display_name.is_none() && !val.is_empty() {
                    *display_name = Some(val);
                }
            }
            Section::Dep => match key {
                "modId" => dep_id = Some(val),
                "mandatory" => dep_required = Some(val.eq_ignore_ascii_case("true")),
                "type" if is_neoforge => {
                    dep_required = Some(val.eq_ignore_ascii_case("required"));
                }
                "side" => dep_side = Some(val),
                _ => {}
            },
            Section::None => {}
        }
    }
    if section == Section::Dep {
        flush_dep(&mut dep_id, &mut dep_required, &mut dep_side, required_deps);
    }
}

fn unquote_toml(raw: &str) -> String {
    let s = raw.trim();
    if let Some(inner) = s.strip_prefix('"').and_then(|s| s.strip_suffix('"')) {
        return inner.to_owned();
    }
    if let Some(inner) = s.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')) {
        return inner.to_owned();
    }
    s.to_owned()
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use zip::write::SimpleFileOptions;

    use super::*;

    fn write_jar(path: &Path, files: &[(&str, &[u8])]) {
        let file = File::create(path).unwrap();
        let mut zip = zip::ZipWriter::new(file);
        let opts = SimpleFileOptions::default();
        for (name, bytes) in files {
            zip.start_file(*name, opts).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn detects_missing_dep_duplicate_and_wrong_loader() {
        let dir = tempfile::tempdir().unwrap();
        let mods = dir.path();

        // NeoForge 模组缺少前置 balm
        write_jar(
            &mods.join("waystones.jar"),
            &[(
                "META-INF/neoforge.mods.toml",
                br#"
[[mods]]
modId="waystones"
displayName="Waystones"
[[dependencies.waystones]]
modId="balm"
type="required"
side="BOTH"
[[dependencies.waystones]]
modId="neoforge"
type="required"
"#,
            )],
        );
        // 重复的 waystones
        write_jar(
            &mods.join("waystones-old.jar"),
            &[(
                "META-INF/neoforge.mods.toml",
                br#"
[[mods]]
modId="waystones"
displayName="Waystones"
"#,
            )],
        );
        // 混进来的纯 Fabric 模组
        write_jar(
            &mods.join("sodium-fabric.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"sodium","name":"Sodium","depends":{"fabricloader":">=0.15"}}"#,
            )],
        );
        // 停用的模组不参与检查
        write_jar(
            &mods.join("disabled.jar.disabled"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"waystones","name":"Disabled"}"#,
            )],
        );

        let (checked, issues) = check_mods_dir(mods, Some(LoaderKind::NeoForge));
        assert_eq!(checked, 3);
        assert!(
            issues
                .iter()
                .any(|i| i.kind == PreflightIssueKind::DuplicateModId && i.target == "waystones"),
            "应检出重复 modId：{issues:?}"
        );
        assert!(
            issues
                .iter()
                .any(|i| i.kind == PreflightIssueKind::MissingDependency && i.target == "balm"),
            "应检出缺失前置 balm：{issues:?}"
        );
        assert!(
            issues
                .iter()
                .any(|i| i.kind == PreflightIssueKind::WrongLoader && i.target == "Fabric"),
            "应检出加载器错配：{issues:?}"
        );
        assert!(
            !issues.iter().any(|i| i.target == "neoforge"),
            "内置运行时 neoforge 不应误报"
        );
    }

    #[test]
    fn clean_fabric_setup_with_fabric_api_has_no_issues() {
        let dir = tempfile::tempdir().unwrap();
        let mods = dir.path();

        write_jar(
            &mods.join("fabric-api.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"fabric-api","name":"Fabric API"}"#,
            )],
        );
        write_jar(
            &mods.join("cool-mod.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"coolmod","name":"Cool Mod","depends":{"fabric":"*","fabric-resource-loader-v0":"*","minecraft":"~1.21"}}"#,
            )],
        );

        let (checked, issues) = check_mods_dir(mods, Some(LoaderKind::Fabric));
        assert_eq!(checked, 2);
        assert!(issues.is_empty(), "正常 Fabric 组合不应误报：{issues:?}");
    }

    #[test]
    fn sinytra_connector_skips_wrong_loader_warning() {
        let dir = tempfile::tempdir().unwrap();
        let mods = dir.path();

        write_jar(
            &mods.join("connector.jar"),
            &[(
                "META-INF/neoforge.mods.toml",
                br#"[[mods]]
modId="connector"
displayName="Sinytra Connector"
"#,
            )],
        );
        write_jar(
            &mods.join("fabric-only.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"fabonly","name":"FabOnly"}"#,
            )],
        );

        let (_, issues) = check_mods_dir(mods, Some(LoaderKind::NeoForge));
        assert!(
            !issues
                .iter()
                .any(|i| i.kind == PreflightIssueKind::WrongLoader),
            "装了 Sinytra Connector 不应误报加载器错配：{issues:?}"
        );
    }

    #[test]
    fn detects_java_too_old_against_version_json() {
        let dir = tempfile::tempdir().unwrap();
        let game = GameDir::new(dir.path().to_path_buf());
        let ver_dir = game.version_dir("1.21.1").unwrap();
        std::fs::create_dir_all(&ver_dir).unwrap();
        std::fs::write(
            ver_dir.join("1.21.1.json"),
            r#"{"id":"1.21.1","type":"release","mainClass":"net.minecraft.client.main.Main","javaVersion":{"component":"java-runtime-delta","majorVersion":21},"libraries":[]}"#,
        )
        .unwrap();
        std::fs::create_dir_all(game.instance_dir("test").unwrap()).unwrap();
        let config = crate::instance::InstanceConfig::new("test", "1.21.1", None);
        let instance = crate::instance::register(&game, "test", &config).unwrap();

        let bad = check(&game, &instance, Some(17));
        assert!(
            bad.issues
                .iter()
                .any(|i| { i.kind == PreflightIssueKind::JavaTooOld && i.target == "Java 21" })
        );
        let ok = check(&game, &instance, Some(21));
        assert!(ok.issues.is_empty());
    }

    #[test]
    fn detects_java_too_old_against_instance_patches() {
        let dir = tempfile::tempdir().unwrap();
        let game = GameDir::new(dir.path().to_path_buf());
        let ver_dir = game.version_dir("1.7.10").unwrap();
        std::fs::create_dir_all(&ver_dir).unwrap();
        std::fs::write(
            ver_dir.join("1.7.10.json"),
            r#"{"id":"1.7.10","type":"release","mainClass":"net.minecraft.client.main.Main","libraries":[]}"#,
        )
        .unwrap();
        let inst_dir = game.instance_dir("gtnh").unwrap();
        std::fs::create_dir_all(&inst_dir).unwrap();
        let config = crate::instance::InstanceConfig::new("gtnh", "1.7.10", None);
        let instance = crate::instance::register(&game, "gtnh", &config).unwrap();
        let patch = crate::meta::patches::parse_patch(
            "lwjgl3ify.json",
            br#"{"uid":"com.gtnewhorizons.lwjgl3ify","compatibleJavaMajors":[17,21]}"#,
        )
        .unwrap();
        crate::meta::patches::save_for_instance(
            &inst_dir,
            &crate::meta::patches::InstancePatches::new(vec![patch], true),
        )
        .unwrap();

        let bad = check(&game, &instance, Some(8));
        assert!(
            bad.issues
                .iter()
                .any(|i| i.kind == PreflightIssueKind::JavaTooOld && i.target == "Java 21")
        );
        let ok = check(&game, &instance, Some(21));
        assert!(ok.issues.is_empty());
    }

    #[test]
    fn parses_lenient_fabric_json_with_bom_comments_trailing_commas_and_nested_provides() {
        let dir = tempfile::tempdir().unwrap();
        let mods = dir.path();

        // 模拟汉化改包后的 sodium：带 UTF-8 BOM、行注释、字符串内换行与尾逗号
        let mut sodium_json = vec![0xEF, 0xBB, 0xBF];
        sodium_json.extend_from_slice(
            r#"{
                // 汉化说明
                "schemaVersion": 1,
                "id": "sodium",
                "name": "钠",
                "description": "第一行
第二行",
            }"#
            .as_bytes(),
        );
        write_jar(
            &mods.join("【钠】sodium.jar"),
            &[("fabric.mod.json", &sodium_json)],
        );

        // 模拟嵌套 JiJ 提供 malilib（通过 provides 声明）
        let mut nested_buf = std::io::Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut nested_buf);
            z.start_file("fabric.mod.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(br#"{"schemaVersion":1,"id":"lib_bundle","provides":["malilib"]}"#)
                .unwrap();
            z.finish().unwrap();
        }
        write_jar(
            &mods.join("bundle.jar"),
            &[
                (
                    "fabric.mod.json",
                    br#"{"schemaVersion":1,"id":"pack_helper","jars":[{"file":"META-INF/jars/nested.jar"}]}"#,
                ),
                ("META-INF/jars/nested.jar", nested_buf.get_ref()),
            ],
        );

        // Iris 依赖 sodium，ItemScroller 依赖 malilib
        write_jar(
            &mods.join("iris.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"iris","name":"Iris","depends":{"sodium":"*"}}"#,
            )],
        );
        write_jar(
            &mods.join("itemscroller.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"itemscroller","name":"Item Scroller","depends":{"malilib":"*"}}"#,
            )],
        );

        let (checked, issues) = check_mods_dir(mods, Some(LoaderKind::Fabric));
        assert_eq!(checked, 4);
        assert!(
            issues.is_empty(),
            "宽松 JSON 与嵌套 provides 不应误报：{issues:?}"
        );
    }

    #[test]
    fn respects_fabric_loader_dependencies_overrides() {
        let dir = tempfile::tempdir().unwrap();
        let mods = dir.path().join("mods");
        let cfg = dir.path().join("config");
        std::fs::create_dir_all(&mods).unwrap();
        std::fs::create_dir_all(&cfg).unwrap();

        write_jar(
            &mods.join("shulkerfix.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"shulkerfix","name":"ShulkerFix","depends":{"carpet":"*"}}"#,
            )],
        );
        std::fs::write(
            cfg.join("fabric_loader_dependencies.json"),
            br#"{"version":1,"overrides":{"shulkerfix":{"-depends":{"carpet":"*"}}}}"#,
        )
        .unwrap();

        let overrides = load_fabric_dep_overrides(dir.path());
        let (_, issues) =
            check_mods_dir_with_overrides(&mods, Some(LoaderKind::Fabric), &overrides);
        assert!(
            issues.is_empty(),
            "fabric_loader_dependencies.json 解除的依赖不应误报：{issues:?}"
        );
    }

    #[test]
    fn parses_mod_java_requirements_including_nested_jij_and_or_ranges() {
        assert_eq!(parse_java_version_range(">=25"), Some(25));
        assert_eq!(parse_java_version_range(">24"), Some(25));
        assert_eq!(parse_java_version_range(">=21 <26"), Some(21));
        assert_eq!(parse_java_version_range(">=1.8"), Some(8));
        assert_eq!(parse_java_version_range("[25,)"), Some(25));
        assert_eq!(parse_java_version_range("(24,)"), Some(25));
        assert_eq!(parse_java_version_range("*"), None);
        assert_eq!(parse_java_version_range("<25"), None);
        assert_eq!(
            parse_fabric_java_requirement(&serde_json::json!([">=21", ">=25"])),
            Some(21)
        );
        assert_eq!(
            parse_fabric_java_requirement(&serde_json::json!(["*", ">=25"])),
            None
        );

        let dir = tempfile::tempdir().unwrap();
        let mods = dir.path().join("mods");
        std::fs::create_dir_all(&mods).unwrap();

        // 模拟 C2ME 嵌套子模组 c2me-opts-natives-math 要求 java >= 25
        let mut nested_buf = std::io::Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut nested_buf);
            z.start_file("fabric.mod.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(
                br#"{"schemaVersion":1,"id":"c2me-opts-natives-math","depends":{"java":">=25"}}"#,
            )
            .unwrap();
            z.finish().unwrap();
        }
        write_jar(
            &mods.join("c2me-1.21.11.jar"),
            &[
                (
                    "fabric.mod.json",
                    br#"{"schemaVersion":1,"id":"c2me","name":"C2ME","depends":{"java":">=21"},"jars":[{"file":"META-INF/jars/c2me-opts-natives-math.jar"}]}"#,
                ),
                (
                    "META-INF/jars/c2me-opts-natives-math.jar",
                    nested_buf.get_ref(),
                ),
            ],
        );

        assert_eq!(mods_required_java(dir.path()), Some(25));

        // 若 fabric_loader_dependencies.json 显式屏蔽了 java 依赖，则不再强制抬升
        let cfg = dir.path().join("config");
        std::fs::create_dir_all(&cfg).unwrap();
        std::fs::write(
            cfg.join("fabric_loader_dependencies.json"),
            br#"{"version":1,"overrides":{"c2me":{"-depends":{"java":"*"}}}}"#,
        )
        .unwrap();
        assert_eq!(mods_required_java(dir.path()), None);
    }

    #[test]
    fn preflight_flags_java_too_old_when_mod_requires_newer_java_than_mc() {
        let dir = tempfile::tempdir().unwrap();
        let game = GameDir::new(dir.path().to_path_buf());
        let ver_dir = game.version_dir("1.21.11").unwrap();
        std::fs::create_dir_all(&ver_dir).unwrap();
        std::fs::write(
            ver_dir.join("1.21.11.json"),
            r#"{"id":"1.21.11","type":"release","mainClass":"net.minecraft.client.main.Main","javaVersion":{"component":"java-runtime-delta","majorVersion":21},"libraries":[]}"#,
        )
        .unwrap();
        let inst_dir = game.instance_dir("cpvp-1.21.11").unwrap();
        let mods = inst_dir.join("mods");
        std::fs::create_dir_all(&mods).unwrap();
        write_jar(
            &mods.join("my-addon.jar"),
            &[(
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"my-addon","name":"Catnip","depends":{"java":">=25"}}"#,
            )],
        );
        let config = crate::instance::InstanceConfig::new("CPVP 1.21.11", "1.21.11", None);
        let instance = crate::instance::register(&game, "cpvp-1.21.11", &config).unwrap();

        let report = check(&game, &instance, Some(21));
        assert!(report.issues.iter().any(|i| {
            i.kind == PreflightIssueKind::JavaTooOld
                && i.target == "Java 25"
                && i.detail == "Java 21"
                && i.mod_name.as_deref() == Some("Catnip")
        }));

        let ok = check(&game, &instance, Some(25));
        assert!(ok.issues.is_empty());
    }
}
