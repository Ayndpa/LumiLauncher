//! 世界的背景图：自己选的图（自定义背景）和玩的时候自动截的游戏画面（自动封面）。
//!
//! 都放在实例自己的 `Lumi/covers/` 里，不碰游戏的 `screenshots/`：
//! - `custom.json` + `custom/<编号>-<时间>.<png|jpg>`：每个世界自己选的图和显示方式
//! - `auto/<编号>/<时间>-<细节分>.jpg`：每个世界最近几张自动封面
//!
//! 编号是存档文件夹名的哈希：文件夹名里什么字符都可能有，不拿它当路径。
//! 每次换图都换一个新文件名，图片地址跟着变，界面不会拿到浏览器缓存里的旧图。

use std::collections::BTreeMap;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, RgbImage};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};

use super::thumb::has_transparency;
use lumi_foundation::fs::{
    AtomicWriteError, ReadJsonError, read_json, safe_join, write_atomic, write_json_atomic,
};
use lumi_foundation::paths::META_DIR;

const COVERS_DIR: &str = "covers";
const AUTO_DIR: &str = "auto";
const CUSTOM_DIR: &str = "custom";
const CUSTOM_INDEX: &str = "custom.json";
/// 每个世界留几张自动封面（扩到 5 张供手动精选）
pub const AUTO_KEEP: usize = 5;
/// 自动封面存多宽（再宽首页也用不上；界面要多宽还会再缩）
const AUTO_MAX_WIDTH: u32 = 1920;
const JPEG_QUALITY: u8 = 85;
/// 自己选的图片最大多少
pub const CUSTOM_MAX_BYTES: u64 = 32 * 1024 * 1024;
/// 自己选的动态视频封面最大多少
pub const CUSTOM_VIDEO_MAX_BYTES: u64 = 64 * 1024 * 1024;
/// 解码时最多占多少内存（8K 的 PNG 解开约 130 MB）
const MAX_ALLOC: u64 = 256 * 1024 * 1024;
/// 图片至少这么宽、这么高
const MIN_SIDE: u32 = 64;
/// 宽高比小于这个（竖图、方图）默认完整显示：立绘铺满会被裁掉头和脚
const WIDE_ENOUGH: f32 = 1.25;
/// 算细节分时先缩到这么宽
const SCORE_WIDTH: u32 = 160;
/// 整张图亮度的离散程度低于这个，当作黑屏或纯色的加载画面
const MIN_SPREAD: f32 = 6.0;
/// 挑自动封面时只和这么久以内的几张比（同一次游玩、差不多的场景）
const SAME_SESSION_MS: u64 = 15 * 60 * 1000;

/// 背景图怎么显示。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum ImageFit {
    /// 铺满，多出来的部分裁掉（截图、横的壁纸）
    #[default]
    Cover,
    /// 整张显示、靠右，后面垫着它自己的颜色（立绘、竖图、透明底的图）
    Contain,
}

