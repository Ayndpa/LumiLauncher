//! 截图缩略图：按界面要的宽度缩小，存成 JPEG 缓存起来。
//!
//! 首页铺满整窗的截图如果直接用原图（1080p 截图解码后 7 MB，4K 截图 30 MB 多），
//! 网页内核的渲染进程和显卡进程都要各存一份；缩到窗口大小能省下一大半，2K、4K 屏省得更多（实测）。
//! 缓存键包含文件大小和修改时间，截图被替换后自然换一张新的缩略图。

use std::collections::HashMap;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::UNIX_EPOCH;

static THUMB_LOCKS: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();
/// 同时执行大图冷解码的上限：防止实例库/相册并发 20 张 4K 图瞬间冲爆数百 MB 堆内存。
const MAX_CONCURRENT_DECODES: usize = 2;

struct DecodeLimiter {
    active: Mutex<usize>,
    ready: Condvar,
}

static DECODE_LIMITER: OnceLock<DecodeLimiter> = OnceLock::new();

struct DecodePermit;

impl DecodePermit {
    fn acquire() -> Self {
        let limiter = DECODE_LIMITER.get_or_init(|| DecodeLimiter {
            active: Mutex::new(0),
            ready: Condvar::new(),
        });
        let mut active = limiter.active.lock().unwrap_or_else(|e| e.into_inner());
        while *active >= MAX_CONCURRENT_DECODES {
            active = limiter
                .ready
                .wait(active)
                .unwrap_or_else(|e| e.into_inner());
        }
        *active += 1;
        Self
    }
}

impl Drop for DecodePermit {
    fn drop(&mut self) {
        if let Some(limiter) = DECODE_LIMITER.get() {
            let mut active = limiter.active.lock().unwrap_or_else(|e| e.into_inner());
            *active = active.saturating_sub(1);
            limiter.ready.notify_one();
        }
    }
}

fn lock_for(stem: &str) -> Arc<Mutex<()>> {
    let map = THUMB_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = map.lock().unwrap_or_else(|e| e.into_inner());
    if guard.len() > 256 {
        guard.clear();
    }
    Arc::clone(
        guard
            .entry(stem.to_owned())
            .or_insert_with(|| Arc::new(Mutex::new(()))),
    )
}

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageReader};

use lumi_foundation::fs::write_atomic;

