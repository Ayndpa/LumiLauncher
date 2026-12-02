//! 世界成长相册：每个世界按「游戏内天数」每天归档一张画面快照（去重防重复、自动上限淘汰）。

use std::io::Read;
use std::path::{Path, PathBuf};

use image::RgbImage;

use super::cover::{self, CoverError};
use super::{MAX_LEVEL_BYTES, TICKS_PER_DAY, nbt};
use lumi_foundation::fs::{safe_join, write_atomic};
use lumi_foundation::paths::META_DIR;

const ALBUM_DIR: &str = "album";
/// 每个世界最多留多少天的成长快照
pub const MAX_ALBUM_ENTRIES: usize = 60;

#[derive(Debug, Clone, PartialEq)]
pub struct AlbumEntry {
    pub file: String,
    pub day: u32,
    pub taken_at: u64,
    pub path: PathBuf,
}

fn world_album_dir(instance_dir: &Path, folder: &str) -> PathBuf {
    instance_dir
        .join(META_DIR)
        .join(ALBUM_DIR)
        .join(cover::world_key(folder))
}

fn parse_entry_name(name: &str) -> Option<(u32, u64)> {
    let stem = name.strip_suffix(".jpg")?;
    let (day_s, ms_s) = stem.split_once('-')?;
    let day = day_s.parse::<u32>().ok()?;
    let ms = ms_s.parse::<u64>().ok()?;
    Some((day, ms))
}

/// 读取存档当前游戏内天数（第 1 天起）；读不到时返回 `None`。
pub fn world_day(instance_dir: &Path, folder: &str) -> Option<u32> {
    let world_dir = safe_join(&instance_dir.join("saves"), folder).ok()?;
    let level_path = world_dir.join("level.dat");
    let file = std::fs::File::open(level_path).ok()?;
    let mut decoder = flate2::read::GzDecoder::new(file);
    let mut bytes = Vec::new();
    decoder
        .by_ref()
        .take(MAX_LEVEL_BYTES)
        .read_to_end(&mut bytes)
        .ok()?;
    let root = nbt::parse(&bytes).ok()?;
    let data = root.get("Data")?;
    let ticks = data
        .get("DayTime")
        .or_else(|| data.get("Time"))
        .and_then(nbt::Value::as_i64)?
        .max(0);
    Some((ticks / TICKS_PER_DAY + 1) as u32)
}

/// 列出某个世界的成长相册条目（按游戏天数升序）。
pub fn list(instance_dir: &Path, folder: &str) -> Vec<AlbumEntry> {
    let dir = world_album_dir(instance_dir, folder);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out: Vec<AlbumEntry> = entries
        .flatten()
        .filter_map(|e| {
            let meta = std::fs::symlink_metadata(e.path()).ok()?;
            if !meta.is_file() || meta.is_symlink() {
                return None;
            }
            let file = e.file_name().to_str()?.to_owned();
            let (day, taken_at) = parse_entry_name(&file)?;
            Some(AlbumEntry {
                file,
                day,
                taken_at,
                path: e.path(),
            })
        })
        .collect();
    out.sort_by_key(|entry| (entry.day, entry.taken_at));
    out
}

/// 若这个游戏日还没记录过成长相册快照，则编码裁剪 HUD 并保存一张，超出上限时淘汰最旧的条目。
pub fn record_if_due(
    instance_dir: &Path,
    folder: &str,
    image: &RgbImage,
    now_ms: u64,
) -> Result<Option<PathBuf>, CoverError> {
    let day = world_day(instance_dir, folder).unwrap_or(1);
    let existing = list(instance_dir, folder);
    if existing.iter().any(|entry| entry.day == day) {
        return Ok(None);
    }
    let Some((_, bytes)) = cover::encode_auto_jpeg(instance_dir, image)? else {
        return Ok(None);
    };
    let dir = world_album_dir(instance_dir, folder);
    let file_name = format!("{day:05}-{now_ms}.jpg");
    let path = safe_join(&dir, &file_name).map_err(std::io::Error::other)?;
    write_atomic(&path, &bytes)?;

    let after = list(instance_dir, folder);
    if after.len() > MAX_ALBUM_ENTRIES {
        let drop_count = after.len() - MAX_ALBUM_ENTRIES;
        for old in after.into_iter().take(drop_count) {
            if let Err(error) = std::fs::remove_file(&old.path)
                && error.kind() != std::io::ErrorKind::NotFound
            {
                tracing::warn!(%error, file = %old.path.display(), "清理超上限成长相册旧图失败");
            }
        }
    }
    Ok(Some(path))
}

/// 删除指定世界的全部成长相册归档目录（不存在时静默忽略）。
pub fn remove_world(instance_dir: &Path, folder: &str) -> Result<(), std::io::Error> {
    let dir = world_album_dir(instance_dir, folder);
    match std::fs::remove_dir_all(&dir) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn write_level_dat(dir: &Path, day: i64) {
        std::fs::create_dir_all(dir).unwrap();
        let mut w = super::super::nbt::tests::Writer::new();
        w.begin("Data");
        w.string("LevelName", "Growth");
        w.long("DayTime", (day - 1) * TICKS_PER_DAY + 600);
        w.end();
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        gz.write_all(&w.finish()).unwrap();
        std::fs::write(dir.join("level.dat"), gz.finish().unwrap()).unwrap();
    }

    fn rich_frame() -> RgbImage {
        RgbImage::from_fn(640, 360, |x, y| {
            let check = ((x / 16 + y / 16) % 2) as u8 * 85;
            image::Rgb([50 + check, 90 + check, 130])
        })
    }

    #[test]
    fn records_at_most_once_per_game_day_and_caps_entries() {
        let root = tempfile::tempdir().unwrap();
        let world_dir = root.path().join("saves/w1");
        let frame = rich_frame();

        write_level_dat(&world_dir, 3);
        let first = record_if_due(root.path(), "w1", &frame, 10_000).unwrap();
        assert!(first.is_some());
        let duplicate = record_if_due(root.path(), "w1", &frame, 20_000).unwrap();
        assert!(duplicate.is_none(), "同一游戏日不重复记录");

        for day in 4..=(MAX_ALBUM_ENTRIES as i64 + 8) {
            write_level_dat(&world_dir, day);
            let _ = record_if_due(root.path(), "w1", &frame, (day as u64) * 1000).unwrap();
        }
        let entries = list(root.path(), "w1");
        assert_eq!(entries.len(), MAX_ALBUM_ENTRIES);
        assert!(entries.windows(2).all(|w| w[0].day <= w[1].day));
    }

    #[test]
    fn remove_world_deletes_album_directory_and_ignores_missing() {
        let root = tempfile::tempdir().unwrap();
        let world_dir = root.path().join("saves/w1");
        let frame = rich_frame();
        write_level_dat(&world_dir, 1);
        record_if_due(root.path(), "w1", &frame, 1_000).unwrap();
        assert_eq!(list(root.path(), "w1").len(), 1);

        remove_world(root.path(), "w1").unwrap();
        assert!(list(root.path(), "w1").is_empty());
        // 不存在的目录再次清理不应报错
        remove_world(root.path(), "w1").unwrap();
    }
}
