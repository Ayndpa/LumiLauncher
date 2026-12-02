//! 光影与资源包兼容性透视（零新依赖离线审计）：
//!
//! - 检查资源包 `pack.mcmeta` 的 `pack_format` / `supported_formats` 是否匹配当前实例游戏版本；
//! - 按 `options.txt` 启用顺序计算精确的 `assets/` 纹理/模型/语言覆盖冲突链；
//! - 扫描 `shaderpacks/` 与已启用模组，提前预警 OptiFine / Iris / Sodium 渲染链冲突或缺失前置。

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_MCMETA_BYTES: u64 = 512 * 1024;
const MAX_OPTIONS_BYTES: u64 = 4 * 1024 * 1024;
const MAX_PACK_ENTRIES: usize = 20_000;
const MAX_CONFLICTS_RETURNED: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PackAuditItem {
    pub file_name: String,
    pub kind: String,
    pub enabled: bool,
    pub pack_format: Option<u32>,
    /// `compatible` | `mismatch` | `unknown`
    pub format_status: String,
    pub description: Option<String>,
    pub asset_count: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PackOverrideConflict {
    pub asset_path: String,
    pub winner: String,
    pub shadowed: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ShaderChainAdvice {
    /// `info` | `warning` | `danger`
    pub severity: String,
    pub title: String,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PackAuditReport {
    pub game_version: Option<String>,
    pub expected_pack_format: Option<u32>,
    pub resource_packs: Vec<PackAuditItem>,
    pub shader_packs: Vec<PackAuditItem>,
    pub override_conflicts: Vec<PackOverrideConflict>,
    pub shader_advice: Vec<ShaderChainAdvice>,
}

/// 常见 MC Java 版对应的资源包 `pack_format` 基准值。
pub fn expected_resource_pack_format(game_version: &str) -> Option<u32> {
    let v = game_version.trim();
    if v.starts_with("26.")
        || v.starts_with("1.21.5")
        || v.starts_with("1.21.6")
        || v.starts_with("1.21.7")
    {
        Some(55)
    } else if v.starts_with("1.21.4") {
        Some(46)
    } else if v.starts_with("1.21.2") || v.starts_with("1.21.3") {
        Some(42)
    } else if v.starts_with("1.21") {
        Some(34)
    } else if v.starts_with("1.20.5") || v.starts_with("1.20.6") {
        Some(32)
    } else if v.starts_with("1.20.3") || v.starts_with("1.20.4") {
        Some(22)
    } else if v.starts_with("1.20.2") {
        Some(18)
    } else if v.starts_with("1.20") {
        Some(15)
    } else if v.starts_with("1.19.4") {
        Some(13)
    } else if v.starts_with("1.19.3") {
        Some(12)
    } else if v.starts_with("1.19") {
        Some(9)
    } else if v.starts_with("1.18") {
        Some(8)
    } else if v.starts_with("1.17") {
        Some(7)
    } else if v.starts_with("1.16") {
        Some(6)
    } else if v.starts_with("1.15") {
        Some(5)
    } else if v.starts_with("1.13") || v.starts_with("1.14") {
        Some(4)
    } else if v.starts_with("1.11") || v.starts_with("1.12") {
        Some(3)
    } else {
        None
    }
}

fn parse_enabled_resource_packs(instance_dir: &Path) -> Vec<String> {
    let options = instance_dir.join("options.txt");
    let Ok(file) = File::open(&options) else {
        return Vec::new();
    };
    let mut text = String::new();
    if file
        .take(MAX_OPTIONS_BYTES)
        .read_to_string(&mut text)
        .is_err()
    {
        return Vec::new();
    }
    for line in text.lines() {
        if let Some(rest) = line.trim().strip_prefix("resourcePacks:")
            && let Ok(list) = serde_json::from_str::<Vec<String>>(rest)
        {
            return list
                .into_iter()
                .filter_map(|item| item.strip_prefix("file/").map(str::to_owned))
                .collect();
        }
    }
    Vec::new()
}

fn parse_mcmeta(bytes: &[u8]) -> (Option<u32>, Option<(u32, u32)>, Option<String>) {
    let Ok(val) = serde_json::from_slice::<Value>(bytes) else {
        return (None, None, None);
    };
    let Some(pack) = val.get("pack") else {
        return (None, None, None);
    };
    let fmt = pack
        .get("pack_format")
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok());

    let range = if let Some(sf) = pack.get("supported_formats") {
        if let Some(arr) = sf.as_array()
            && arr.len() >= 2
        {
            let lo = arr[0].as_u64().and_then(|n| u32::try_from(n).ok());
            let hi = arr[1].as_u64().and_then(|n| u32::try_from(n).ok());
            lo.zip(hi)
        } else if let Some(obj) = sf.as_object() {
            let lo = obj
                .get("min_inclusive")
                .and_then(Value::as_u64)
                .and_then(|n| u32::try_from(n).ok());
            let hi = obj
                .get("max_inclusive")
                .and_then(Value::as_u64)
                .and_then(|n| u32::try_from(n).ok());
            lo.zip(hi)
        } else {
            None
        }
    } else {
        None
    };

    let desc = pack.get("description").and_then(|d| {
        d.as_str()
            .map(str::to_owned)
            .or_else(|| d.get("text").and_then(Value::as_str).map(str::to_owned))
    });
    (fmt, range, desc)
}

fn format_status(expected: Option<u32>, fmt: Option<u32>, range: Option<(u32, u32)>) -> String {
    let Some(exp) = expected else {
        return "unknown".to_owned();
    };
    if let Some((lo, hi)) = range {
        return if exp >= lo && exp <= hi {
            "compatible".to_owned()
        } else {
            "mismatch".to_owned()
        };
    }
    match fmt {
        Some(f) if f == exp => "compatible".to_owned(),
        Some(_) => "mismatch".to_owned(),
        None => "unknown".to_owned(),
    }
}

type InspectedPack = (Option<u32>, Option<(u32, u32)>, Option<String>, Vec<String>);

fn inspect_resource_pack(path: &Path) -> InspectedPack {
    let mut assets = Vec::new();
    if path.is_file() {
        let Ok(file) = File::open(path) else {
            return (None, None, None, assets);
        };
        let Ok(mut zip) = zip::ZipArchive::new(file) else {
            return (None, None, None, assets);
        };
        let mut mcmeta = (None, None, None);
        if let Ok(entry) = zip.by_name("pack.mcmeta") {
            let mut buf = Vec::new();
            if entry.take(MAX_MCMETA_BYTES).read_to_end(&mut buf).is_ok() {
                mcmeta = parse_mcmeta(&buf);
            }
        }
        for i in 0..zip.len().min(MAX_PACK_ENTRIES) {
            if let Ok(entry) = zip.by_index(i)
                && !entry.is_dir()
                && let Ok(name) = entry.name()
                && name.starts_with("assets/")
            {
                assets.push(name.into_owned());
            }
        }
        return (mcmeta.0, mcmeta.1, mcmeta.2, assets);
    }

    if path.is_dir() {
        let mcmeta = fs::read(path.join("pack.mcmeta"))
            .ok()
            .map(|b| parse_mcmeta(&b))
            .unwrap_or((None, None, None));
        let assets_root = path.join("assets");
        if assets_root.is_dir() {
            collect_dir_assets(&assets_root, path, &mut assets);
        }
        return (mcmeta.0, mcmeta.1, mcmeta.2, assets);
    }

    (None, None, None, assets)
}

fn collect_dir_assets(dir: &Path, pack_root: &Path, out: &mut Vec<String>) {
    if out.len() >= MAX_PACK_ENTRIES {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= MAX_PACK_ENTRIES {
            break;
        }
        let p = entry.path();
        if p.is_dir() {
            collect_dir_assets(&p, pack_root, out);
        } else if let Ok(rel) = p.strip_prefix(pack_root) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
}

fn audit_shader_chain(instance_dir: &Path, shader_count: usize) -> Vec<ShaderChainAdvice> {
    let mut advice = Vec::new();
    let mut has_iris_or_oculus = false;
    let mut has_sodium_or_embeddium = false;
    let mut has_optifine = false;

    if let Ok(entries) = fs::read_dir(instance_dir.join("mods")) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if !name.ends_with(".jar") {
                continue;
            }
            if name.contains("iris") || name.contains("oculus") {
                has_iris_or_oculus = true;
            }
            if name.contains("sodium") || name.contains("embeddium") || name.contains("rubidium") {
                has_sodium_or_embeddium = true;
            }
            if name.contains("optifine") || name.contains("optifabric") {
                has_optifine = true;
            }
        }
    }

    if has_optifine && (has_sodium_or_embeddium || has_iris_or_oculus) {
        advice.push(ShaderChainAdvice {
            severity: "danger".to_owned(),
            title: "检测到 OptiFine 与 Sodium / Iris 渲染引擎冲突".to_owned(),
            detail: "OptiFine 与 Sodium / Embeddium / Iris 无法共存，会导致启动直接崩溃或花屏。建议保留 Sodium + Iris（或 Embeddium + Oculus）并禁用 OptiFine。".to_owned(),
        });
    }
    if shader_count > 0 && !has_iris_or_oculus && !has_optifine {
        advice.push(ShaderChainAdvice {
            severity: "warning".to_owned(),
            title: "已安装光影包，但缺少光影加载前置".to_owned(),
            detail: format!("当前实例包含 {shader_count} 个光影包，但 mods/ 中未检测到 Iris 或 Oculus，进游戏后将无法开启光影。"),
        });
    }
    if has_iris_or_oculus && !has_sodium_or_embeddium {
        advice.push(ShaderChainAdvice {
            severity: "warning".to_owned(),
            title: "缺少对应的渲染加速前置（Sodium / Embeddium）".to_owned(),
            detail:
                "检测到 Iris / Oculus 但未发现 Sodium / Embeddium，高版本下可能触发启动缺前置报错。"
                    .to_owned(),
        });
    }
    if advice.is_empty() && shader_count > 0 {
        advice.push(ShaderChainAdvice {
            severity: "info".to_owned(),
            title: "光影渲染前置链状态正常".to_owned(),
            detail: "未发现渲染引擎冲突，可放心切换与调试光影。".to_owned(),
        });
    }

    advice
}

/// 离线透视实例的资源包版本匹配度、纹理覆盖冲突与光影渲染链状态。
pub fn audit_packs(
    instance_dir: &Path,
    game_version: Option<&str>,
) -> Result<PackAuditReport, io::Error> {
    let expected = game_version.and_then(expected_resource_pack_format);
    let enabled_order = parse_enabled_resource_packs(instance_dir);
    let enabled_set: HashSet<&str> = enabled_order.iter().map(String::as_str).collect();

    let mut resource_packs = Vec::new();
    let mut pack_assets_by_name: HashMap<String, Vec<String>> = HashMap::new();

    if let Ok(entries) = fs::read_dir(instance_dir.join("resourcepacks")) {
        for entry in entries.flatten() {
            let path = entry.path();
            let fname = entry.file_name().to_string_lossy().into_owned();
            if fname.starts_with('.') {
                continue;
            }
            let (fmt, range, desc, assets) = inspect_resource_pack(&path);
            let enabled = enabled_set.contains(fname.as_str());
            let count = u32::try_from(assets.len()).unwrap_or(u32::MAX);
            if enabled {
                pack_assets_by_name.insert(fname.clone(), assets);
            }
            resource_packs.push(PackAuditItem {
                file_name: fname,
                kind: "resourcepack".to_owned(),
                enabled,
                pack_format: fmt,
                format_status: format_status(expected, fmt, range),
                description: desc,
                asset_count: count,
            });
        }
    }

    // Minecraft options.txt 中 resourcePacks 数组越靠后优先级越高（覆盖前面的包）
    let mut asset_owners: HashMap<String, Vec<String>> = HashMap::new();
    for pack_name in &enabled_order {
        if let Some(assets) = pack_assets_by_name.get(pack_name) {
            for asset in assets {
                asset_owners
                    .entry(asset.clone())
                    .or_default()
                    .push(pack_name.clone());
            }
        }
    }

    let mut override_conflicts: Vec<PackOverrideConflict> = asset_owners
        .into_iter()
        .filter(|(_, owners)| owners.len() > 1)
        .map(|(asset_path, mut owners)| {
            let winner = owners.pop().unwrap_or_default();
            owners.reverse();
            PackOverrideConflict {
                asset_path,
                winner,
                shadowed: owners,
            }
        })
        .collect();
    override_conflicts.sort_by(|a, b| {
        b.shadowed
            .len()
            .cmp(&a.shadowed.len())
            .then_with(|| a.asset_path.cmp(&b.asset_path))
    });
    override_conflicts.truncate(MAX_CONFLICTS_RETURNED);

    let mut shader_packs = Vec::new();
    if let Ok(entries) = fs::read_dir(instance_dir.join("shaderpacks")) {
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().into_owned();
            if fname.starts_with('.') || fname.ends_with(".txt") {
                continue;
            }
            shader_packs.push(PackAuditItem {
                file_name: fname,
                kind: "shaderpack".to_owned(),
                enabled: true,
                pack_format: None,
                format_status: "unknown".to_owned(),
                description: None,
                asset_count: 0,
            });
        }
    }

    let shader_advice = audit_shader_chain(instance_dir, shader_packs.len());

    resource_packs.sort_by(|a, b| {
        b.enabled
            .cmp(&a.enabled)
            .then_with(|| a.file_name.cmp(&b.file_name))
    });

    Ok(PackAuditReport {
        game_version: game_version.map(str::to_owned),
        expected_pack_format: expected,
        resource_packs,
        shader_packs,
        override_conflicts,
        shader_advice,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::TempDir;

    fn make_pack_zip(path: &Path, fmt: u32, files: &[&str]) {
        let f = File::create(path).unwrap();
        let mut z = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        z.start_file("pack.mcmeta", opts).unwrap();
        z.write_all(
            format!(r#"{{"pack":{{"pack_format":{fmt},"description":"demo"}}}}"#).as_bytes(),
        )
        .unwrap();
        for name in files {
            z.start_file(*name, opts).unwrap();
            z.write_all(b"png").unwrap();
        }
        z.finish().unwrap();
    }

    #[test]
    fn detects_override_conflicts_format_mismatch_and_optifine_clash() {
        let dir = TempDir::new().unwrap();
        let rp = dir.path().join("resourcepacks");
        let sp = dir.path().join("shaderpacks");
        let mods = dir.path().join("mods");
        fs::create_dir_all(&rp).unwrap();
        fs::create_dir_all(&sp).unwrap();
        fs::create_dir_all(&mods).unwrap();

        make_pack_zip(
            &rp.join("base.zip"),
            15,
            &["assets/minecraft/textures/block/stone.png"],
        );
        make_pack_zip(
            &rp.join("top.zip"),
            34,
            &["assets/minecraft/textures/block/stone.png"],
        );
        fs::write(
            dir.path().join("options.txt"),
            "resourcePacks:[\"vanilla\",\"file/base.zip\",\"file/top.zip\"]\n",
        )
        .unwrap();
        fs::write(sp.join("Complementary.zip"), b"shader").unwrap();
        fs::write(mods.join("sodium-0.6.jar"), b"jar").unwrap();
        fs::write(mods.join("OptiFine_1.21.jar"), b"jar").unwrap();

        let report = audit_packs(dir.path(), Some("1.21.1")).unwrap();
        assert_eq!(report.expected_pack_format, Some(34));
        assert_eq!(report.override_conflicts.len(), 1);
        assert_eq!(report.override_conflicts[0].winner, "top.zip");
        assert_eq!(report.override_conflicts[0].shadowed, vec!["base.zip"]);
        assert!(report.shader_advice.iter().any(|a| a.severity == "danger"));
    }
}
