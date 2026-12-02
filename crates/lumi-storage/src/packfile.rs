//! FastCDC + BLAKE3 + Zstd 增量分块包引擎（微光时光机底座）。
//!
//! - 使用 `fastcdc::v2020::FastCDC`（最小 16 KiB / 平均 64 KiB / 最大 256 KiB）切分大文件（如 `.mca` 区域文件）；
//! - 每个分块按 `BLAKE3` 唯一寻址并去重，使用 `zstd` Level 3 压缩后顺序追加至 packfile；
//! - 避免海量零碎小文件拖垮 NTFS 元数据性能，单 packfile 达上限自动滚动新文件。

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use fastcdc::v2020::FastCDC;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use lumi_foundation::fs::{read_json, write_json_atomic};

const MIN_CHUNK: u32 = 16 * 1024;
const AVG_CHUNK: u32 = 64 * 1024;
const MAX_CHUNK: u32 = 256 * 1024;
const ZSTD_LEVEL: i32 = 3;
const MAX_PACKFILE_BYTES: u64 = 128 * 1024 * 1024;
const INDEX_FILE: &str = "pack-index.json";

#[derive(Debug, Error)]
pub enum PackError {
    #[error("分块包磁盘读写失败：{0}")]
    Io(#[from] io::Error),
    #[error("分块索引读写失败：{0}")]
    Index(String),
    #[error("缺失分块：{0}")]
    MissingChunk(String),
    #[error("分块校验失配（预期 {expected}，实际 {actual}）")]
    CorruptChunk { expected: String, actual: String },
}

/// 单个文件在分块仓库中的顺序引用项。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChunkRef {
    pub blake3: String,
    pub raw_len: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ChunkLocation {
    pack_id: u32,
    offset: u64,
    compressed_len: u32,
    raw_len: u32,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct PackIndex {
    active_pack_id: u32,
    chunks: HashMap<String, ChunkLocation>,
}

/// 写入一批字节后的去重与压缩统计。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PackWriteReport {
    pub total_chunks: usize,
    pub new_chunks: usize,
    pub reused_chunks: usize,
    pub raw_bytes: u64,
    pub stored_bytes: u64,
}

pub struct PackStore {
    root: PathBuf,
    index: PackIndex,
}

impl PackStore {
    pub fn open(root: impl Into<PathBuf>) -> Result<Self, PackError> {
        let root = root.into();
        fs::create_dir_all(&root)?;
        let index_path = root.join(INDEX_FILE);
        let index: PackIndex = read_json(&index_path)
            .map_err(|e| PackError::Index(e.to_string()))?
            .unwrap_or_default();
        Ok(Self { root, index })
    }

    fn pack_path(&self, pack_id: u32) -> PathBuf {
        self.root.join(format!("pack-{pack_id:06}.lpk"))
    }

    fn save_index(&self) -> Result<(), PackError> {
        write_json_atomic(&self.root.join(INDEX_FILE), &self.index)
            .map_err(|e| PackError::Index(e.to_string()))
    }

    /// 对字节切片执行 FastCDC 切分、BLAKE3 去重与 Zstd 压缩落盘，返回重建所需的分块清单。
    pub fn ingest_bytes(
        &mut self,
        data: &[u8],
    ) -> Result<(Vec<ChunkRef>, PackWriteReport), PackError> {
        let mut refs = Vec::new();
        let mut new_chunks = 0usize;
        let mut reused_chunks = 0usize;
        let mut stored_bytes = 0u64;

        if data.is_empty() {
            return Ok((
                refs,
                PackWriteReport {
                    total_chunks: 0,
                    new_chunks: 0,
                    reused_chunks: 0,
                    raw_bytes: 0,
                    stored_bytes: 0,
                },
            ));
        }

        // 小于最小切分窗口的输入直接按整块落盘，大文件走 FastCDC 滑动内容切分
        let slices: Vec<(usize, usize)> = if data.len() <= MIN_CHUNK as usize {
            vec![(0, data.len())]
        } else {
            FastCDC::new(data, MIN_CHUNK, AVG_CHUNK, MAX_CHUNK)
                .map(|c| (c.offset, c.length))
                .collect()
        };

        for (offset, length) in slices {
            let chunk = &data[offset..offset + length];
            let hash = blake3::hash(chunk).to_hex().to_string();
            let raw_len = u32::try_from(chunk.len())
                .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "分块长度溢出"))?;

