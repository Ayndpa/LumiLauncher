//! 双哈希 CAS v2 内容仓库（`BLAKE3` 主键 + `SHA-1`/`SHA-256` 映射 + 惰性 v1 兼容 + 三级安全物化 + 在线 GC）。
//!
//! - 外部下载先验官方 `SHA-1`/`SHA-256`，内部单遍流式同时计算 `BLAKE3` + `SHA-1` + `SHA-256`；
//! - 不可变制品通过 `lumi_platform::cow::materialize_immutable` 物化（优先 CoW Reflink → 只读硬链接 → 独立原子复制）；
//! - 惰性兼容 `v0.7.x` 旧 `.mcl-store/objects/<2>/<sha1>`，首次升级零全盘重算哈希卡顿；
//! - 在线 Mark-and-Sweep GC 强制遵守 10 分钟宽限租约与活跃实例保护，绝不误删运行中资产。

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use sha1::Sha1;
use sha2::{Digest, Sha256};
use thiserror::Error;

use lumi_foundation::fs::{remove_with_win_retry_sync, rename_with_win_retry_sync};
use lumi_foundation::hex::to_hex;
use lumi_foundation::now_millis;
use lumi_foundation::paths::STORE_DIR;
use lumi_platform::cow::{
    MaterializeMode, materialize_immutable, materialize_mutable, set_readonly,
};

use crate::db::{CasObjectRow, CatalogDb, CatalogError};

const V2_DIR: &str = "v2";
const OBJECTS_DIR: &str = "objects";

