//! 启动前本地预检规则引擎（复用 `lumi_content::jar_probe`、`mod_scan` 与 `lumi_meta::range`）。

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::Path;

use lumi_content::jar_probe::{JarProbe, compare_mixin_versions, probe_jar};
use lumi_content::mod_scan::{ScannedModFile, scan_mods_dir_path};
use lumi_foundation::jsonc::parse_lenient_json;
use lumi_instance::LoaderKind;
use lumi_meta::range::{JavaVersionSet, VersionSet};

use super::{PreflightIssue, PreflightIssueKind};

const MAX_META_BYTES: u64 = 2 * 1024 * 1024;
const FABRIC_BRIDGE_ID: &str = "sinytra-connector";

#[derive(Debug, Clone)]
pub(super) struct ScannedMod {
    pub(super) file: ScannedModFile,
    pub(super) probe: JarProbe,
    pub(super) display_name: String,
    pub(super) mod_ids: Vec<String>,
    pub(super) java_range: Option<JavaVersionSet>,
}

/// 版本 JSON 类路径上自带 Mixin 运行时的库（LaunchWrapper 时代按类路径顺序先到先得）。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct ClasspathMixinRuntime {
    /// 展示名（`LiteLoader` 或库文件名）
    pub(crate) label: String,
    /// 原始 Maven 坐标
    pub(crate) library: String,
    /// 库内 `MixinBootstrap.VERSION`（读不到为 `None`）
    pub(crate) version: Option<String>,
}

#[derive(Debug, Default)]
pub(crate) struct FabricDepOverrides {
    global_ignored: HashSet<String>,
    per_mod_ignored: HashMap<String, HashSet<String>>,
}