            if self.index.chunks.contains_key(&hash) {
                reused_chunks += 1;
            } else {
                let compressed = zstd::bulk::compress(chunk, ZSTD_LEVEL)?;
                let compressed_len = u32::try_from(compressed.len())
                    .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "压缩块长度溢出"))?;

                let mut pack_id = self.index.active_pack_id;
                let mut path = self.pack_path(pack_id);
                let current_len = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                if current_len + u64::from(compressed_len) > MAX_PACKFILE_BYTES && current_len > 0 {
                    pack_id = pack_id.saturating_add(1);
                    self.index.active_pack_id = pack_id;
                    path = self.pack_path(pack_id);
                }

                let mut file = OpenOptions::new().create(true).append(true).open(&path)?;
                let write_offset = file.seek(SeekFrom::End(0))?;
                file.write_all(&compressed)?;
                file.sync_data()?;

                stored_bytes += u64::from(compressed_len);
                new_chunks += 1;
                self.index.chunks.insert(
                    hash.clone(),
                    ChunkLocation {
                        pack_id,
                        offset: write_offset,
                        compressed_len,
                        raw_len,
                    },
                );
            }

            refs.push(ChunkRef {
                blake3: hash,
                raw_len,
            });
        }

        if new_chunks > 0 {
            self.save_index()?;
        }

        Ok((
            refs,
            PackWriteReport {
                total_chunks: new_chunks + reused_chunks,
                new_chunks,
                reused_chunks,
                raw_bytes: data.len() as u64,
                stored_bytes,
            },
        ))
    }

    /// 按分块清单无损重建完整原始字节，并逐块强制复核 `BLAKE3` 完整性。
    pub fn restore_bytes(&self, refs: &[ChunkRef]) -> Result<Vec<u8>, PackError> {
        let total: usize = refs.iter().map(|r| r.raw_len as usize).sum();
        let mut out = Vec::with_capacity(total);
        let mut open_packs: HashMap<u32, File> = HashMap::new();

        for chunk_ref in refs {
            let loc = self
                .index
                .chunks
                .get(&chunk_ref.blake3)
                .ok_or_else(|| PackError::MissingChunk(chunk_ref.blake3.clone()))?;

            let file = match open_packs.entry(loc.pack_id) {
                std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
                std::collections::hash_map::Entry::Vacant(e) => {
                    e.insert(File::open(self.pack_path(loc.pack_id))?)
                }
            };
            file.seek(SeekFrom::Start(loc.offset))?;
            let mut compressed = vec![0u8; loc.compressed_len as usize];
            file.read_exact(&mut compressed)?;

            let raw = zstd::bulk::decompress(&compressed, loc.raw_len as usize + 64)?;
            let actual = blake3::hash(&raw).to_hex().to_string();
            if actual != chunk_ref.blake3 {
                return Err(PackError::CorruptChunk {
                    expected: chunk_ref.blake3.clone(),
                    actual,
                });
            }
            out.extend_from_slice(&raw);
        }

        Ok(out)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn chunk_count(&self) -> usize {
        self.index.chunks.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn fastcdc_dedups_incremental_world_edits_and_restores_exact_bytes() -> Result<(), PackError> {
        let dir = TempDir::new()?;
        let mut store = PackStore::open(dir.path().join("packs"))?;

        // 构造 1 MiB 伪随机区域数据（避免全零掩盖真实 CDC 边界）
        let mut v1 = vec![0u8; 1024 * 1024];
        let mut state: u64 = 0x517c_c1b7_2722_0a95;
        for byte in &mut v1 {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1);
            *byte = (state >> 56) as u8;
        }

        let (refs1, rep1) = store.ingest_bytes(&v1)?;
        assert!(rep1.new_chunks >= 4);
        assert_eq!(rep1.reused_chunks, 0);

        // 仅改动中间 4 KiB（模拟玩家在基地建房改动 1 个区块），其余 99.6% 未变
        let mut v2 = v1.clone();
        for b in &mut v2[512 * 1024..516 * 1024] {
            *b ^= 0xA5;
        }
        let (refs2, rep2) = store.ingest_bytes(&v2)?;
        assert!(rep2.reused_chunks > rep2.new_chunks * 3);
        assert!(rep2.stored_bytes < rep1.stored_bytes / 4);

        // 两个版本都能逐字节无损还原
        assert_eq!(store.restore_bytes(&refs1)?, v1);
        assert_eq!(store.restore_bytes(&refs2)?, v2);
        Ok(())
    }
}