#[derive(Debug, thiserror::Error)]
pub enum CoverError {
    #[error("读不了这个背景文件：{0}")]
    Io(#[from] std::io::Error),
    #[error("文件太大了（图片最大 32 MB，视频最大 64 MB）")]
    TooLarge,
    #[error("只支持 PNG、JPG、WebP、GIF 图片及 MP4、WebM 动态视频")]
    Unsupported,
    #[error("图片太小了（至少 64 × 64 像素）")]
    TooSmall,
    #[error("这张图片打不开，可能已经损坏：{0}")]
    Image(#[from] image::ImageError),
    #[error("保存背景图失败")]
    Write(#[from] AtomicWriteError),
    #[error("读取背景图设置失败")]
    Read(#[from] ReadJsonError),
}

/// `custom.json`：存档文件夹名 → 选的图 / 锁定的自动封面；另含实例级默认自定义封面
#[derive(Debug, Default, Serialize, Deserialize)]
struct CustomIndex {
    #[serde(default)]
    worlds: BTreeMap<String, CustomEntry>,
    /// 锁定了某张自动封面的世界：存档文件夹名 → `auto/<world_key>/` 下的文件名
    #[serde(default)]
    locked_auto: BTreeMap<String, String>,
    /// 实例自身选定的自定义封面（或整合包官方封面缓存）
    #[serde(default, skip_serializing_if = "Option::is_none")]
    instance: Option<CustomEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct CustomEntry {
    /// `custom/` 里的文件名
    file: String,
    fit: ImageFit,
}

/// 封面都放在哪：`<实例游戏目录>/Lumi/covers`
pub fn covers_dir(instance_dir: &Path) -> PathBuf {
    instance_dir.join(META_DIR).join(COVERS_DIR)
}

/// 存档文件夹名的哈希（取前 16 位），当文件名用
pub(crate) fn world_key(folder: &str) -> String {
    let hex = lumi_foundation::hex::to_hex(&Sha1::digest(folder.as_bytes()));
    hex[..16].to_owned()
}

fn auto_dir(instance_dir: &Path, folder: &str) -> PathBuf {
    covers_dir(instance_dir)
        .join(AUTO_DIR)
        .join(world_key(folder))
}

fn index_path(instance_dir: &Path) -> PathBuf {
    covers_dir(instance_dir).join(CUSTOM_INDEX)
}

fn load_index(instance_dir: &Path) -> Result<CustomIndex, ReadJsonError> {
    Ok(read_json(&index_path(instance_dir))?.unwrap_or_default())
}

/// 删一个文件，删不掉只记日志（旧封面多留一张不影响使用）
fn remove_quietly(path: &Path) {
    if let Err(error) = std::fs::remove_file(path)
        && error.kind() != std::io::ErrorKind::NotFound
    {
        tracing::warn!(%error, file = %path.display(), "删旧背景图失败");
    }
}

// ---------- 列存档时用：每个世界该用哪张 ----------

/// 一个实例的封面信息，列存档时读一次，给每个世界用。
#[derive(Debug, Default)]
pub struct Covers {
    dir: PathBuf,
    custom: BTreeMap<String, CustomEntry>,
    locked_auto: BTreeMap<String, String>,
}

impl Covers {
    /// 读实例的封面设置；读不了就当没有（记日志，不影响列存档）
    pub fn load(instance_dir: &Path) -> Self {
        let index = match load_index(instance_dir) {
            Ok(index) => index,
            Err(error) => {
                tracing::warn!(%error, "读取背景图设置失败");
                CustomIndex::default()
            }
        };
        Self {
            dir: covers_dir(instance_dir),
            custom: index.worlds,
            locked_auto: index.locked_auto,
        }
    }

    /// 这个世界自己选的图（文件还在才算）
    pub fn custom(&self, folder: &str) -> Option<(PathBuf, ImageFit)> {
        let entry = self.custom.get(folder)?;
        // 文件名来自我们自己写的 JSON，也按不可信处理
        let path = safe_join(&self.dir.join(CUSTOM_DIR), &entry.file).ok()?;
        path.is_file().then_some((path, entry.fit))
    }

    /// 这个世界用户手动锁定的那张自动封面（文件还在才算）
    pub fn locked_auto(&self, folder: &str) -> Option<PathBuf> {
        let file = self.locked_auto.get(folder)?;
        let path = safe_join(&self.dir.join(AUTO_DIR).join(world_key(folder)), file).ok()?;
        path.is_file().then_some(path)
    }

    /// 这个世界的自动封面里最合适的一张（已锁定则优先返回锁定的那张）
    pub fn auto(&self, folder: &str) -> Option<PathBuf> {
        if self.dir.as_os_str().is_empty() {
            return None;
        }
        if let Some(locked) = self.locked_auto(folder) {
            return Some(locked);
        }
        let entries = auto_entries(&self.dir.join(AUTO_DIR).join(world_key(folder)));
        best_auto(&entries).map(|e| e.path.clone())
    }
}

/// 判断背景路径是否为动态视频封面（`.mp4` / `.webm`）。
pub fn is_video_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| matches!(ext.to_ascii_lowercase().as_str(), "mp4" | "webm"))
}

// ---------- 自定义背景 ----------

fn read_bounded(source: &Path, limit: u64) -> Result<Vec<u8>, CoverError> {
    if std::fs::metadata(source)?.len() > limit {
        return Err(CoverError::TooLarge);
    }
    let file = std::fs::File::open(source)?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(CoverError::TooLarge);
    }
    Ok(bytes)
}

fn png_lacks_alpha(bytes: &[u8]) -> bool {
    // PNG 固定 8 字节签名 + 4 字节长度 + "IHDR" (4) + 13 字节 IHDR 数据（下标 25 为 color_type）
    if bytes.len() < 29 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" {
        return false;
    }
    let color_type = bytes[25];
    if color_type != 0 && color_type != 2 {
        return false;
    }
    // 扫描 chunk 头检查是否存在 tRNS 透明色块（仅跳块，零像素解压）
    let mut offset = 8usize;
    while offset + 12 <= bytes.len() {
        let len = u32::from_be_bytes([
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        ]) as usize;
        let kind = &bytes[offset + 4..offset + 8];
        if kind == b"tRNS" {
            return false;
        }
        if kind == b"IDAT" || kind == b"IEND" {
            break;
        }
        let Some(next) = offset.checked_add(12).and_then(|v| v.checked_add(len)) else {
            return false;
        };
        offset = next;
    }
    true
}

fn fit_from_dimensions(width: u32, height: u32) -> ImageFit {
    if (width as f32) < (height as f32) * WIDE_ENOUGH {
        ImageFit::Contain
    } else {
        ImageFit::Cover
    }
}

fn validate_media_bytes(
    bytes: &[u8],
    allow_video: bool,
) -> Result<(&'static str, ImageFit), CoverError> {
    if allow_video && bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        if bytes.len() as u64 > CUSTOM_VIDEO_MAX_BYTES {
            return Err(CoverError::TooLarge);
        }
        return Ok(("mp4", ImageFit::Cover));
    }
    if allow_video && bytes.len() >= 4 && bytes[..4] == [0x1A, 0x45, 0xDF, 0xA3] {
        if bytes.len() as u64 > CUSTOM_VIDEO_MAX_BYTES {
            return Err(CoverError::TooLarge);
        }
        return Ok(("webm", ImageFit::Cover));
    }
    if bytes.len() as u64 > CUSTOM_MAX_BYTES {
        return Err(CoverError::TooLarge);
    }
    if bytes.len() >= 10 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        let width = u32::from(u16::from_le_bytes([bytes[6], bytes[7]]));
        let height = u32::from(u16::from_le_bytes([bytes[8], bytes[9]]));
        if width < MIN_SIDE || height < MIN_SIDE {
            return Err(CoverError::TooSmall);
        }
        return Ok(("gif", fit_from_dimensions(width, height)));
    }
    if bytes.len() >= 16 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok(("webp", ImageFit::Cover));
    }
    // 按文件内容认格式，不看扩展名
    let format = image::guess_format(bytes).map_err(|_| CoverError::Unsupported)?;
    let ext = match format {
        ImageFormat::Png => "png",
        ImageFormat::Jpeg => "jpg",
        _ => return Err(CoverError::Unsupported),
    };
    let mut reader = image::ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(MAX_ALLOC);
    reader.limits(limits);
    // JPEG 与无透明通道 PNG 只需 0.1ms 校验尺寸与内存上限，跳过整图解压缩
    if format == ImageFormat::Jpeg || png_lacks_alpha(bytes) {
        let (width, height) = reader.into_dimensions().map_err(|error| match error {
            image::ImageError::Limits(_) => CoverError::TooLarge,
            other => CoverError::Image(other),
        })?;
        if width < MIN_SIDE || height < MIN_SIDE {
            return Err(CoverError::TooSmall);
        }
        let decoded_bytes = u64::from(width)
            .saturating_mul(u64::from(height))
            .saturating_mul(4);
        if decoded_bytes > MAX_ALLOC {
            return Err(CoverError::TooLarge);
        }
        return Ok((ext, fit_from_dimensions(width, height)));
    }
    let picture = reader.decode().map_err(|error| match error {
        image::ImageError::Limits(_) => CoverError::TooLarge,
        other => CoverError::Image(other),
    })?;
    let (width, height) = picture.dimensions();
    if width < MIN_SIDE || height < MIN_SIDE {
        return Err(CoverError::TooSmall);
    }
    Ok((ext, default_fit(&picture)))
}