#[derive(Debug, Error)]
pub enum CasError {
    #[error("CAS 磁盘错误：{0}")]
    Io(#[from] io::Error),
    #[error("CAS 数据库错误：{0}")]
    Db(#[from] CatalogError),
    #[error("CAS SQLite 错误：{0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("文件哈希校验失败（算法 {algo}，预期 {expected}，实际 {actual}）")]
    HashMismatch {
        algo: &'static str,
        expected: String,
        actual: String,
    },
    #[error("CAS 对象不存在：{0}")]
    NotFound(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CasObjectMeta {
    pub blake3: String,
    pub sha1: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CasGcReport {
    pub scanned: usize,
    pub deleted: usize,
    pub reclaimed_bytes: u64,
    pub kept_referenced: usize,
    pub kept_within_grace: usize,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, serde::Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct CasStats {
    pub object_count: u32,
    pub total_bytes: f64,
    pub referenced_objects: u32,
    pub unreferenced_bytes: f64,
}

/// 单遍流式同时计算 `BLAKE3` + `SHA-1` + `SHA-256` 与字节数（零重复读盘）。
pub fn hash_file_multi(path: &Path) -> io::Result<CasObjectMeta> {
    let mut file = File::open(path)?;
    let mut b3 = blake3::Hasher::new();
    let mut s1 = Sha1::new();
    let mut s256 = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut size = 0u64;

    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        b3.update(chunk);
        s1.update(chunk);
        s256.update(chunk);
        size += n as u64;
    }

    Ok(CasObjectMeta {
        blake3: b3.finalize().to_hex().to_string(),
        sha1: to_hex(&s1.finalize()),
        sha256: to_hex(&s256.finalize()),
        size,
    })
}

pub struct CasStore {
    game_root: PathBuf,
    db: Arc<CatalogDb>,
}

impl CasStore {
    pub fn new(game_root: impl Into<PathBuf>, db: Arc<CatalogDb>) -> Self {
        Self {
            game_root: game_root.into(),
            db,
        }
    }

    pub fn v2_objects_root(&self) -> PathBuf {
        self.game_root
            .join(STORE_DIR)
            .join(V2_DIR)
            .join(OBJECTS_DIR)
    }

    pub fn v1_objects_root(&self) -> PathBuf {
        self.game_root.join(STORE_DIR).join(OBJECTS_DIR)
    }

    pub fn object_path(&self, blake3_hex: &str) -> Result<PathBuf, CasError> {
        if blake3_hex.len() != 64 || !blake3_hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(CasError::NotFound(blake3_hex.to_owned()));
        }
        let hex = blake3_hex.to_ascii_lowercase();
        Ok(self.v2_objects_root().join(&hex[..2]).join(hex))
    }

    /// 校验并收录一个文件至 CAS v2 仓库（若对象已存在则直接刷新时间戳与索引，零重复拷贝）。
    pub fn ingest_file(
        &self,
        source: &Path,
        expected_sha1: Option<&str>,
        expected_sha256: Option<&str>,
    ) -> Result<CasObjectMeta, CasError> {
        let meta = hash_file_multi(source)?;

        if let Some(exp) = expected_sha1
            && !meta.sha1.eq_ignore_ascii_case(exp.trim())
        {
            return Err(CasError::HashMismatch {
                algo: "SHA-1",
                expected: exp.to_ascii_lowercase(),
                actual: meta.sha1,
            });
        }
        if let Some(exp) = expected_sha256
            && !meta.sha256.eq_ignore_ascii_case(exp.trim())
        {
            return Err(CasError::HashMismatch {
                algo: "SHA-256",
                expected: exp.to_ascii_lowercase(),
                actual: meta.sha256,
            });
        }

        let target = self.object_path(&meta.blake3)?;
        if !target.is_file() {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            let tmp = target.with_extension("lumi-cas-tmp");
            fs::copy(source, &tmp)?;
            let _ = set_readonly(&tmp, true);
            if let Err(err) = rename_with_win_retry_sync(&tmp, &target) {
                let _ = remove_with_win_retry_sync(&tmp);
                // 并发收录同一对象时，目标已落盘且大小匹配视为成功
                if !(target.is_file()
                    && fs::metadata(&target).map(|m| m.len()).ok() == Some(meta.size))
                {
                    return Err(CasError::Io(err));
                }
            }
        }

        let now = now_millis();
        self.db.upsert_cas_object(CasObjectRow {
            blake3: meta.blake3.clone(),
            sha1: Some(meta.sha1.clone()),
            sha256: Some(meta.sha256.clone()),
            murmur2: None,
            size: meta.size,
            created_at_ms: now,
            last_used_ms: now,
        })?;

        Ok(meta)
    }

    /// 按官方 SHA-1 查找对象；若 `lumi.db` 尚未收录但旧版 v1 仓库存在，自动惰性双索引升级。
    pub fn resolve_by_sha1(&self, sha1: &str) -> Result<Option<PathBuf>, CasError> {
        let lower = sha1.trim().to_ascii_lowercase();
        if lower.len() != 40 || !lower.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Ok(None);
        }

        if let Some(row) = self.db.find_cas_by_sha1(&lower)? {
            let p = self.object_path(&row.blake3)?;
            if p.is_file() {
                return Ok(Some(p));
            }
        }

        // 惰性兼容 v0.7.x 旧 `.mcl-store/objects/<2>/<sha1>`
        let legacy = self.v1_objects_root().join(&lower[..2]).join(&lower);
        if legacy.is_file()
            && let Ok(meta) = self.ingest_file(&legacy, Some(&lower), None)
        {
            return Ok(Some(self.object_path(&meta.blake3)?));
        }

        Ok(None)
    }

    /// 安全物化不可变制品（`.jar` / 库 / 资产）至目标路径，并登记实例引用账本。
    pub fn materialize_immutable_for(
        &self,
        blake3_hex: &str,
        owner_id: &str,
        rel_path: &str,
        dst: &Path,
    ) -> Result<MaterializeMode, CasError> {
        let blob = self.object_path(blake3_hex)?;
        if !blob.is_file() {
            return Err(CasError::NotFound(blake3_hex.to_owned()));
        }
        let mode = materialize_immutable(&blob, dst)?;
        self.db.add_cas_ref(owner_id, rel_path, blake3_hex)?;
        Ok(mode)
    }

    /// 安全物化可变文件（绝不硬链接）。
    pub fn materialize_mutable_for(
        &self,
        blake3_hex: &str,
        dst: &Path,
    ) -> Result<MaterializeMode, CasError> {
        let blob = self.object_path(blake3_hex)?;
        if !blob.is_file() {
            return Err(CasError::NotFound(blake3_hex.to_owned()));
        }
        Ok(materialize_mutable(&blob, dst)?)
    }

    /// 读取当前 CAS v2 对象统计（总对象数、总字节数、被引用数、未引用可清理字节数）。
    pub fn stats(&self) -> Result<CasStats, CasError> {
        let conn = self.db.open_readonly()?;
        let mut referenced = HashSet::new();
        {
            let mut stmt = conn.prepare("SELECT DISTINCT blake3 FROM cas_refs")?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            for item in rows {
                referenced.insert(item?);
            }
        }
        let mut stmt = conn.prepare("SELECT blake3, size FROM cas_objects")?;
        let rows = stmt.query_map([], |r| {
            let size: i64 = r.get(1)?;
            Ok((r.get::<_, String>(0)?, u64::try_from(size).unwrap_or(0)))
        })?;
        let mut object_count = 0u32;
        let mut referenced_objects = 0u32;
        let mut total_bytes = 0u64;
        let mut unreferenced_bytes = 0u64;
        for row in rows {
            let (hash, size) = row?;
            object_count = object_count.saturating_add(1);
            total_bytes = total_bytes.saturating_add(size);
            if referenced.contains(&hash) {
                referenced_objects = referenced_objects.saturating_add(1);
            } else {
                unreferenced_bytes = unreferenced_bytes.saturating_add(size);
            }
        }
        Ok(CasStats {
            object_count,
            total_bytes: total_bytes as f64,
            referenced_objects,
            unreferenced_bytes: unreferenced_bytes as f64,
        })
    }

    /// 在线 Mark-and-Sweep 垃圾回收：
    /// - 保留所有 `cas_refs` 仍在引用的对象；
    /// - 保留所有处于 `grace_period_ms` 宽限租约期内（默认 10 分钟）的新对象，绝不与正在进行的下载/启动竞争。
    pub fn gc_sweep(&self, grace_period_ms: u64) -> Result<CasGcReport, CasError> {
        let cutoff = now_millis().saturating_sub(grace_period_ms);
        let conn = self.db.open_readonly()?;

        let mut referenced = HashSet::new();
        {
            let mut stmt = conn.prepare("SELECT DISTINCT blake3 FROM cas_refs")?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            for item in rows {
                referenced.insert(item?);
            }
        }

        let mut candidates: Vec<(String, u64, u64)> = Vec::new();
        {
            let mut stmt = conn.prepare("SELECT blake3, size, last_used_ms FROM cas_objects")?;
            let rows = stmt.query_map([], |r| {
                let size: i64 = r.get(1)?;
                let last: i64 = r.get(2)?;
                Ok((
                    r.get::<_, String>(0)?,
                    u64::try_from(size).unwrap_or(0),
                    u64::try_from(last).unwrap_or(0),
                ))
            })?;
            for item in rows {
                candidates.push(item?);
            }
        }
        drop(conn);

        let mut report = CasGcReport {
            scanned: candidates.len(),
            ..CasGcReport::default()
        };
        let mut to_delete_db = Vec::new();

        for (hash, size, last_used_ms) in candidates {
            if referenced.contains(&hash) {
                report.kept_referenced += 1;
                continue;
            }
            if last_used_ms >= cutoff {
                report.kept_within_grace += 1;
                continue;
            }
            if let Ok(path) = self.object_path(&hash)
                && path.is_file()
            {
                let _ = set_readonly(&path, false);
                if remove_with_win_retry_sync(&path).is_ok() {
                    report.deleted += 1;
                    report.reclaimed_bytes += size;
                    to_delete_db.push(hash);
                }
            } else {
                to_delete_db.push(hash);
            }
        }

        if !to_delete_db.is_empty() {
            self.db.write(move |conn| {
                for hash in to_delete_db {
                    conn.execute("DELETE FROM cas_objects WHERE blake3 = ?1", [hash])?;
                }
                Ok(())
            })?;
        }

        Ok(report)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn ingest_dedup_materialize_and_gc_lifecycle() -> Result<(), CasError> {
        let dir = TempDir::new()?;
        let db = Arc::new(CatalogDb::open(dir.path().join(".mcl-store/v2/lumi.db"))?);
        let cas = CasStore::new(dir.path(), db.clone());

        let src = dir.path().join("sodium.jar");
        fs::write(&src, b"sodium-mod-binary-payload")?;
        let meta = cas.ingest_file(&src, None, None)?;

        // 按 SHA-1 反查命中
        let resolved = cas.resolve_by_sha1(&meta.sha1)?;
        assert!(resolved.is_some());

        // 两个实例同时物化并登记引用
        let inst_a = dir.path().join("instances/A/mods/sodium.jar");
        let inst_b = dir.path().join("instances/B/mods/sodium.jar");
        cas.materialize_immutable_for(&meta.blake3, "A", "mods/sodium.jar", &inst_a)?;
        cas.materialize_immutable_for(&meta.blake3, "B", "mods/sodium.jar", &inst_b)?;
        assert_eq!(fs::read(&inst_a)?, b"sodium-mod-binary-payload");
        assert_eq!(fs::read(&inst_b)?, b"sodium-mod-binary-payload");

        // 有引用时 GC 绝不删除
        let st_before = cas.stats()?;
        assert_eq!(st_before.object_count, 1);
        assert_eq!(st_before.referenced_objects, 1);
        assert_eq!(st_before.unreferenced_bytes, 0.0);
        let gc1 = cas.gc_sweep(0)?;
        assert_eq!(gc1.deleted, 0);
        assert_eq!(gc1.kept_referenced, 1);

        // 清除所有引用但在 10 分钟宽限期内，GC 依然保留
        db.clear_cas_refs("A")?;
        db.clear_cas_refs("B")?;
        let gc2 = cas.gc_sweep(600_000)?;
        assert_eq!(gc2.deleted, 0);
        assert_eq!(gc2.kept_within_grace, 1);

        // 宽限期过后，无引用对象被安全回收
        let gc3 = cas.gc_sweep(0)?;
        assert_eq!(gc3.deleted, 1);
        assert_eq!(gc3.reclaimed_bytes, meta.size);
        Ok(())
    }

    #[test]
    fn lazily_upgrades_legacy_v1_sha1_store() -> Result<(), CasError> {
        let dir = TempDir::new()?;
        let db = Arc::new(CatalogDb::open(dir.path().join(".mcl-store/v2/lumi.db"))?);
        let cas = CasStore::new(dir.path(), db);

        let bytes = b"legacy-v1-mod-jar";
        let sha1 = to_hex(&Sha1::digest(bytes));
        let legacy = dir
            .path()
            .join(".mcl-store/objects")
            .join(&sha1[..2])
            .join(&sha1);
        if let Some(p) = legacy.parent() {
            fs::create_dir_all(p)?;
        }
        fs::write(&legacy, bytes)?;

        let upgraded = cas.resolve_by_sha1(&sha1)?;
        assert!(upgraded.is_some());
        assert!(upgraded.is_some_and(|p| p.starts_with(cas.v2_objects_root())));
        Ok(())
    }
}