impl FabricDepOverrides {
    pub(crate) fn is_ignored(&self, mod_ids: &[String], dep_lower: &str) -> bool {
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
pub(crate) fn load_fabric_dep_overrides(instance_dir: &Path) -> FabricDepOverrides {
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
    let Some(overrides) = json.get("overrides").and_then(|v| v.as_object()) else {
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

pub(super) fn scan_enabled_mods(
    mods_dir: &Path,
    game_version: Option<&str>,
) -> (u32, Vec<ScannedMod>) {
    let files: Vec<ScannedModFile> = scan_mods_dir_path(mods_dir, game_version)
        .into_iter()
        .filter(|m| m.enabled)
        .collect();
    let checked = u32::try_from(files.len()).unwrap_or(u32::MAX);
    let mut parsed = Vec::with_capacity(files.len());
    for file in files {
        let Ok(probe) = probe_jar(&file.path) else {
            continue;
        };
        if !probe.has_recognized_identity() {
            continue;
        }
        let mod_ids = collect_top_ids(&probe);
        let display_name = probe
            .name
            .clone()
            .or_else(|| probe.mod_id.clone())
            .unwrap_or_else(|| file.file_name.clone());
        let java_range = effective_mod_java_range(&probe);
        parsed.push(ScannedMod {
            file,
            probe,
            display_name,
            mod_ids,
            java_range,
        });
    }
    (checked, parsed)
}

fn collect_top_ids(probe: &JarProbe) -> Vec<String> {
    let mut ids = Vec::new();
    if let Some(id) = &probe.mod_id {
        ids.push(id.clone());
    }
    if probe.is_optifine && !ids.iter().any(|x| x.eq_ignore_ascii_case("optifine")) {
        ids.push("optifine".to_owned());
    }
    ids
}

fn effective_mod_java_range(probe: &JarProbe) -> Option<JavaVersionSet> {
    let mut combined: Option<JavaVersionSet> = probe.java_range.clone();
    for sub in &probe.embedded_probes {
        if let Some(sub_range) = &sub.java_range {
            combined = Some(match combined {
                Some(cur) => cur.intersect(sub_range),
                None => sub_range.clone(),
            });
        }
    }
    combined
}

pub(super) fn highest_mod_java(
    parsed: &[ScannedMod],
    overrides: &FabricDepOverrides,
) -> Option<(u32, String)> {
    let mut best: Option<(u32, String)> = None;
    for m in parsed {
        let Some(range) = &m.java_range else {
            continue;
        };
        if overrides.is_ignored(&m.mod_ids, "java") {
            continue;
        }
        if let Some(major) = range.min_major()
            && best.as_ref().is_none_or(|(cur, _)| major > *cur)
        {
            best = Some((major, m.display_name.clone()));
        }
    }
    best
}

pub(super) fn evaluate_mods(
    mods: &[ScannedMod],
    instance_loader: Option<LoaderKind>,
    game_version: Option<&str>,
    aux_loaders: &[String],
    overrides: &FabricDepOverrides,
) -> Vec<PreflightIssue> {
    let mut issues = Vec::new();
    let mut seen_ids: HashMap<String, Vec<(String, Option<String>)>> = HashMap::new();
    let mut installed_versions: HashMap<String, Vec<(String, Option<String>)>> = HashMap::new();
    let mut all_present: HashSet<String> = HashSet::new();

    for m in mods {
        for id in &m.mod_ids {
            let key = id.to_ascii_lowercase();
            seen_ids
                .entry(key.clone())
                .or_default()
                .push((m.file.rel_path.clone(), m.probe.version.clone()));
            installed_versions
                .entry(key.clone())
                .or_default()
                .push((m.display_name.clone(), m.probe.version.clone()));
            all_present.insert(key);
        }
        for alias in &m.probe.provides {
            let key = alias.to_ascii_lowercase();
            installed_versions
                .entry(key.clone())
                .or_default()
                .push((m.display_name.clone(), m.probe.version.clone()));
            all_present.insert(key);
        }
        for emb in &m.probe.embedded_ids {
            let key = emb.to_ascii_lowercase();
            all_present.insert(key);
        }
        for sub in &m.probe.embedded_probes {
            if let Some(id) = &sub.mod_id {
                let key = id.to_ascii_lowercase();
                installed_versions
                    .entry(key.clone())
                    .or_default()
                    .push((m.display_name.clone(), sub.version.clone()));
                all_present.insert(key);
            }
            for alias in &sub.provides {
                all_present.insert(alias.to_ascii_lowercase());
            }
        }
    }

    // 1. 重复 modId
    let mut duplicate_ids: Vec<&String> = seen_ids
        .iter()
        .filter(|(_, files)| files.len() > 1)
        .map(|(id, _)| id)
        .collect();
    duplicate_ids.sort();
    for id in duplicate_ids {
        issues.push(PreflightIssue {
            kind: PreflightIssueKind::DuplicateModId,
            mod_name: Some(id.clone()),
            target: id.clone(),
            detail: duplicate_detail(&seen_ids[id], instance_loader, game_version),
        });
    }

    let has_connector = all_present.contains(FABRIC_BRIDGE_ID)
        || all_present.contains("connector")
        || all_present.contains("connectormod");
    let has_optifabric = all_present.contains("optifabric");
    let has_liteloader_aux = aux_loaders.iter().any(|l| l == "LiteLoader");

    // 2. 加载器错配检查
    if let Some(loader) = instance_loader {
        check_wrong_loaders(
            mods,
            loader,
            game_version,
            has_connector,
            has_optifabric,
            has_liteloader_aux,
            &mut issues,
        );
    }

    // 3. 缺失前置 & 版本区间校验 & breaks 冲突
    check_dependencies_and_breaks(
        mods,
        &all_present,
        &installed_versions,
        game_version,
        overrides,
        &mut issues,
    );

    // 4. OptiFine / Sodium / Iris / Mixin 已知渲染管线冲突
    check_mixin_and_renderer_conflicts(mods, &all_present, has_optifabric, &mut issues);

    // 5. 老版本（LaunchWrapper）OptiFine + 改渲染类的 Mixin 模组
    check_legacy_optifine_render_mixins(mods, game_version, &mut issues);

    issues
}

/// 重复模组的说明：列出每个文件的版本，并按加载器说清楚会发生什么。
///
/// - Forge 1.19+（`UniqueModListBuilder`）与 NeoForge：只加载版本最高的那一份，不会崩溃；
/// - Fabric / Quilt、以及老版本 FML（`DuplicateModsFoundException`）：直接报错无法启动。
fn duplicate_detail(
    files: &[(String, Option<String>)],
    loader: Option<LoaderKind>,
    game_version: Option<&str>,
) -> String {
    let listed = files
        .iter()
        .map(
            |(path, version)| match version.as_deref().filter(|v| !v.contains("${")) {
                Some(v) => format!("{path}（{v}）"),
                None => path.clone(),
            },
        )
        .collect::<Vec<_>>()
        .join(" / ");
    let picks_newest = match loader {
        Some(LoaderKind::NeoForge) => true,
        Some(LoaderKind::Forge) => game_version.is_some_and(forge_dedupes_by_version),
        _ => false,
    };
    if !picks_newest {
        return match loader {
            Some(_) => format!("{listed}。当前加载器遇到重复模组会直接报错，无法启动"),
            None => listed,
        };
    }
    let newest = files
        .iter()
        .filter_map(|(path, v)| {
            let v = v.as_deref().filter(|v| !v.contains("${"))?;
            Some((path, v))
        })
        .max_by(|a, b| compare_loose_versions(a.1, b.1));
    match newest {
        Some((path, version)) => format!(
            "{listed}。加载器会自动只加载版本最高的 {version}（{path}），其余的不会生效；不会因此崩溃，但建议只保留想要的那一个"
        ),
        None => {
            format!("{listed}。加载器会自动只加载其中一个，可能不是你想要的版本，建议只保留一个")
        }
    }
}

/// Forge 从 1.19 起按版本去重（保留最高版本），更早的 FML 遇到重复 modId 直接报错。
fn forge_dedupes_by_version(game_version: &str) -> bool {
    let mut parts = game_version.split('.');
    match (
        parts.next().and_then(|p| p.parse::<u32>().ok()),
        parts.next().and_then(|p| {
            p.chars()
                .take_while(char::is_ascii_digit)
                .collect::<String>()
                .parse::<u32>()
                .ok()
        }),
    ) {
        (Some(1), Some(minor)) => minor >= 19,
        (Some(major), _) => major > 1,
        _ => false,
    }
}

/// 粗略比较模组版本号（按数字段比较，`0.7.7+1.20.1+forge` > `0.6.9+1.20.1+forge`）。
fn compare_loose_versions(a: &str, b: &str) -> std::cmp::Ordering {
    let nums = |v: &str| -> Vec<u64> {
        v.split(['+', '-'])
            .next()
            .unwrap_or("")
            .split('.')
            .map(|p| {
                p.chars()
                    .take_while(char::is_ascii_digit)
                    .collect::<String>()
                    .parse()
                    .unwrap_or(0)
            })
            .collect()
    };
    nums(a).cmp(&nums(b))
}

fn check_wrong_loaders(
    mods: &[ScannedMod],
    loader: LoaderKind,
    game_version: Option<&str>,
    has_connector: bool,
    has_optifabric: bool,
    has_liteloader_aux: bool,
    issues: &mut Vec<PreflightIssue>,
) {
    let legacy_mc = game_version.is_some_and(|gv| {
        gv.starts_with("1.7.")
            || gv.starts_with("1.8.")
            || gv.starts_with("1.9.")
            || gv.starts_with("1.10.")
            || gv.starts_with("1.11.")
            || gv.starts_with("1.12.")
    });

    for m in mods {
        // 语言提供器 / 公共库（如 KotlinForForge）与内嵌 Forge+NeoForge 双端包不误报
        if m.probe.is_optifine {
            let incompatible = match loader {
                LoaderKind::Fabric
                | LoaderKind::Quilt
                | LoaderKind::LegacyFabric
                | LoaderKind::Babric => !has_optifabric,
                LoaderKind::NeoForge => !has_connector,
                LoaderKind::Forge => false,
            };
            if incompatible {
                issues.push(PreflightIssue {
                    kind: PreflightIssueKind::WrongLoader,
                    mod_name: Some(m.display_name.clone()),
                    target: "OptiFine (Forge)".to_owned(),
                    detail: m.file.rel_path.clone(),
                });
            }
            continue;
        }

        if m.file.is_litemod || m.probe.loader.as_deref() == Some("liteloader") {
            let allowed = has_liteloader_aux || (legacy_mc && matches!(loader, LoaderKind::Forge));
            if !allowed {
                issues.push(PreflightIssue {
                    kind: PreflightIssueKind::WrongLoader,
                    mod_name: Some(m.display_name.clone()),
                    target: "LiteLoader".to_owned(),
                    detail: m.file.rel_path.clone(),
                });
            }
            continue;
        }

        if m.probe.loader_ids.is_empty() || m.probe.is_language_provider_or_library {
            continue;
        }

        let compatible = match loader {
            LoaderKind::Fabric | LoaderKind::LegacyFabric | LoaderKind::Babric => {
                m.probe.loader_ids.iter().any(|l| l == "fabric")
            }
            LoaderKind::Quilt => m
                .probe
                .loader_ids
                .iter()
                .any(|l| l == "quilt" || l == "fabric"),
            LoaderKind::NeoForge => {
                m.probe.loader_ids.iter().any(|l| l == "neoforge")
                    || (has_connector && m.probe.loader_ids.iter().any(|l| l == "fabric"))
            }
            LoaderKind::Forge => m.probe.loader_ids.iter().any(|l| l == "forge"),
        };

        if !compatible {
            let label = m
                .probe
                .loader_ids
                .first()
                .map(|l| format_loader_label(l))
                .unwrap_or("Unknown");
            issues.push(PreflightIssue {
                kind: PreflightIssueKind::WrongLoader,
                mod_name: Some(m.display_name.clone()),
                target: label.to_owned(),
                detail: m.file.rel_path.clone(),
            });
        }
    }
}

fn format_loader_label(raw: &str) -> &'static str {
    match raw {
        "fabric" => "Fabric",
        "quilt" => "Quilt",
        "neoforge" => "NeoForge",
        "forge" => "Forge",
        "liteloader" => "LiteLoader",
        "optifine" => "OptiFine",
        _ => "Mod",
    }
}

fn check_dependencies_and_breaks(
    mods: &[ScannedMod],
    all_present: &HashSet<String>,
    installed_versions: &HashMap<String, Vec<(String, Option<String>)>>,
    game_version: Option<&str>,
    overrides: &FabricDepOverrides,
    issues: &mut Vec<PreflightIssue>,
) {
    let has_fabric_api =
        all_present.contains("fabric-api") || all_present.contains("quilted_fabric_api");
    let mut missing_seen: HashSet<(String, String)> = HashSet::new();
    let mut mismatch_seen: HashSet<(String, String)> = HashSet::new();

    for m in mods {
        // 3a. 检查模组声明的 minecraft 版本范围（若明确声明且实例 game_version 已知）
        if let (Some(gv), Some(mc_range)) = (game_version, m.probe.minecraft_range.as_deref())
            && !overrides.is_ignored(&m.mod_ids, "minecraft")
        {
            let is_maven = matches!(m.probe.loader.as_deref(), Some("forge" | "neoforge"));
            let parsed = if is_maven {
                VersionSet::parse_maven(mc_range)
            } else {
                VersionSet::parse_fabric(mc_range)
            };
            if let Some(set) = parsed
                && !set.is_any()
                && !set.is_empty()
                && !set.contains(gv)
                && mismatch_seen.insert((m.file.rel_path.clone(), "minecraft".to_owned()))
            {
                issues.push(PreflightIssue {
                    kind: PreflightIssueKind::IncompatibleDependencyVersion,
                    mod_name: Some(m.display_name.clone()),
                    target: format!("minecraft {}", set.format_human()),
                    detail: format!("当前游戏版本 {gv} 不满足 {mc_range}"),
                });
            }
        }

        // 3b. 必选依赖缺失 / 版本区间不匹配
        for dep in &m.probe.depends {
            if dep
                .side
                .as_deref()
                .is_some_and(|s| s.eq_ignore_ascii_case("server"))
            {
                continue;
            }
            if m.probe
                .environment
                .as_deref()
                .is_some_and(|e| e.eq_ignore_ascii_case("server"))
            {
                continue;
            }
            let dep_key = dep.id.trim().to_ascii_lowercase();
            if dep_key.is_empty() || is_builtin_id(&dep_key) {
                continue;
            }
            if has_fabric_api && is_fabric_api_submodule(&dep_key) {
                continue;
            }
            if overrides.is_ignored(&m.mod_ids, &dep_key) {
                continue;
            }
            if m.mod_ids
                .iter()
                .any(|self_id| self_id.eq_ignore_ascii_case(&dep_key))
            {
                continue;
            }

            if !all_present.contains(&dep_key) {
                if missing_seen.insert((m.file.rel_path.clone(), dep_key.clone())) {
                    issues.push(PreflightIssue {
                        kind: PreflightIssueKind::MissingDependency,
                        mod_name: Some(m.display_name.clone()),
                        target: dep.id.clone(),
                        detail: m.file.rel_path.clone(),
                    });
                }
                continue;
            }

            if let Some(range_raw) = dep.range.as_deref()
                && let Some(providers) = installed_versions.get(&dep_key)
            {
                let is_maven = matches!(m.probe.loader.as_deref(), Some("forge" | "neoforge"));
                let parsed = if is_maven {
                    VersionSet::parse_maven(range_raw)
                } else {
                    VersionSet::parse_fabric(range_raw)
                };
                if let Some(set) = parsed
                    && !set.is_any()
                    && !set.is_empty()
                {
                    let concrete_versions: Vec<&str> = providers
                        .iter()
                        .filter_map(|(_, v)| v.as_deref())
                        .filter(|v| !v.is_empty() && !v.contains("${"))
                        .collect();
                    if !concrete_versions.is_empty()
                        && !concrete_versions.iter().any(|v| set.contains(v))
                        && mismatch_seen.insert((m.file.rel_path.clone(), dep_key.clone()))
                    {
                        issues.push(PreflightIssue {
                            kind: PreflightIssueKind::IncompatibleDependencyVersion,
                            mod_name: Some(m.display_name.clone()),
                            target: format!("{} {}", dep.id, set.format_human()),
                            detail: format!(
                                "已安装 {}，要求 {}",
                                concrete_versions.join(" / "),
                                range_raw
                            ),
                        });
                    }
                }
            }
        }

        // 3c. breaks / conflicts / incompatible 冲突声明
        for brk in &m.probe.breaks {
            let target_key = brk.id.trim().to_ascii_lowercase();
            if target_key.is_empty() || !all_present.contains(&target_key) {
                continue;
            }
            let Some(providers) = installed_versions.get(&target_key) else {
                continue;
            };
            let matches_range = match brk.range.as_deref() {
                None | Some("*") => true,
                Some(raw) => {
                    let is_maven = matches!(m.probe.loader.as_deref(), Some("forge" | "neoforge"));
                    let parsed = if is_maven {
                        VersionSet::parse_maven(raw)
                    } else {
                        VersionSet::parse_fabric(raw)
                    };
                    match parsed {
                        Some(set) => providers
                            .iter()
                            .filter_map(|(_, v)| v.as_deref())
                            .filter(|v| !v.contains("${"))
                            .any(|v| set.contains(v)),
                        None => true,
                    }
                }
            };
            if matches_range
                && mismatch_seen.insert((m.file.rel_path.clone(), format!("breaks:{target_key}")))
            {
                issues.push(PreflightIssue {
                    kind: PreflightIssueKind::MixinConflict,
                    mod_name: Some(m.display_name.clone()),
                    target: brk.id.clone(),
                    detail: format!("{} 声明与 {} 不兼容", m.display_name, brk.id),
                });
            }
        }
    }
}

fn check_mixin_and_renderer_conflicts(
    mods: &[ScannedMod],
    all_present: &HashSet<String>,
    has_optifabric: bool,
    issues: &mut Vec<PreflightIssue>,
) {
    let optifine_files: Vec<&str> = mods
        .iter()
        .filter(|m| {
            m.probe.is_optifine
                || m.mod_ids
                    .iter()
                    .any(|id| id.eq_ignore_ascii_case("optifine"))
        })
        .map(|m| m.file.rel_path.as_str())
        .collect();
    let has_optifine = !optifine_files.is_empty() || has_optifabric;
    let sodium_like = ["sodium", "embeddium", "rubidium", "iris", "oculus"]
        .iter()
        .any(|id| all_present.contains(*id));

    if has_optifine && sodium_like {
        let target = if has_optifabric {
            "OptiFabric + Sodium / Iris".to_owned()
        } else {
            "OptiFine + Sodium / Iris".to_owned()
        };
        let detail = if optifine_files.is_empty() {
            "OptiFine 与 Sodium/Embeddium/Iris 无法共存，会导致 Mixin 注入崩溃".to_owned()
        } else {
            format!(
                "OptiFine（{}）与 Sodium/Embeddium/Iris 渲染链冲突，请保留其一",
                optifine_files.join(", ")
            )
        };
        issues.push(PreflightIssue {
            kind: PreflightIssueKind::MixinConflict,
            mod_name: Some("OptiFine".to_owned()),
            target,
            detail,
        });
    }
}

/// 模组自带的 Mixin 运行时版本（顶层或 JiJ 内层）。外层 `None` 表示没自带。
fn bundled_mixin_runtime(probe: &JarProbe) -> Option<Option<&str>> {
    if probe.bundles_mixin_runtime {
        return Some(probe.mixin_runtime_version.as_deref());
    }
    probe
        .embedded_probes
        .iter()
        .find(|sub| sub.bundles_mixin_runtime)
        .map(|sub| sub.mixin_runtime_version.as_deref())
}

/// 类路径上的库（如 LiteLoader）自带 Mixin 运行时，而模组也自带了（通常更新的）Mixin：
/// LaunchWrapper 按类路径先解析到库里的旧实现，`MixinBootstrap` 单例被钉死，
/// 模组按 Java 8 编译的 mixin 类会被判 `Unsupported mixin class version` 静默丢弃。
///
/// 只提示不拦截：很多实例确实需要 LiteLoader 跑 LiteMod。
pub(super) fn check_classpath_mixin_runtime(
    mods: &[ScannedMod],
    classpath: &[ClasspathMixinRuntime],
) -> Vec<PreflightIssue> {
    let mut issues = Vec::new();
    for runtime in classpath {
        let affected: Vec<(&ScannedMod, Option<&str>)> = mods
            .iter()
            .filter_map(|m| bundled_mixin_runtime(&m.probe).map(|v| (m, v)))
            .filter(
                |(_, mod_version)| match (runtime.version.as_deref(), mod_version) {
                    // 两边版本都已知：只有模组的更新时才会因为旧版先到而出问题
                    (Some(cp), Some(mv)) => compare_mixin_versions(cp, mv).is_lt(),
                    _ => true,
                },
            )
            .collect();
        if affected.is_empty() {
            continue;
        }
        let runtime_label = match &runtime.version {
            Some(v) => format!("{} 自带的 Mixin {v}", runtime.label),
            None => format!("{} 自带的 Mixin", runtime.label),
        };
        let mods_text = affected
            .iter()
            .map(|(m, v)| match v {
                Some(v) => format!("{}（自带 Mixin {v}）", m.display_name),
                None => m.display_name.clone(),
            })
            .collect::<Vec<_>>()
            .join("、");
        // 两边版本都已知时，启动会自动把最新的 Mixin 运行时排到前面（见 `mixin_runtime`）
        let auto_fixed = runtime.version.is_some().then(|| {
            affected
                .iter()
                .filter(|(m, _)| !m.file.is_litemod)
                .filter_map(|(m, v)| v.map(|v| (m, v)))
                .max_by(|a, b| compare_mixin_versions(a.1, b.1))
        });
        let detail = match auto_fixed.flatten() {
            Some((winner, version)) => format!(
                "{runtime_label}会先于模组自带的 Mixin 加载，{} 个模组的 mixin 会因「Unsupported mixin class version」全部失效：{mods_text}。启动时 Lumi 会自动优先使用 {} 自带的 Mixin {version}（启动记录里会注明）；若 LiteMod 因此异常，或不需要 LiteMod，可移除 {}（{}）",
                affected.len(),
                winner.display_name,
                runtime.label,
                runtime.library,
            ),
            None => format!(
                "{runtime_label}会先被加载并占用 Mixin 运行时，{} 个模组的 mixin 可能因「Unsupported mixin class version」全部失效，但游戏照常进入主菜单：{mods_text}。如不需要 LiteMod，可移除 {}（{}）",
                affected.len(),
                runtime.label,
                runtime.library,
            ),
        };
        issues.push(PreflightIssue {
            kind: PreflightIssueKind::MixinConflict,
            mod_name: Some(runtime.label.clone()),
            target: format!("{runtime_label} ↔ 模组自带的 Mixin"),
            detail,
        });
    }
    issues
}

fn is_legacy_launchwrapper_mc(game_version: Option<&str>) -> bool {
    game_version.is_some_and(|gv| {
        ["1.6.", "1.7.", "1.8.", "1.9.", "1.10.", "1.11.", "1.12."]
            .iter()
            .any(|p| gv.starts_with(p))
            || matches!(gv, "1.8" | "1.9" | "1.10" | "1.11" | "1.12")
    })
}

/// 类名像是改渲染管线的 mixin（宁可误报，只用于提示）。
fn is_render_mixin_class(class: &str) -> bool {
    let lower = class.to_ascii_lowercase();
    let simple = lower.rsplit('.').next().unwrap_or(&lower);
    lower.contains(".renderer.")
        || [
            "render",
            "frustum",
            "tessellator",
            "culling",
            "blockmodel",
            "chunkcompile",
        ]
        .iter()
        .any(|k| simple.contains(k))
}

/// 1.8.9 / 1.12.2 等 LaunchWrapper 版本：OptiFine 会改 `RenderManager` / `WorldRenderer` /
/// `BlockModelRenderer`，与改同一批类的 Mixin 优化模组（EntityCulling 等）是经典冲突组合。
fn check_legacy_optifine_render_mixins(
    mods: &[ScannedMod],
    game_version: Option<&str>,
    issues: &mut Vec<PreflightIssue>,
) {
    if !is_legacy_launchwrapper_mc(game_version) {
        return;
    }
    let Some(optifine) = mods.iter().find(|m| m.probe.is_optifine) else {
        return;
    };
    let render_mods: Vec<&str> = mods
        .iter()
        .filter(|m| !m.probe.is_optifine)
        .filter(|m| {
            m.probe
                .mixin_classes
                .iter()
                .any(|c| is_render_mixin_class(c))
                || m.probe
                    .embedded_probes
                    .iter()
                    .any(|sub| sub.mixin_classes.iter().any(|c| is_render_mixin_class(c)))
        })
        .map(|m| m.display_name.as_str())
        .collect();
    if render_mods.is_empty() {
        return;
    }
    issues.push(PreflightIssue {
        kind: PreflightIssueKind::MixinConflict,
        mod_name: Some("OptiFine".to_owned()),
        target: format!("OptiFine + {}", render_mods.join("、")),
        detail: format!(
            "OptiFine（{}）会改写渲染相关的类，与这些带渲染 Mixin 的模组同时使用时在 {} 上容易出现渲染异常或崩溃；若出现问题请先移除其一排查",
            optifine.file.rel_path,
            game_version.unwrap_or("老版本"),
        ),
    });
}

fn is_fabric_api_submodule(id: &str) -> bool {
    id.starts_with("fabric-")
        && !matches!(
            id,
            "fabric-language-kotlin"
                | "fabric-language-scala"
                | "fabric-permissions-api"
                | "fabric-permissions-api-v0"
        )
}

fn is_builtin_id(id: &str) -> bool {
    matches!(
        id,
        "minecraft"
            | "java"
            | "fabric"
            | "fabricloader"
            | "fabric-loader"
            | "quilt_loader"
            | "quilt-loader"
            | "quilted_fabric_api"
            | "forge"
            | "neoforge"
            | "fml"
            | "javafml"
            | "lowcodefml"
            | "liteloader"
            | "mixinextras"
    )
}
