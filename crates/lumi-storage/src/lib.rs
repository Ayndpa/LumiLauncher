//! Lumi L1 下一代混合存储引擎（全仓唯一直接依赖 `rusqlite` 的领域库）。
//!
//! - [`db`]：`lumi.db`（SQLite WAL + FTS5 单写者 OS 线程 Actor + 只读连接工厂 + 启动损坏自愈）；
//! - [`cas`]：双哈希 CAS v2（`BLAKE3` 主键 + `SHA-1`/`SHA-256` 映射 + 惰性 v1 兼容 + 三级 CoW/只读硬链接 + 在线 GC）；
//! - [`packfile`]：`FastCDC + BLAKE3 + Zstd` 增量分块包引擎（供微光时光机复用）；
//! - [`hydrator`]：基于 SQLite 倒排索引与安全物化的跨实例零流量水合器（实现 `lumi_foundation::hydrator::Hydrator`）；
//! - [`migrate`]：`v1 → v2` 五步零丢失迁徙（全量元数据备份 + 影子构建 + `quick_check` 原子切换）；
//! - [`fts`]：零依赖纯 Rust CJK 2-gram 分词与 FTS5 专用安全转义；
//! - [`modrinth_reader`]：只读解析本机 Modrinth App SQLite 数据库。

pub mod cas;
pub mod db;
pub mod fts;
pub mod hydrator;
pub mod migrate;
pub mod modrinth_reader;
pub mod packfile;

pub use cas::{CasError, CasGcReport, CasObjectMeta, CasStats, CasStore};
pub use db::{CatalogDb, CatalogError, SearchHit, SearchKind};
pub use hydrator::LocalHydrator;
pub use migrate::{MigrationError, MigrationReport, migrate_v1_to_v2};
pub use packfile::{ChunkRef, PackError, PackStore, PackWriteReport};

/// 计算任意字节切片的小写 `BLAKE3` 十六进制摘要。
pub fn blake3_hex(data: &[u8]) -> String {
    blake3::hash(data).to_hex().to_string()
}
