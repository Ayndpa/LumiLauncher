//! 改动历史模型、Iris 光影配置、options.txt 资源包列表与激活状态同步。

use super::*;

// ---------- 改动历史 ----------

pub(super) const HISTORY_FILE: &str = "history.json";
/// 最多保留多少条改动历史（仓库里的文件不会因此被删）
pub(super) const MAX_HISTORY: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum HistoryAction {
    Install,
    Update,
    Remove,
    /// 一键回到快照的状态（崩溃后「回到改动前」）
    Restore,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct HistoryEntry {
    pub(super) id: String,
    pub(super) at: f64,
    pub(super) action: HistoryAction,
    pub(super) summary: String,
    pub(super) changes: Vec<Change>,
    pub(super) rolled_back: bool,
}

/// 一个文件的变化：`removed` 是改动前在的，`added` 是改动后新来的
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Change {
    pub(super) kind: ContentKind,
    pub(super) removed: Option<FileRef>,
    pub(super) added: Option<FileRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FileRef {
    pub(super) file_name: String,
    pub(super) sha1: String,
    /// 模组是不是停用状态（磁盘上带 `.disabled`）
    pub(super) disabled: bool,
    /// 当时是否在用（光影是当前光影、材质包在列表里）
    pub(super) enabled: bool,
    pub(super) record: Option<Record>,
}

/// 给界面看的历史条目
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct HistoryView {
    pub id: String,
    pub at: f64,
    pub action: HistoryAction,
    pub summary: String,
    /// 涉及几个文件
    pub count: u32,
    pub rolled_back: bool,
}

pub(super) fn summarize(verb: &str, changes: &[Change]) -> String {
    let first = changes
        .first()
        .and_then(|c| c.added.as_ref().or(c.removed.as_ref()))
        .map(|f| {
            f.record
                .as_ref()
                .map_or_else(|| display_name(&f.file_name), |r| r.title.clone())
        })
        .unwrap_or_default();
    match changes.len() {
        0 | 1 => format!("{verb} {first}"),
        n => format!("{verb} {first} 等 {n} 项"),
    }
}

/// 文件名 → 好看一点的显示名：去掉扩展名
pub(super) fn display_name(file_name: &str) -> String {
    let (base, _) = super::mod_scan::strip_disabled_suffix(file_name);
    let stem = base
        .strip_suffix(".jar")
        .or_else(|| base.strip_suffix(".litemod"))
        .or_else(|| base.strip_suffix(".zip"))
        .unwrap_or(base);
    stem.to_owned()
}

// ---------- 光影：Iris 的设置文件 config/iris.properties ----------

pub(super) fn iris_config(dir: &Path) -> PathBuf {
    dir.join("config").join("iris.properties")
}

pub(super) fn current_shader(dir: &Path) -> Option<String> {
    let text = std::fs::read_to_string(iris_config(dir)).ok()?;
    let value = |key: &str| {
        text.lines()
            .filter_map(|l| l.split_once('='))
            .find(|(k, _)| k.trim() == key)
            .map(|(_, v)| v.trim().to_owned())
    };
    if value("enableShaders").as_deref() == Some("false") {
        return None;
    }
    value("shaderPack")
        .map(|v| {
            v.replace("\\:", ":")
                .replace("\\=", "=")
                .replace("\\\\", "\\")
        })
        .filter(|v| !v.is_empty())
}

/// Iris 设置文件在实例里的相对路径（改动日志用）
pub(super) const IRIS_REL: &str = "config/iris.properties";

pub(super) fn set_shader(dir: &Path, pack: Option<&str>) -> Result<(), ContentError> {
    let path = iris_config(dir);
    let text = read_text(&path)?.unwrap_or_default();
    write_atomic(&path, shader_text(&text, pack).as_bytes())?;
    Ok(())
}

/// 把「用哪个光影」写进 Iris 设置的文本里，其他行原样保留
pub(super) fn shader_text(text: &str, pack: Option<&str>) -> String {
    let mut updates = vec![("enableShaders", pack.is_some().to_string())];
    if let Some(pack) = pack {
        updates.push(("shaderPack", pack.to_owned()));
    }
    set_properties(text, &updates)
}

/// 改 `.properties` 文件里的几个键，其他行原样保留
pub(super) fn set_properties(text: &str, updates: &[(&str, String)]) -> String {
    let mut done = vec![false; updates.len()];
    let mut lines: Vec<String> = text
        .lines()
        .map(|line| {
            let key = line.split_once('=').map(|(k, _)| k.trim());
            match updates.iter().position(|(k, _)| Some(*k) == key) {
                Some(i) => {
                    done[i] = true;
                    format!("{}={}", updates[i].0, escape_property(&updates[i].1))
                }
                None => line.to_owned(),
            }
        })
        .collect();
    for (i, (key, value)) in updates.iter().enumerate() {
        if !done[i] {
            lines.push(format!("{key}={}", escape_property(value)));
        }
    }
    let mut out = lines.join("\n");
    out.push('\n');
    out
}

/// `.properties` 里 `\`、`=`、`:` 要转义；Iris 读文件名时会还原
pub(super) fn escape_property(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('=', "\\=")
        .replace(':', "\\:")
}

// ---------- 材质包：options.txt 的 resourcePacks 列表 ----------

pub(super) const OPTIONS_KEY: &str = "resourcePacks";

pub(super) fn enabled_resource_packs(dir: &Path) -> Vec<String> {
    let text = std::fs::read_to_string(dir.join("options.txt")).unwrap_or_default();
    text.lines()
        .find_map(|l| l.strip_prefix(&format!("{OPTIONS_KEY}:")))
        .and_then(|v| serde_json::from_str::<Vec<String>>(v).ok())
        .unwrap_or_default()
}

pub(super) fn set_resource_pack(
    dir: &Path,
    file_name: &str,
    enabled: bool,
) -> Result<(), ContentError> {
    let mut packs = enabled_resource_packs(dir);
    if packs.is_empty() {
        packs.push("vanilla".to_owned());
    }
    let entry = format!("file/{file_name}");
    packs.retain(|p| p != &entry);
    if enabled {
        // 列表越靠后优先级越高：放到最后，盖过其他材质
        packs.push(entry);
    }
    write_resource_packs(dir, &packs)
}

/// 把 `options.txt` 里的材质包列表整个换掉，其他行原样保留
pub(super) fn write_resource_packs(dir: &Path, packs: &[String]) -> Result<(), ContentError> {
    let path = dir.join("options.txt");
    let text = read_text(&path)?.unwrap_or_default();
    write_atomic(&path, resource_packs_text(&text, packs)?.as_bytes())?;
    Ok(())
}

pub(super) fn resource_packs_text(text: &str, packs: &[String]) -> Result<String, ContentError> {
    let value = serde_json::to_string(packs).map_err(|e| ContentError::Api(e.to_string()))?;
    let mut found = false;
    let mut lines: Vec<String> = text
        .lines()
        .map(|line| {
            if line.starts_with(&format!("{OPTIONS_KEY}:")) {
                found = true;
                format!("{OPTIONS_KEY}:{value}")
            } else {
                line.to_owned()
            }
        })
        .collect();
    if !found {
        lines.push(format!("{OPTIONS_KEY}:{value}"));
    }
    let mut out = lines.join("\n");
    out.push('\n');
    Ok(out)
}

// ---------- 一次改动里的「用哪个光影、哪些材质包」 ----------

/// 光影和材质包现在用哪个：一次改动里先在内存里改，最后各写一次（写文件也是改动日志里的一步）
pub(super) struct Active {
    pub(super) shader: Option<String>,
    pub(super) shader_was: Option<String>,
    pub(super) packs: Vec<String>,
    pub(super) packs_were: Vec<String>,
}

impl Active {
    pub(super) fn load(dir: &Path) -> Self {
        let shader = current_shader(dir);
        let packs = enabled_resource_packs(dir);
        Self {
            shader_was: shader.clone(),
            shader,
            packs_were: packs.clone(),
            packs,
        }
    }

    pub(super) fn is_enabled(&self, kind: ContentKind, file_name: &str, disabled: bool) -> bool {
        match kind {
            ContentKind::Mod => !disabled,
            ContentKind::Shader => self.shader.as_deref() == Some(file_name),
            ContentKind::ResourcePack => self.packs.contains(&format!("file/{file_name}")),
        }
    }

    /// 打开 / 关掉（模组不在这里管，模组靠改名）
    pub(super) fn set(&mut self, kind: ContentKind, file_name: &str, enabled: bool) {
        match kind {
            ContentKind::Mod => {}
            ContentKind::Shader if enabled => self.shader = Some(file_name.to_owned()),
            ContentKind::Shader => {
                if self.shader.as_deref() == Some(file_name) {
                    self.shader = None;
                }
            }
            ContentKind::ResourcePack => {
                let entry = format!("file/{file_name}");
                self.packs.retain(|p| p != &entry);
                if enabled {
                    if self.packs.is_empty() {
                        self.packs.push("vanilla".to_owned());
                    }
                    // 列表越靠后优先级越高：放到最后，盖过其他材质
                    self.packs.push(entry);
                }
            }
        }
    }

    /// 换成新版本的文件：还是原来那个位置（以前材质包更新后会跑到列表最后）
    pub(super) fn replace(&mut self, kind: ContentKind, old: &str, new: &str) {
        match kind {
            ContentKind::Shader if self.shader.as_deref() == Some(old) => {
                self.shader = Some(new.to_owned());
            }
            ContentKind::ResourcePack => {
                let old = format!("file/{old}");
                if let Some(slot) = self.packs.iter_mut().find(|p| **p == old) {
                    *slot = format!("file/{new}");
                }
            }
            _ => {}
        }
    }

    /// 改过的写进计划
    pub(super) fn plan(&self, plan: &mut Plan, dir: &Path) -> Result<(), ContentError> {
        if self.shader != self.shader_was {
            let text = read_text(&iris_config(dir))?.unwrap_or_default();
            plan.write(
                IRIS_REL.to_owned(),
                shader_text(&text, self.shader.as_deref()).into_bytes(),
            );
        }
        if self.packs != self.packs_were {
            let text = read_text(&dir.join("options.txt"))?.unwrap_or_default();
            plan.write(
                "options.txt".to_owned(),
                resource_packs_text(&text, &self.packs)?.into_bytes(),
            );
        }
        Ok(())
    }
}

pub(super) fn cf_known_or_unknown_empty(
    modrinth_count: usize,
    checked: u32,
    cf_failed: bool,
) -> bool {
    modrinth_count > 0 && checked == 0 && !cf_failed
}

/// 将 CurseForge 查到的最新兼容文件合并进更新检查结果（单独提纯，便于不联网的单元测试）。
pub(super) fn apply_curseforge_updates(
    kind: ContentKind,
    candidates: &[(&Scanned, &str, u32)],
    records: &Records,
    items: &[ContentItem],
    latest_cf: &HashMap<u32, (curseforge::File, Option<String>)>,
    on_modrinth: &HashSet<String>,
    result: &mut UpdateCheckResult,
) {
    for &(scanned, sha1, mod_id) in candidates {
        let Some((file, website)) = latest_cf.get(&mod_id) else {
            continue;
        };
        let Some(new_sha1) = file.sha1() else {
            tracing::warn!(file_id = file.id, "CurseForge 更新结果缺少有效 SHA-1");
            continue;
        };
        let record = records.get(&record_key(kind, &scanned.file_name));
        let same_version_id = record
            .filter(|r| r.source == ContentSource::CurseForge)
            .is_some_and(|r| r.version_id == file.id.to_string());
        let current = same_version_id || new_sha1.eq_ignore_ascii_case(sha1);
        result.checked += 1;
        result.unchecked = result.unchecked.saturating_sub(1);
        if current {
            result.compatible_files.push(scanned.file_name.clone());
            continue;
        }
        let delivery = if file.usable_download_url().is_some() {
            Delivery::Direct
        } else if on_modrinth.contains(&new_sha1) {
            Delivery::Modrinth
        } else {
            Delivery::Manual
        };
        let page_url = (delivery == Delivery::Manual)
            .then(|| curseforge::download_page(website.as_deref(), file.id))
            .flatten();
        let item = items.iter().find(|i| i.file_name == scanned.file_name);
        let version_number = if file.display_name.trim().is_empty() {
            file.file_name.clone()
        } else {
            file.display_name.clone()
        };
        result.updates.push(UpdateInfo {
            kind,
            file_name: scanned.file_name.clone(),
            title: item.map_or_else(|| display_name(&scanned.file_name), |i| i.title.clone()),
            current_version: item.and_then(|i| i.version_number.clone()),
            version_id: file.id.to_string(),
            version_number,
            source: ContentSource::CurseForge,
            project_id: Some(mod_id.to_string()),
            delivery,
            page_url,
        });
    }
}
