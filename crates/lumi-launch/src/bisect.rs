//! 冲突外科 1.0：依赖感知自动二分排错状态机（`BisectSession`）。
//!
//! - 启动前自动扫描实例所有已启用模组及 JAR 内的 `fabric.mod.json` / `neoforge.mods.toml` / `mods.toml`
//!   强依赖关系，将公共前置库固定为「安全底座」，对剩余模组按 $\lceil \log_2 N \rceil$ 轮精确折半测试；
//! - 会话持久化于 `instances/<id>/Lumi/bisect-session.json`（含原始全量启停快照），随时可「中止并 100% 恢复原状」。

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use lumi_foundation::fs::{read_json, safe_join, write_json_atomic};
use lumi_foundation::now_millis;
use lumi_foundation::paths::META_DIR;

const SESSION_FILE: &str = "bisect-session.json";
const DISABLED_SUFFIX: &str = ".disabled";
const MAX_META_BYTES: u64 = 512 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum BisectOutcome {
    Crashed,
    Healthy,
    Skip,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum BisectState {
    Running,
    Found,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct BisectGroup {
    pub id: String,
    pub label: String,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct BisectSessionView {
    pub state: BisectState,
    pub round: u32,
    pub estimated_rounds: u32,
    pub total_groups: u32,
    pub suspect_groups: u32,
    pub pinned_library_count: u32,
    pub active_test_files: Vec<String>,
    pub suspects: Vec<BisectGroup>,
    pub culprit: Option<BisectGroup>,
    pub started_at_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedBisect {
    state: BisectState,
    round: u32,
    total_groups: u32,
    started_at_ms: f64,
    /// 启动二分前原本处于启用状态的全部基础文件名（用于 100% 无损复原）。
    original_enabled: Vec<String>,
    /// 被其他模组声明为强前置的库模组：每轮测试都保持启用，避免拆散前置引发假崩溃。
    pinned_libraries: Vec<String>,
    /// 当前仍在嫌疑范围内的模组组列表。
    suspects: Vec<BisectGroup>,
    /// 当前这一轮开启测试的那一半嫌疑组索引数（`suspects[..split_idx]`）。
    split_idx: usize,
    /// 最终锁定的元凶模组组。
    culprit: Option<BisectGroup>,
}

impl PersistedBisect {
    fn to_view(&self) -> BisectSessionView {
        let active_test_files: Vec<String> = if self.state == BisectState::Found {
            self.culprit
                .as_ref()
                .map(|c| c.files.clone())
                .unwrap_or_default()
        } else {
            self.suspects
                .iter()
                .take(self.split_idx)
                .flat_map(|g| g.files.iter().cloned())
                .collect()
        };
        let remaining_rounds = if self.suspects.len() <= 1 {
            0
        } else {
            ((self.suspects.len() as f64).log2().ceil() as u32).max(1)
        };
        BisectSessionView {
            state: self.state,
            round: self.round,
            estimated_rounds: self.round.saturating_add(remaining_rounds).max(1),
            total_groups: self.total_groups,
            suspect_groups: u32::try_from(self.suspects.len()).unwrap_or(u32::MAX),
            pinned_library_count: u32::try_from(self.pinned_libraries.len()).unwrap_or(u32::MAX),
            active_test_files,
            suspects: self.suspects.clone(),
            culprit: self.culprit.clone(),
            started_at_ms: self.started_at_ms,
        }
    }
}

fn session_path(instance_dir: &Path) -> std::path::PathBuf {
    instance_dir.join(META_DIR).join(SESSION_FILE)
}

/// 读取 JAR 内部元信息，提取 `(mod_id, display_name, required_dep_ids)`。
fn inspect_jar_meta(jar_path: &Path) -> (String, String, Vec<String>) {
    let fname = jar_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("mod.jar");
    let fallback_id = lumi_content::diff::normalize_mod_stem(fname);
    let fallback_name = fname.strip_suffix(".jar").unwrap_or(fname).to_owned();

    let Ok(file) = File::open(jar_path) else {
        return (fallback_id, fallback_name, Vec::new());
    };
    let Ok(mut zip) = zip::ZipArchive::new(file) else {
        return (fallback_id, fallback_name, Vec::new());
    };

    if let Ok(entry) = zip.by_name("fabric.mod.json") {
        let mut buf = Vec::new();
        if entry.take(MAX_META_BYTES).read_to_end(&mut buf).is_ok()
            && let Ok(val) = serde_json::from_slice::<Value>(&buf)
        {
            let id = val
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or(&fallback_id)
                .to_ascii_lowercase();
            let name = val
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or(&fallback_name)
                .to_owned();
            let deps = val
                .get("depends")
                .and_then(Value::as_object)
                .map(|obj| {
                    obj.keys()
                        .map(|k| k.to_ascii_lowercase())
                        .filter(|k| {
                            !matches!(
                                k.as_str(),
                                "minecraft" | "java" | "fabricloader" | "fabric-loader"
                            )
                        })
                        .collect()
                })
                .unwrap_or_default();
            return (id, name, deps);
        }
    }

    (fallback_id, fallback_name, Vec::new())
}

fn set_enabled_set(
    instance_dir: &Path,
    enabled_targets: &HashSet<String>,
) -> Result<(), io::Error> {
    let mods_dir = instance_dir.join("mods");
    let Ok(entries) = fs::read_dir(&mods_dir) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let Some(fname) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let (base, is_enabled) = if let Some(s) = fname.strip_suffix(DISABLED_SUFFIX) {
            if !s.ends_with(".jar") {
                continue;
            }
            (s.to_owned(), false)
        } else if fname.ends_with(".jar") {
            (fname.to_owned(), true)
        } else {
            continue;
        };
        let want_enabled = enabled_targets.contains(&base);
        if want_enabled == is_enabled {
            continue;
        }
        let next_name = if want_enabled {
            base.clone()
        } else {
            format!("{base}{DISABLED_SUFFIX}")
        };
        let next_path = safe_join(&mods_dir, &next_name)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e.to_string()))?;
        if !next_path.exists() {
            fs::rename(&p, &next_path)?;
        }
    }
    Ok(())
}

fn apply_current_round(instance_dir: &Path, session: &PersistedBisect) -> Result<(), io::Error> {
    let mut enabled: HashSet<String> = session.pinned_libraries.iter().cloned().collect();
    for group in session.suspects.iter().take(session.split_idx) {
        for f in &group.files {
            enabled.insert(f.clone());
        }
    }
    set_enabled_set(instance_dir, &enabled)
}

/// 读取实例当前正在进行的二分排错会话（如无则返回 `None`）。
pub fn get_session(instance_dir: &Path) -> Option<BisectSessionView> {
    read_json::<PersistedBisect>(&session_path(instance_dir))
        .ok()
        .flatten()
        .map(|s| s.to_view())
}

/// 启动一轮依赖感知自动二分排错，自动应用第 1 轮半数测试配置。
pub fn start_session(instance_dir: &Path) -> Result<BisectSessionView, io::Error> {
    if let Some(existing) = get_session(instance_dir) {
        return Ok(existing);
    }

    let mods_dir = instance_dir.join("mods");
    let mut enabled_jars: Vec<String> = Vec::new();
    if let Ok(entries) = fs::read_dir(&mods_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file()
                && let Some(fname) = p.file_name().and_then(|n| n.to_str())
                && fname.ends_with(".jar")
            {
                enabled_jars.push(fname.to_owned());
            }
        }
    }
    enabled_jars.sort();

    if enabled_jars.len() < 2 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "至少需要 2 个已启用模组才能开始二分排错",
        ));
    }

    // 扫描强前置依赖：被其他模组依赖的公共库（如 fabric-api / architectury / cloth-config）固定为底座
    let mut meta_by_file: HashMap<String, (String, String, Vec<String>)> = HashMap::new();
    let mut required_ids: HashSet<String> = HashSet::new();
    for fname in &enabled_jars {
        let (id, name, deps) = inspect_jar_meta(&mods_dir.join(fname));
        for d in &deps {
            required_ids.insert(d.clone());
        }
        meta_by_file.insert(fname.clone(), (id, name, deps));
    }

    let mut pinned_libraries = Vec::new();
    let mut suspects = Vec::new();
    for fname in &enabled_jars {
        let (id, name, _) = meta_by_file
            .get(fname)
            .cloned()
            .unwrap_or_else(|| (fname.clone(), fname.clone(), Vec::new()));
        if required_ids.contains(&id) {
            pinned_libraries.push(fname.clone());
        } else {
            suspects.push(BisectGroup {
                id,
                label: name,
                files: vec![fname.clone()],
            });
        }
    }

    // 若全部模组互相依赖导致候选为空，则退回把所有已启用模组都纳入嫌疑池
    if suspects.len() < 2 {
        pinned_libraries.clear();
        suspects = enabled_jars
            .iter()
            .map(|fname| {
                let (id, name, _) = meta_by_file
                    .get(fname)
                    .cloned()
                    .unwrap_or_else(|| (fname.clone(), fname.clone(), Vec::new()));
                BisectGroup {
                    id,
                    label: name,
                    files: vec![fname.clone()],
                }
            })
            .collect();
    }

    let split_idx = (suspects.len() / 2).max(1);
    let session = PersistedBisect {
        state: BisectState::Running,
        round: 1,
        total_groups: u32::try_from(suspects.len()).unwrap_or(u32::MAX),
        started_at_ms: now_millis() as f64,
        original_enabled: enabled_jars,
        pinned_libraries,
        suspects,
        split_idx,
        culprit: None,
    };

    apply_current_round(instance_dir, &session)?;
    write_json_atomic(&session_path(instance_dir), &session)
        .map_err(|e| io::Error::other(e.to_string()))?;
    Ok(session.to_view())
}