/// JPEG 质量：截图缩小后肉眼看不出和原图的区别，文件只有原来的十分之一左右
const QUALITY: u8 = 85;
/// 解码时最多占多少内存（8K 截图 RGBA 约 130 MB，再大的不是正常截图）
const MAX_ALLOC: u64 = 256 * 1024 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum ThumbError {
    #[error("读不了图片：{0}")]
    Io(#[from] std::io::Error),
    #[error("图片格式不对：{0}")]
    Image(#[from] image::ImageError),
    #[error("保存缩略图失败")]
    Write(#[from] lumi_foundation::fs::AtomicWriteError),
}

/// 缓存键：路径 + 大小 + 修改时间，截图被替换后自然换一张新的
fn source_key(source: &Path) -> Result<String, ThumbError> {
    let meta = std::fs::metadata(source)?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis());
    let mut hasher = DefaultHasher::new();
    source.hash(&mut hasher);
    meta.len().hash(&mut hasher);
    modified.hash(&mut hasher);
    Ok(format!("{:016x}", hasher.finish()))
}

/// 预模糊背景图的宽度：界面把它铺满整窗。太小（以前的 128）放大后轮廓全糊成色块，
/// 480 宽铺满 1440–1920 的窗口时还看得出世界的轮廓（电影感的「沉浸大底」）
pub const BLUR_WIDTH: u32 = 480;
/// 在 480 宽的图上做的高斯模糊半径；铺满 1440–1920 宽的窗口时观感约等于 CSS 的 `blur(8px)`–`blur(10px)`。
/// 内容板自己的玻璃（高配档实时模糊）再在这上面糊一层，板里板外就有了景深
const BLUR_SIGMA: f32 = 2.6;
/// 模糊后提一次饱和（和 CSS `saturate(1.35)` 同一个矩阵）：糊开的颜色会发灰，在这里补回来，
/// 界面上就不用再给这张图挂 CSS 滤镜，面板的实时模糊也不再叠一层提饱和（以前是 1.35 × 1.4 叠两次）
const BLUR_SATURATE: f32 = 1.35;

/// 按 CSS / SVG `saturate` 的矩阵（Rec.709 亮度系数）给一个 sRGB 像素提饱和；灰色不变
fn saturate_pixel(pixel: &mut image::Rgb<u8>, amount: f32) {
    let [r, g, b] = pixel.0.map(f32::from);
    let s = amount;
    let channel = |v: f32| v.round().clamp(0.0, 255.0) as u8;
    pixel.0 = [
        channel((0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b),
        channel((0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b),
        channel((0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b),
    ];
}

/// 非首页铺在内容浮板后面的世界背景：缩到 [`BLUR_WIDTH`] 宽、做一次高斯模糊、提一次饱和，存成 JPEG 缓存。
/// 界面直接铺这张小图，运行时不再叠加 CSS 模糊和滤镜（docs/DESIGN.md 第 5 节「模糊只许出现在材质类里」）。
pub fn blurred_backdrop(source: &Path, cache_dir: &Path) -> Result<PathBuf, ThumbError> {
    // 文件名里带上「sat」：做法变了，旧的（没提饱和的）缓存不会被拿来用
    let stem = format!("{}-blur{BLUR_WIDTH}-sat", source_key(source)?);
    let cached = cache_dir.join(format!("{stem}.jpg"));
    if cached.is_file() {
        return Ok(cached);
    }
    let key_lock = lock_for(&stem);
    let _flight = key_lock.lock().unwrap_or_else(|e| e.into_inner());
    if cached.is_file() {
        return Ok(cached);
    }
    let _permit = DecodePermit::acquire();
    let mut reader = ImageReader::open(source)?.with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(MAX_ALLOC);
    reader.limits(limits);
    let picture = reader.decode()?;
    let small = picture
        .resize(BLUR_WIDTH, u32::MAX, FilterType::Triangle)
        .into_rgb8();
    drop(picture);
    let mut soft = image::imageops::blur(&small, BLUR_SIGMA);
    drop(small);
    for pixel in soft.pixels_mut() {
        saturate_pixel(pixel, BLUR_SATURATE);
    }
    let mut bytes = Vec::new();
    soft.write_with_encoder(JpegEncoder::new_with_quality(
        &mut Cursor::new(&mut bytes),
        QUALITY,
    ))?;
    drop(soft);
    write_atomic(&cached, &bytes)?;
    Ok(cached)
}

/// 返回不超过 `max_width` 宽的版本：原图本来就不宽于它时返回原图路径，否则返回（必要时生成的）缓存文件。
pub fn thumbnail(source: &Path, max_width: u32, cache_dir: &Path) -> Result<PathBuf, ThumbError> {
    let (width, _) = image::image_dimensions(source)?;
    if width <= max_width {
        return Ok(source.to_path_buf());
    }
    let stem = format!("{}-{max_width}", source_key(source)?);
    // 透明底的图存成 PNG，其余 JPEG：解码前不知道是哪种，两个都看一眼
    for ext in ["jpg", "png"] {
        let cached = cache_dir.join(format!("{stem}.{ext}"));
        if cached.is_file() {
            return Ok(cached);
        }
    }

    // 同键并发去重（singleflight）：防止首页图 / 主色采样 / 亮暗探针同时解码同一张 4K 封面
    let key_lock = lock_for(&stem);
    let _flight = key_lock.lock().unwrap_or_else(|e| e.into_inner());
    for ext in ["jpg", "png"] {
        let cached = cache_dir.join(format!("{stem}.{ext}"));
        if cached.is_file() {
            return Ok(cached);
        }
    }

    let _permit = DecodePermit::acquire();
    let mut reader = ImageReader::open(source)?.with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(MAX_ALLOC);
    reader.limits(limits);
    let picture = reader.decode()?;
    // 128px 以下采样图走 Nearest 微秒完成；其余用 Triangle，既清晰又快
    let filter = if max_width <= 128 {
        FilterType::Nearest
    } else {
        FilterType::Triangle
    };
    let small = picture.resize(max_width, u32::MAX, filter);
    drop(picture);
    let mut bytes = Vec::new();
    // 透明底的图（立绘之类）存成 PNG 保留透明，转 JPEG 透明的地方会变黑
    let cached = if has_transparency(&small) {
        small
            .into_rgba8()
            .write_with_encoder(PngEncoder::new(&mut Cursor::new(&mut bytes)))?;
        cache_dir.join(format!("{stem}.png"))
    } else {
        small
            .into_rgb8()
            .write_with_encoder(JpegEncoder::new_with_quality(
                &mut Cursor::new(&mut bytes),
                QUALITY,
            ))?;
        cache_dir.join(format!("{stem}.jpg"))
    };
    write_atomic(&cached, &bytes)?;
    Ok(cached)
}

/// 图里有没有透明的地方（立绘常见）：带透明通道、而且真有不是完全不透明的像素才算
pub fn has_transparency(picture: &DynamicImage) -> bool {
    if !picture.color().has_alpha() {
        return false;
    }
    match picture.as_rgba8() {
        Some(rgba) => rgba.pixels().any(|p| p[3] < 250),
        None => picture.to_rgba8().pixels().any(|p| p[3] < 250),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    #[test]
    fn blurred_backdrop_is_small_soft_and_cached() {
        let dir = tempfile::tempdir().unwrap();
        let shot = dir.path().join("shot.png");
        // 黑白相间的硬边条纹：模糊后相邻像素的差应明显变小
        let img = RgbImage::from_fn(640, 360, |x, _| {
            if (x / 20) % 2 == 0 {
                Rgb([0, 0, 0])
            } else {
                Rgb([255, 255, 255])
            }
        });
        img.save(&shot).unwrap();
        let cache = dir.path().join("thumbs");
        let first = blurred_backdrop(&shot, &cache).unwrap();
        let (w, _) = image::image_dimensions(&first).unwrap();
        assert_eq!(w, BLUR_WIDTH);
        let soft = image::open(&first).unwrap().into_rgb8();
        let max_step = (1..soft.width())
            .map(|x| {
                (i32::from(soft.get_pixel(x, 20)[0]) - i32::from(soft.get_pixel(x - 1, 20)[0]))
                    .abs()
            })
            .max()
            .unwrap();
        assert!(max_step < 120, "应该被柔化，最大相邻差 {max_step}");
        // 第二次直接用缓存
        assert_eq!(blurred_backdrop(&shot, &cache).unwrap(), first);
    }

    #[test]
    fn saturate_keeps_gray_and_spreads_color() {
        let mut gray = Rgb([128, 128, 128]);
        saturate_pixel(&mut gray, BLUR_SATURATE);
        assert_eq!(gray, Rgb([128, 128, 128]), "灰色不该被染色");
        // 偏红的灰粉：提饱和后红更红、绿蓝更低，亮度大致不变
        let mut pink = Rgb([180, 120, 120]);
        saturate_pixel(&mut pink, BLUR_SATURATE);
        assert!(pink[0] > 180 && pink[1] < 120 && pink[2] < 120, "{pink:?}");
        let luma = |p: Rgb<u8>| {
            0.213 * f32::from(p[0]) + 0.715 * f32::from(p[1]) + 0.072 * f32::from(p[2])
        };
        assert!((luma(pink) - luma(Rgb([180, 120, 120]))).abs() < 1.5);
        // 饱和的颜色不会溢出
        let mut red = Rgb([250, 10, 10]);
        saturate_pixel(&mut red, BLUR_SATURATE);
        assert_eq!(red[0], 255);
    }

    fn screenshot(path: &Path, width: u32, height: u32) {
        let img = RgbImage::from_fn(width, height, |x, y| {
            Rgb([(x % 256) as u8, (y % 256) as u8, 128])
        });
        img.save(path).unwrap();
    }

    #[test]
    fn shrinks_wide_screenshots_and_caches_them() {
        let dir = tempfile::tempdir().unwrap();
        let shot = dir.path().join("2026-11-11_09.12.53.png");
        screenshot(&shot, 1920, 1009);
        let cache = dir.path().join("thumbs");

        let small = thumbnail(&shot, 1280, &cache).unwrap();
        assert_ne!(small, shot);
        assert_eq!(image::image_dimensions(&small).unwrap(), (1280, 673));

        // 第二次直接用缓存
        let modified = std::fs::metadata(&small).unwrap().modified().unwrap();
        assert_eq!(thumbnail(&shot, 1280, &cache).unwrap(), small);
        assert_eq!(
            std::fs::metadata(&small).unwrap().modified().unwrap(),
            modified
        );

        // 不同宽度是不同的文件
        assert_ne!(thumbnail(&shot, 640, &cache).unwrap(), small);
    }

    #[test]
    fn transparent_pictures_stay_transparent() {
        let dir = tempfile::tempdir().unwrap();
        let art = dir.path().join("立绘.png");
        image::RgbaImage::from_fn(1200, 1600, |x, _| {
            image::Rgba([220, 140, 180, if x < 400 { 0 } else { 255 }])
        })
        .save(&art)
        .unwrap();
        let small = thumbnail(&art, 320, &dir.path().join("thumbs")).unwrap();
        assert!(
            small.extension().is_some_and(|x| x == "png"),
            "{}",
            small.display()
        );
        let decoded = image::open(&small).unwrap();
        assert!(has_transparency(&decoded), "透明的地方没变黑");
        assert_eq!(
            thumbnail(&art, 320, &dir.path().join("thumbs")).unwrap(),
            small,
            "缓存"
        );
    }

    #[test]
    fn small_pictures_are_served_as_they_are() {
        let dir = tempfile::tempdir().unwrap();
        let icon = dir.path().join("icon.png");
        screenshot(&icon, 64, 64);
        assert_eq!(
            thumbnail(&icon, 1280, &dir.path().join("thumbs")).unwrap(),
            icon
        );
    }

    #[test]
    fn broken_files_are_errors_not_panics() {
        let dir = tempfile::tempdir().unwrap();
        let bad = dir.path().join("bad.png");
        std::fs::write(&bad, b"not a png").unwrap();
        assert!(thumbnail(&bad, 1280, &dir.path().join("thumbs")).is_err());
    }
}