/// 给一个世界换成自己选的图或动态视频：按魔数校验 PNG / JPG / WebP / GIF / MP4 / WebM 与大小，原样复制一份到实例文件夹。
/// 返回默认的显示方式（竖图、透明底的图完整显示，其余铺满）。`now_ms` 用来起新文件名。
pub fn set_custom(
    instance_dir: &Path,
    folder: &str,
    source: &Path,
    now_ms: u64,
) -> Result<ImageFit, CoverError> {
    let bytes = read_bounded(source, CUSTOM_VIDEO_MAX_BYTES)?;
    let (ext, fit) = validate_media_bytes(&bytes, true)?;

    let custom_dir = covers_dir(instance_dir).join(CUSTOM_DIR);
    let file = format!("{}-{now_ms}.{ext}", world_key(folder));
    write_atomic(&custom_dir.join(&file), &bytes)?;
    let mut index = load_index(instance_dir)?;
    let old = index.worlds.insert(
        folder.to_owned(),
        CustomEntry {
            file: file.clone(),
            fit,
        },
    );
    write_json_atomic(&index_path(instance_dir), &index)?;
    if let Some(old) = old
        && old.file != file
        && let Ok(path) = safe_join(&custom_dir, &old.file)
    {
        remove_quietly(&path);
    }
    Ok(fit)
}