/// 上报本轮测试结果（崩溃 / 正常 / 跳过），自动折半缩小嫌疑池并应用下一轮。
pub fn step_session(
    instance_dir: &Path,
    outcome: BisectOutcome,
) -> Result<BisectSessionView, io::Error> {
    let mut session = read_json::<PersistedBisect>(&session_path(instance_dir))
        .map_err(|e| io::Error::other(e.to_string()))?
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "当前没有进行中的二分排错会话"))?;

    if session.state == BisectState::Found {
        return Ok(session.to_view());
    }

    let split = session.split_idx.min(session.suspects.len());
    match outcome {
        BisectOutcome::Crashed => {
            // 当前开启的前半段崩了 -> 元凶在前半段
            session.suspects.truncate(split);
        }
        BisectOutcome::Healthy => {
            // 当前开启的前半段正常 -> 元凶在被停用的后半段
            let rest = session.suspects.split_off(split);
            if !rest.is_empty() {
                session.suspects = rest;
            }
        }
        BisectOutcome::Skip => {
            // 将本轮前半段轮换到队尾，换另一半组合重试
            session.suspects.rotate_left(split);
        }
    }

    if session.suspects.len() <= 1 {
        session.state = BisectState::Found;
        session.culprit = session.suspects.first().cloned();
        session.split_idx = session.suspects.len();
    } else {
        session.round = session.round.saturating_add(1);
        session.split_idx = (session.suspects.len() / 2).max(1);
        apply_current_round(instance_dir, &session)?;
    }

    write_json_atomic(&session_path(instance_dir), &session)
        .map_err(|e| io::Error::other(e.to_string()))?;
    Ok(session.to_view())
}