/// 读取实例级自定义封面（文件仍在磁盘上时返回路径与显示方式）。
pub fn instance_custom(instance_dir: &Path) -> Option<(PathBuf, ImageFit)> {
    let index = load_index(instance_dir).ok()?;
    let entry = index.instance?;
    let path = safe_join(&covers_dir(instance_dir).join(CUSTOM_DIR), &entry.file).ok()?;
    path.is_file().then_some((path, entry.fit))
}

/// 给实例本身设置自定义封面（从本地图片文件校验并复制进 `Lumi/covers/custom/`）。
pub fn set_instance_custom(
    instance_dir: &Path,
    source: &Path,
    now_ms: u64,
) -> Result<ImageFit, CoverError> {
    let bytes = read_bounded(source, CUSTOM_MAX_BYTES)?;
    set_instance_custom_bytes(instance_dir, &bytes, now_ms)
}

/// 给实例本身设置自定义封面（从内存图片字节校验并保存，供整合包封面缓存复用）。
pub fn set_instance_custom_bytes(
    instance_dir: &Path,
    bytes: &[u8],
    now_ms: u64,
) -> Result<ImageFit, CoverError> {
    let (ext, fit) = validate_media_bytes(bytes, false)?;
    let custom_dir = covers_dir(instance_dir).join(CUSTOM_DIR);
    let file = format!("instance-{now_ms}.{ext}");
    write_atomic(&custom_dir.join(&file), bytes)?;
    let mut index = load_index(instance_dir)?;
    let old = index.instance.replace(CustomEntry {
        file: file.clone(),
        fit,
    });
    write_json_atomic(&index_path(instance_dir), &index)?;
    if let Some(old) = old
        && old.file != file
        && let Ok(path) = safe_join(&custom_dir, &old.file)
    {
        remove_quietly(&path);
    }
    Ok(fit)
}

/// 清除实例级自定义封面，恢复自动/预设封面。
pub fn clear_instance_custom(instance_dir: &Path) -> Result<bool, CoverError> {
    let mut index = load_index(instance_dir)?;
    let Some(old) = index.instance.take() else {
        return Ok(false);
    };
    write_json_atomic(&index_path(instance_dir), &index)?;
    if let Ok(path) = safe_join(&covers_dir(instance_dir).join(CUSTOM_DIR), &old.file) {
        remove_quietly(&path);
    }
    Ok(true)
}

/// 竖图、方图、透明底的图（立绘）完整显示，横图铺满
fn default_fit(picture: &DynamicImage) -> ImageFit {
    let (width, height) = picture.dimensions();
    if has_transparency(picture) || (width as f32) < (height as f32) * WIDE_ENOUGH {
        ImageFit::Contain
    } else {
        ImageFit::Cover
    }
}

/// 改自己选的图的显示方式；这个世界没选过图时返回 `false`
pub fn set_fit(instance_dir: &Path, folder: &str, fit: ImageFit) -> Result<bool, CoverError> {
    let mut index = load_index(instance_dir)?;
    let Some(entry) = index.worlds.get_mut(folder) else {
        return Ok(false);
    };
    if entry.fit != fit {
        entry.fit = fit;
        write_json_atomic(&index_path(instance_dir), &index)?;
    }
    Ok(true)
}

/// 恢复默认背景（删掉自己选的图）；本来就没选过时返回 `false`
pub fn clear_custom(instance_dir: &Path, folder: &str) -> Result<bool, CoverError> {
    let mut index = load_index(instance_dir)?;
    let Some(old) = index.worlds.remove(folder) else {
        return Ok(false);
    };
    write_json_atomic(&index_path(instance_dir), &index)?;
    if let Ok(path) = safe_join(&covers_dir(instance_dir).join(CUSTOM_DIR), &old.file) {
        remove_quietly(&path);
    }
    Ok(true)
}

// ---------- 自动封面 ----------

/// 一张自动封面
#[derive(Debug, Clone, PartialEq, Eq)]
struct AutoEntry {
    path: PathBuf,
    /// 截图时间（毫秒）
    time: u64,
    score: u32,
}

/// 文件名 `<时间>-<细节分>.jpg`
fn parse_auto(path: &Path) -> Option<AutoEntry> {
    if !path.extension().is_some_and(|x| x == "jpg") {
        return None;
    }
    let stem = path.file_stem()?.to_str()?;
    let (time, score) = stem.split_once('-')?;
    Some(AutoEntry {
        path: path.to_path_buf(),
        time: time.parse().ok()?,
        score: score.parse().ok()?,
    })
}

/// 一个世界的自动封面，新的在前
fn auto_entries(dir: &Path) -> Vec<AutoEntry> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut list: Vec<AutoEntry> = entries
        .flatten()
        .filter_map(|e| parse_auto(&e.path()))
        .collect();
    list.sort_by_key(|e| std::cmp::Reverse(e.time));
    list
}

/// 挑最新的、而且不像是开着菜单或背包的那张：
/// 和同一次游玩里的另外几张比，细节分不到最高的六成，多半是菜单把画面压暗或糊掉了，跳过。
fn best_auto(entries: &[AutoEntry]) -> Option<&AutoEntry> {
    let newest = entries.first()?;
    let recent: Vec<&AutoEntry> = entries
        .iter()
        .take_while(|e| newest.time.saturating_sub(e.time) <= SAME_SESSION_MS)
        .collect();
    let max = recent.iter().map(|e| e.score).max()?;
    recent
        .into_iter()
        .find(|e| u64::from(e.score) * 10 >= u64::from(max) * 6)
}