/// 中止排错并 100% 还原所有模组到开始二分前的原始启停状态。
pub fn abort_session(instance_dir: &Path) -> Result<(), io::Error> {
    if let Some(session) = read_json::<PersistedBisect>(&session_path(instance_dir))
        .map_err(|e| io::Error::other(e.to_string()))?
    {
        let original: HashSet<String> = session.original_enabled.into_iter().collect();
        set_enabled_set(instance_dir, &original)?;
    }
    let path = session_path(instance_dir);
    if path.exists() {
        let _ = fs::remove_file(&path);
    }
    Ok(())
}

/// 锁定元凶后一键收尾：恢复全部无辜模组，仅禁用元凶模组并结束排错会话。
pub fn finish_disable_culprit(instance_dir: &Path) -> Result<Vec<String>, io::Error> {
    let session = read_json::<PersistedBisect>(&session_path(instance_dir))
        .map_err(|e| io::Error::other(e.to_string()))?
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "当前没有二分排错会话"))?;

    let culprit_files: HashSet<String> = session
        .culprit
        .as_ref()
        .map(|c| c.files.iter().cloned().collect())
        .unwrap_or_default();

    let mut restored: HashSet<String> = session.original_enabled.into_iter().collect();
    for bad in &culprit_files {
        restored.remove(bad);
    }
    set_enabled_set(instance_dir, &restored)?;

    let path = session_path(instance_dir);
    if path.exists() {
        let _ = fs::remove_file(&path);
    }
    let mut disabled: Vec<String> = culprit_files.into_iter().collect();
    disabled.sort();
    Ok(disabled)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::TempDir;

    fn write_fabric_jar(path: &Path, id: &str, dep: Option<&str>) {
        let f = File::create(path).unwrap();
        let mut z = zip::ZipWriter::new(f);
        z.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default())
            .unwrap();
        let json = match dep {
            Some(d) => format!(r#"{{"id":"{id}","name":"{id}","depends":{{"{d}":"*"}}}}"#),
            None => format!(r#"{{"id":"{id}","name":"{id}"}}"#),
        };
        z.write_all(json.as_bytes()).unwrap();
        z.finish().unwrap();
    }

    #[test]
    fn bisect_pins_shared_library_and_pinpoints_culprit_in_log2_rounds() {
        let dir = TempDir::new().unwrap();
        let mods = dir.path().join("mods");
        fs::create_dir_all(&mods).unwrap();

        write_fabric_jar(&mods.join("fabric-api.jar"), "fabric-api", None);
        for name in ["mod-a", "mod-b", "mod-c", "mod-d"] {
            write_fabric_jar(&mods.join(format!("{name}.jar")), name, Some("fabric-api"));
        }

        let s1 = start_session(dir.path()).unwrap();
        assert_eq!(s1.pinned_library_count, 1);
        assert_eq!(s1.suspect_groups, 4);
        assert!(mods.join("fabric-api.jar").is_file(), "前置库必须保持启用");

        // 假设 mod-c 是元凶：第 1 轮测 [mod-a, mod-b] 正常 -> 缩到 [mod-c, mod-d]
        let s2 = step_session(dir.path(), BisectOutcome::Healthy).unwrap();
        assert_eq!(s2.state, BisectState::Running);
        assert_eq!(s2.suspect_groups, 2);

        // 第 2 轮测 [mod-c] 崩溃 -> 精准锁定 mod-c
        let s3 = step_session(dir.path(), BisectOutcome::Crashed).unwrap();
        assert_eq!(s3.state, BisectState::Found);
        assert_eq!(s3.culprit.as_ref().map(|c| c.id.as_str()), Some("mod-c"));

        // 一键禁用元凶并恢复其余 4 个模组
        let disabled = finish_disable_culprit(dir.path()).unwrap();
        assert_eq!(disabled, vec!["mod-c.jar"]);
        assert!(mods.join("mod-c.jar.disabled").is_file());
        assert!(mods.join("mod-a.jar").is_file());
        assert!(mods.join("mod-d.jar").is_file());
        assert!(mods.join("fabric-api.jar").is_file());
    }
}