/// 画面的「细节分」：黑屏、纯色的加载画面返回 `None`。
///
/// 只看左右两边各四分之一（去掉最下面的快捷栏和聊天框）：背包、暂停菜单都在中间，
/// 打开时整个画面会被压暗（旧版本）或者糊掉（1.20.5 起），两边的明暗变化一下子少很多。
pub fn detail_score(image: &RgbImage) -> Option<u32> {
    if image.width() < MIN_SIDE || image.height() < MIN_SIDE {
        return None;
    }
    let height = ((u64::from(image.height()) * u64::from(SCORE_WIDTH)) / u64::from(image.width()))
        .clamp(8, 4 * u64::from(SCORE_WIDTH)) as u32;
    let small = image::imageops::resize(image, SCORE_WIDTH, height, FilterType::Triangle);
    let luma: Vec<f32> = small
        .pixels()
        .map(|p| 0.2126 * f32::from(p[0]) + 0.7152 * f32::from(p[1]) + 0.0722 * f32::from(p[2]))
        .collect();
    let count = luma.len() as f32;
    let mean = luma.iter().sum::<f32>() / count;
    let spread = (luma.iter().map(|l| (l - mean).powi(2)).sum::<f32>() / count).sqrt();
    if spread < MIN_SPREAD {
        return None;
    }

    let (w, h) = (SCORE_WIDTH as usize, height as usize);
    let side = w / 4;
    let bottom = h * 88 / 100;
    let mut sum = 0.0_f32;
    let mut n = 0_u32;
    for y in 0..bottom.saturating_sub(1) {
        for x in (0..side).chain(w - side..w - 1) {
            let i = y * w + x;
            sum += (luma[i + 1] - luma[i]).abs() + (luma[i + w] - luma[i]).abs();
            n += 1;
        }
    }
    if n == 0 {
        return None;
    }
    Some((sum / n as f32 * 100.0).round() as u32)
}

/// 给精选弹窗展示的一张自动封面
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AutoCoverItem {
    pub file: String,
    pub path: PathBuf,
    /// 截图时间（毫秒）
    pub time: u64,
    pub score: u32,
    /// 当前是否被选为这个世界的自动封面
    pub active: bool,
    /// 是否由用户手动锁定
    pub locked: bool,
}

/// 列出一个世界最近保存的自动封面（最多 [`AUTO_KEEP`] 张，新的在前）。
pub fn list_auto(instance_dir: &Path, folder: &str) -> Vec<AutoCoverItem> {
    let dir = auto_dir(instance_dir, folder);
    let entries = auto_entries(&dir);
    let locked_file = load_index(instance_dir)
        .ok()
        .and_then(|idx| idx.locked_auto.get(folder).cloned());
    let has_valid_lock = locked_file.as_deref().is_some_and(|name| {
        entries
            .iter()
            .any(|e| e.path.file_name().and_then(|n| n.to_str()) == Some(name))
    });
    let best_path = if has_valid_lock {
        None
    } else {
        best_auto(&entries).map(|e| e.path.clone())
    };
    entries
        .into_iter()
        .take(AUTO_KEEP)
        .filter_map(|entry| {
            let file = entry.path.file_name()?.to_str()?.to_owned();
            let locked = has_valid_lock && locked_file.as_deref() == Some(file.as_str());
            let active = if has_valid_lock {
                locked
            } else {
                best_path.as_deref() == Some(entry.path.as_path())
            };
            Some(AutoCoverItem {
                file,
                path: entry.path,
                time: entry.time,
                score: entry.score,
                active,
                locked,
            })
        })
        .collect()
}

/// 锁定某张自动封面为固定封面；若此前设置了自定义背景则一并清除，让这张封面立即生效。
/// 找不到该文件或文件名不合法时返回 `Ok(false)`。
pub fn lock_auto(instance_dir: &Path, folder: &str, file: &str) -> Result<bool, CoverError> {
    let dir = auto_dir(instance_dir, folder);
    let Ok(path) = safe_join(&dir, file) else {
        return Ok(false);
    };
    if !path.is_file() || parse_auto(&path).is_none() {
        return Ok(false);
    }
    let mut index = load_index(instance_dir)?;
    index.locked_auto.insert(folder.to_owned(), file.to_owned());
    let old_custom = index.worlds.remove(folder);
    write_json_atomic(&index_path(instance_dir), &index)?;
    if let Some(old) = old_custom
        && let Ok(old_path) = safe_join(&covers_dir(instance_dir).join(CUSTOM_DIR), &old.file)
    {
        remove_quietly(&old_path);
    }
    Ok(true)
}

/// 解除自动封面锁定，恢复自动精选与自动更新。未锁定时返回 `Ok(false)`。
pub fn unlock_auto(instance_dir: &Path, folder: &str) -> Result<bool, CoverError> {
    let mut index = load_index(instance_dir)?;
    if index.locked_auto.remove(folder).is_none() {
        return Ok(false);
    }
    write_json_atomic(&index_path(instance_dir), &index)?;
    Ok(true)
}

/// 这个世界的自动封面有没有被用户锁定（且锁定的文件仍在）
pub fn is_auto_locked(instance_dir: &Path, folder: &str) -> bool {
    Covers::load(instance_dir).locked_auto(folder).is_some()
}

/// 准星贴图的边长（界面像素）。四周再多补 1 格，模组换的稍大一点的准星也能盖住
const CROSSHAIR_GUI: u32 = 15;
/// 最下面游戏自己画的一截（界面像素，从底边往上量）：快捷栏 22、经验条、血量和饥饿、护甲和氧气泡
const HUD_GUI: u32 = 52;

/// 实例 `options.txt` 里的界面尺寸（`guiScale`，0 是自动）。读不到按自动算
fn gui_scale_setting(instance_dir: &Path) -> u32 {
    std::fs::read_to_string(instance_dir.join("options.txt"))
        .ok()
        .and_then(|text| {
            text.lines()
                .find_map(|line| line.strip_prefix("guiScale:"))
                .and_then(|value| value.trim().parse().ok())
        })
        .unwrap_or(0)
}

/// 和游戏一样算界面缩放：在缩放后宽 ≥ 320、高 ≥ 240 的前提下尽量大，设置了就不超过设置的值
fn gui_scale(width: u32, height: u32, setting: u32) -> u32 {
    let mut scale = 1;
    while scale != setting
        && scale < width
        && scale < height
        && width / (scale + 1) >= 320
        && height / (scale + 1) >= 240
    {
        scale += 1;
    }
    scale
}

/// 用方块四条边外面一圈的颜色把方块里面补上（左右、上下各插值一次再平均）。
/// 方块贴着图片边缘时不动（没有外面那一圈）。
fn fill_from_edges(image: &mut RgbImage, x0: u32, y0: u32, width: u32, height: u32) {
    let (w, h) = image.dimensions();
    if x0 == 0 || y0 == 0 || x0 + width >= w || y0 + height >= h {
        return;
    }
    let left: Vec<[u8; 3]> = (0..height)
        .map(|dy| image.get_pixel(x0 - 1, y0 + dy).0)
        .collect();
    let right: Vec<[u8; 3]> = (0..height)
        .map(|dy| image.get_pixel(x0 + width, y0 + dy).0)
        .collect();
    let top: Vec<[u8; 3]> = (0..width)
        .map(|dx| image.get_pixel(x0 + dx, y0 - 1).0)
        .collect();
    let bottom: Vec<[u8; 3]> = (0..width)
        .map(|dx| image.get_pixel(x0 + dx, y0 + height).0)
        .collect();
    for (dy, (l, r)) in left.iter().zip(&right).enumerate() {
        let ty = (dy as f32 + 1.0) / (height as f32 + 1.0);
        for (dx, (t, b)) in top.iter().zip(&bottom).enumerate() {
            let tx = (dx as f32 + 1.0) / (width as f32 + 1.0);
            let mut pixel = [0_u8; 3];
            for (c, out) in pixel.iter_mut().enumerate() {
                let across = f32::from(l[c]) * (1.0 - tx) + f32::from(r[c]) * tx;
                let down = f32::from(t[c]) * (1.0 - ty) + f32::from(b[c]) * ty;
                *out = ((across + down) / 2.0).round() as u8;
            }
            image.put_pixel(x0 + dx as u32, y0 + dy as u32, image::Rgb(pixel));
        }
    }
}

/// 去掉截图里游戏自己画的界面，让封面像一张风景照：
/// 正中间的准星用周围的颜色补上，最下面的快捷栏、血条一截裁掉（裁完不到一半高就不裁）。
/// 位置都按游戏自己的界面缩放算，`setting` 是 `options.txt` 的 `guiScale`。
fn without_hud(image: &RgbImage, setting: u32) -> RgbImage {
    let (w, h) = image.dimensions();
    let scale = gui_scale(w, h, setting);
    let mut clean = image.clone();
    // 准星画在界面坐标 ((界面宽 - 15) / 2, (界面高 - 15) / 2)，界面宽高向上取整
    let x0 = ((w.div_ceil(scale).saturating_sub(CROSSHAIR_GUI) / 2) * scale).saturating_sub(scale);
    let y0 = ((h.div_ceil(scale).saturating_sub(CROSSHAIR_GUI) / 2) * scale).saturating_sub(scale);
    let side = (CROSSHAIR_GUI + 2) * scale;
    fill_from_edges(&mut clean, x0, y0, side, side);
    let keep = h.saturating_sub(HUD_GUI * scale);
    if keep < h / 2 {
        return clean;
    }
    image::imageops::crop_imm(&clean, 0, 0, w, keep).to_image()
}

/// 公共截图裁剪 + 编码辅助（供自动封面与世界成长相册共用）。
pub(crate) fn encode_auto_jpeg(
    instance_dir: &Path,
    image: &RgbImage,
) -> Result<Option<(u32, Vec<u8>)>, CoverError> {
    let Some(score) = detail_score(image) else {
        return Ok(None);
    };
    let image = &without_hud(image, gui_scale_setting(instance_dir));
    let resized;
    let picture = if image.width() > AUTO_MAX_WIDTH {
        resized = image::imageops::resize(
            image,
            AUTO_MAX_WIDTH,
            (u64::from(image.height()) * u64::from(AUTO_MAX_WIDTH) / u64::from(image.width()))
                .max(1) as u32,
            FilterType::Triangle,
        );
        &resized
    } else {
        image
    };
    let mut bytes = Vec::new();
    picture.write_with_encoder(JpegEncoder::new_with_quality(
        &mut Cursor::new(&mut bytes),
        JPEG_QUALITY,
    ))?;
    Ok(Some((score, bytes)))
}

/// 存一张自动封面（去掉准星和快捷栏，缩到 1920 宽以内的 JPEG），每个世界只留最近 [`AUTO_KEEP`] 张。
/// 若用户已锁定固定自动封面，或截到黑屏 / 纯色画面，不存并返回 `Ok(None)`。
pub fn save_auto(
    instance_dir: &Path,
    folder: &str,
    image: &RgbImage,
    now_ms: u64,
) -> Result<Option<PathBuf>, CoverError> {
    if is_auto_locked(instance_dir, folder) {
        return Ok(None);
    }
    let Some((score, bytes)) = encode_auto_jpeg(instance_dir, image)? else {
        return Ok(None);
    };
    let dir = auto_dir(instance_dir, folder);
    let path = dir.join(format!("{now_ms}-{score}.jpg"));
    write_atomic(&path, &bytes)?;
    for old in auto_entries(&dir).into_iter().skip(AUTO_KEEP) {
        remove_quietly(&old.path);
    }
    Ok(Some(path))
}

/// 现在开着的是哪个单人世界：游戏打开世界时会改写存档里的 `session.lock`，
/// 取改写时间最新、而且不早于 `since` 的那个。多人游戏没有存档，返回 `None`。
/// 只看修改时间，**不打开这个文件**：锁住它会让游戏打不开世界。
pub fn open_world(instance_dir: &Path, since: SystemTime) -> Option<String> {
    std::fs::read_dir(instance_dir.join("saves"))
        .ok()?
        .flatten()
        .filter_map(|e| {
            let locked = e
                .path()
                .join("session.lock")
                .metadata()
                .ok()?
                .modified()
                .ok()?;
            if locked < since {
                return None;
            }
            Some((e.file_name().to_str()?.to_owned(), locked))
        })
        .max_by_key(|(_, locked)| *locked)
        .map(|(folder, _)| folder)
}

#[cfg(test)]
mod tests;
