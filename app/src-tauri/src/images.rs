//! 启动器自己的图片与动态封面协议 `mcl-image`：把本地封面媒体（存档截图、世界缩略图、动态视频/GIF）交给界面显示。
//!
//! 界面拿到的是 `http://mcl-image.localhost/<编号>` 这种地址，**编号是一次性生成的，不是路径**；
//! 只有后端登记过的文件能被读到（docs/DESIGN.md 第 3 节：界面不碰路径）。只认 png / jpg / webp / gif / mp4 / webm。
//!
//! 地址后面可以带 `?w=<宽度>`：静态大图按这个宽度缩小（缓存在内容仓库的 `thumbs/` 里），
//! 首页铺满整窗时只要窗口那么大，不用把 4K 截图整张交给网页内核；动态视频支持 HTTP `Range` 分片流式读取。

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use launcher_core::content::store::STORE_DIR;
use launcher_core::saves::thumb;
use tauri::http::header::{
    ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL, CONTENT_LENGTH, CONTENT_RANGE,
    CONTENT_TYPE, HeaderValue, RANGE,
};
use tauri::http::{Request, Response, StatusCode};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use crate::state::AppState;

pub const SCHEME: &str = "mcl-image";
/// Windows 上自定义协议走 `http://<协议>.localhost`
#[cfg(windows)]
const ORIGIN: &str = "http://mcl-image.localhost";
#[cfg(not(windows))]
const ORIGIN: &str = "mcl-image://localhost";
/// 单张图片最大多少（4K 截图也就十来 MB）
const MAX_BYTES: u64 = 32 * 1024 * 1024;
/// 单个动态视频封面最大多少
const MAX_VIDEO_BYTES: u64 = 64 * 1024 * 1024;
/// 开放式 Range 单次最多下发 4 MiB，避免整视频一次拉满内存
const MAX_RANGE_CHUNK: u64 = 4 * 1024 * 1024;
/// 明确给出 Range 终点时的最大分片上限
const MAX_EXPLICIT_RANGE: u64 = 16 * 1024 * 1024;
/// 界面能要的宽度范围；按 64 像素一档取整，免得每个窗口宽度都生成一张缓存
const MIN_WIDTH: u32 = 64;
const MAX_WIDTH: u32 = 3840;
const WIDTH_STEP: u32 = 64;

/// 从 `w=1280` 这样的查询串里取宽度（取整到 64 的倍数，限制在合理范围）
fn requested_width(query: Option<&str>) -> Option<u32> {
    let value = query?
        .split('&')
        .find_map(|pair| pair.strip_prefix("w="))?
        .parse::<u32>()
        .ok()?;
    let rounded = value.clamp(MIN_WIDTH, MAX_WIDTH).div_ceil(WIDTH_STEP) * WIDTH_STEP;
    Some(rounded.min(MAX_WIDTH))
}

/// 查询串里带 `blur=1`：要预模糊的背景小图（非首页铺在内容浮板后面的世界背景）
fn wants_blur(query: Option<&str>) -> bool {
    query.is_some_and(|q| q.split('&').any(|pair| pair == "blur=1"))
}

/// 登记过的图片：编号 ↔ 路径
#[derive(Default)]
pub struct Images {
    inner: Mutex<Registry>,
}

/// 登记表最大条目数：防止长期运行后无限增长（旧条目按 FIFO 淘汰）
const MAX_REGISTERED_IMAGES: usize = 2048;

#[derive(Default)]
struct Registry {
    by_token: HashMap<String, PathBuf>,
    by_path: HashMap<PathBuf, String>,
    order: VecDeque<String>,
}

impl Images {
    /// 登记一张图片，返回给界面用的地址（同一张图多次登记得到同一个地址）
    pub fn url_for(&self, path: &Path) -> String {
        let mut registry = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let token = match registry.by_path.get(path) {
            Some(token) => token.clone(),
            None => {
                while registry.by_token.len() >= MAX_REGISTERED_IMAGES {
                    let Some(oldest) = registry.order.pop_front() else {
                        break;
                    };
                    if let Some(old_path) = registry.by_token.remove(&oldest) {
                        registry.by_path.remove(&old_path);
                    }
                }
                let token = uuid::Uuid::new_v4().simple().to_string();
                registry.by_path.insert(path.to_path_buf(), token.clone());
                registry.by_token.insert(token.clone(), path.to_path_buf());
                registry.order.push_back(token.clone());
                token
            }
        };
        format!("{ORIGIN}/{token}")
    }

    /// 空闲收缩：仅保留最近 512 条常用映射并归还多余哈希表容量
    pub fn shrink(&self) {
        let mut registry = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        while registry.by_token.len() > 512 {
            let Some(oldest) = registry.order.pop_front() else {
                break;
            };
            if let Some(old_path) = registry.by_token.remove(&oldest) {
                registry.by_path.remove(&old_path);
            }
        }
        registry.by_token.shrink_to_fit();
        registry.by_path.shrink_to_fit();
        registry.order.shrink_to_fit();
    }

    fn lookup(&self, token: &str) -> Option<PathBuf> {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .by_token
            .get(token)
            .cloned()
    }
}

fn content_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "mp4" => Some("video/mp4"),
        "webm" => Some("video/webm"),
        _ => None,
    }
}

/// 嗅探 WebP 前 32 字节头判断是否为动图（RIFF + WEBP + VP8X chunk 且 flags bit 1 = Animation）。
/// 静态 4K WebP 正常生成缩略图与预模糊，不再误当动图绕过缩放。
fn is_animated_webp(path: &Path) -> bool {
    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut header = [0u8; 32];
    let Ok(n) = file.read(&mut header) else {
        return false;
    };
    if n < 21 {
        return false;
    }
    &header[0..4] == b"RIFF"
        && &header[8..12] == b"WEBP"
        && &header[12..16] == b"VP8X"
        && (header[20] & 0x02) != 0
}

fn is_animated_or_video(path: &Path, mime: &str) -> bool {
    match mime {
        "image/gif" | "video/mp4" | "video/webm" => true,
        "image/webp" => is_animated_webp(path),
        _ => false,
    }
}

fn parse_byte_range(header: &str, total: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let spec = header
        .trim()
        .strip_prefix("bytes=")?
        .split(',')
        .next()?
        .trim();
    let (start_str, end_str) = spec.split_once('-')?;
    if start_str.is_empty() {
        let suffix = end_str.trim().parse::<u64>().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        let end = (start + MAX_EXPLICIT_RANGE - 1).min(total - 1);
        return Some((start, end));
    }
    let start = start_str.trim().parse::<u64>().ok()?;
    if start >= total {
        return None;
    }
    let end = if end_str.trim().is_empty() {
        (start + MAX_RANGE_CHUNK - 1).min(total - 1)
    } else {
        let requested = end_str.trim().parse::<u64>().ok()?.min(total - 1);
        if requested < start {
            return None;
        }
        requested.min(start + MAX_EXPLICIT_RANGE - 1)
    };
    Some((start, end))
}

fn response_with_cache(
    status: StatusCode,
    mime: Option<&'static str>,
    body: Vec<u8>,
    cache_control: &'static str,
) -> Response<Vec<u8>> {
    let mut response = Response::new(body);
    *response.status_mut() = status;
    if let Some(mime) = mime {
        response
            .headers_mut()
            .insert(CONTENT_TYPE, HeaderValue::from_static(mime));
    }
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static(cache_control));
    // 界面要在画布上读图片的颜色（随实例变色），得允许跨源读取；能读到的只有登记过的图片
    response
        .headers_mut()
        .insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    response
}

fn response(status: StatusCode, mime: Option<&'static str>, body: Vec<u8>) -> Response<Vec<u8>> {
    response_with_cache(status, mime, body, "no-store")
}

fn read_bounded_file(path: &Path, limit: u64) -> std::io::Result<Vec<u8>> {
    let meta = std::fs::metadata(path)?;
    if meta.len() > limit {
        return Err(std::io::Error::other("文件超过安全上限"));
    }
    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::with_capacity(usize::try_from(meta.len()).unwrap_or(0));
    file.take(limit).read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// 处理 `mcl-image` 请求（在后台线程读文件，不卡界面）。
pub fn handle<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    let token = request.uri().path().trim_start_matches('/').to_owned();
    let width = requested_width(request.uri().query());
    let blur = wants_blur(request.uri().query());
    let range_header = request
        .headers()
        .get(RANGE)
        .and_then(|value| value.to_str().ok())
        .map(ToOwned::to_owned);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let Some(path) = state.images.lookup(&token) else {
            responder.respond(response(StatusCode::NOT_FOUND, None, Vec::new()));
            return;
        };
        let Some(mut mime) = content_type(&path) else {
            responder.respond(response(StatusCode::FORBIDDEN, None, Vec::new()));
            return;
        };
        let mut path = path;
        let mut is_derived_thumb = false;
        if blur && !is_animated_or_video(&path, mime) {
            let cache = state.game().root().join(STORE_DIR).join("thumbs");
            match thumb::blurred_backdrop(&path, &cache) {
                Ok(soft) => {
                    mime = "image/jpeg";
                    path = soft;
                    is_derived_thumb = true;
                }
                // 模糊不了就给原图（界面那边仍是一层压暗的背景，不影响使用）
                Err(error) => tracing::warn!(%error, file = %path.display(), "生成预模糊背景失败"),
            }
        } else if let Some(width) = width
            && !is_animated_or_video(&path, mime)
        {
            let cache = state.game().root().join(STORE_DIR).join("thumbs");
            match thumb::thumbnail(&path, width, &cache) {
                Ok(small) => {
                    // 缩小版是 JPEG，透明底的图是 PNG
                    if small != path {
                        mime = content_type(&small).unwrap_or("image/jpeg");
                        is_derived_thumb = true;
                    }
                    path = small;
                }
                // 缩不了就给原图，不影响显示
                Err(error) => tracing::warn!(%error, file = %path.display(), "生成缩略图失败"),
            }
        }
        let is_video = mime.starts_with("video/");
        let limit = if is_video { MAX_VIDEO_BYTES } else { MAX_BYTES };

        if is_video {
            let meta = match std::fs::metadata(&path) {
                Ok(meta) if meta.len() <= limit => meta,
                Ok(_) => {
                    responder.respond(response(StatusCode::PAYLOAD_TOO_LARGE, None, Vec::new()));
                    return;
                }
                Err(error) => {
                    tracing::warn!(%error, file = %path.display(), "读取视频属性失败");
                    responder.respond(response(StatusCode::NOT_FOUND, None, Vec::new()));
                    return;
                }
            };
            let total = meta.len();
            if let Some(header) = range_header.as_deref() {
                let Some((start, end)) = parse_byte_range(header, total) else {
                    let mut resp = response(StatusCode::RANGE_NOT_SATISFIABLE, None, Vec::new());
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    if let Ok(val) = HeaderValue::from_str(&format!("bytes */{total}")) {
                        resp.headers_mut().insert(CONTENT_RANGE, val);
                    }
                    responder.respond(resp);
                    return;
                };
                let slice_len = end - start + 1;
                let read = std::fs::File::open(&path).and_then(|mut file| {
                    file.seek(SeekFrom::Start(start))?;
                    let mut buf = Vec::with_capacity(usize::try_from(slice_len).unwrap_or(0));
                    file.take(slice_len).read_to_end(&mut buf)?;
                    Ok(buf)
                });
                match read {
                    Ok(bytes) if bytes.is_empty() => {
                        let mut resp =
                            response(StatusCode::RANGE_NOT_SATISFIABLE, None, Vec::new());
                        resp.headers_mut()
                            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                        if let Ok(val) = HeaderValue::from_str(&format!("bytes */{total}")) {
                            resp.headers_mut().insert(CONTENT_RANGE, val);
                        }
                        responder.respond(resp);
                    }
                    Ok(bytes) => {
                        let actual_len = bytes.len();
                        let actual_end = start + (actual_len as u64) - 1;
                        let mut resp = response(StatusCode::PARTIAL_CONTENT, Some(mime), bytes);
                        resp.headers_mut()
                            .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                        if let Ok(val) =
                            HeaderValue::from_str(&format!("bytes {start}-{actual_end}/{total}"))
                        {
                            resp.headers_mut().insert(CONTENT_RANGE, val);
                        }
                        if let Ok(val) = HeaderValue::from_str(&actual_len.to_string()) {
                            resp.headers_mut().insert(CONTENT_LENGTH, val);
                        }
                        responder.respond(resp);
                    }
                    Err(error) => {
                        tracing::warn!(%error, file = %path.display(), "读取视频分片失败");
                        responder.respond(response(StatusCode::NOT_FOUND, None, Vec::new()));
                    }
                }
                return;
            }
        }

        match read_bounded_file(&path, limit) {
            Ok(bytes) => {
                let len = bytes.len();
                // 本地磁盘直读 < 2ms：视频与未缩放原图不进 WebView2 HTTP 内存缓存，小缩略图仅短时缓存 60s
                let cache_control = if !is_video && is_derived_thumb {
                    "private, max-age=60"
                } else {
                    "no-store"
                };
                let mut resp =
                    response_with_cache(StatusCode::OK, Some(mime), bytes, cache_control);
                if is_video {
                    resp.headers_mut()
                        .insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                    if let Ok(val) = HeaderValue::from_str(&len.to_string()) {
                        resp.headers_mut().insert(CONTENT_LENGTH, val);
                    }
                }
                responder.respond(resp);
            }
            Err(error) => {
                tracing::warn!(%error, file = %path.display(), "读图片失败");
                responder.respond(response(StatusCode::NOT_FOUND, None, Vec::new()));
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_image_gets_the_same_opaque_url() {
        let images = Images::default();
        let a = images.url_for(Path::new("D:/game/saves/w/icon.png"));
        let b = images.url_for(Path::new("D:/game/saves/w/icon.png"));
        let c = images.url_for(Path::new("D:/game/screenshots/1.png"));
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert!(!a.contains("game"), "地址里不带路径：{a}");
        let token = a.rsplit('/').next().unwrap();
        assert_eq!(
            images.lookup(token).as_deref(),
            Some(Path::new("D:/game/saves/w/icon.png"))
        );
        assert_eq!(images.lookup("../../etc/passwd"), None);
    }

    #[test]
    fn widths_are_rounded_and_bounded() {
        assert_eq!(requested_width(Some("w=1180")), Some(1216));
        assert_eq!(requested_width(Some("w=1280")), Some(1280));
        assert_eq!(requested_width(Some("x=1&w=10")), Some(64));
        assert_eq!(requested_width(Some("w=99999")), Some(3840));
        assert_eq!(requested_width(Some("w=abc")), None);
        assert_eq!(requested_width(None), None);
        assert!(wants_blur(Some("blur=1")));
        assert!(wants_blur(Some("w=128&blur=1")));
        assert!(!wants_blur(Some("w=1280")));
        assert!(!wants_blur(None));
    }

    #[test]
    fn only_serves_supported_media() {
        assert_eq!(content_type(Path::new("a.PNG")), Some("image/png"));
        assert_eq!(content_type(Path::new("a.jpg")), Some("image/jpeg"));
        assert_eq!(content_type(Path::new("a.webp")), Some("image/webp"));
        assert_eq!(content_type(Path::new("a.gif")), Some("image/gif"));
        assert_eq!(content_type(Path::new("a.mp4")), Some("video/mp4"));
        assert_eq!(content_type(Path::new("a.webm")), Some("video/webm"));
        assert!(is_animated_or_video(Path::new("a.mp4"), "video/mp4"));
        assert!(is_animated_or_video(Path::new("a.gif"), "image/gif"));
        assert!(!is_animated_or_video(Path::new("a.png"), "image/png"));
        assert_eq!(content_type(Path::new("level.dat")), None);
        assert_eq!(content_type(Path::new("noext")), None);
    }

    #[test]
    fn distinguishes_static_and_animated_webp() {
        let dir = tempfile::tempdir().unwrap();
        let static_webp = dir.path().join("static.webp");
        let mut static_header = [0u8; 24];
        static_header[0..4].copy_from_slice(b"RIFF");
        static_header[8..12].copy_from_slice(b"WEBP");
        static_header[12..16].copy_from_slice(b"VP8 ");
        std::fs::write(&static_webp, static_header).unwrap();
        assert!(!is_animated_or_video(&static_webp, "image/webp"));

        let anim_webp = dir.path().join("anim.webp");
        let mut anim_header = [0u8; 24];
        anim_header[0..4].copy_from_slice(b"RIFF");
        anim_header[8..12].copy_from_slice(b"WEBP");
        anim_header[12..16].copy_from_slice(b"VP8X");
        anim_header[20] = 0x02;
        std::fs::write(&anim_webp, anim_header).unwrap();
        assert!(is_animated_or_video(&anim_webp, "image/webp"));
    }

    #[test]
    fn image_registry_enforces_fifo_cap_and_shrinks() {
        let images = Images::default();
        let first = images.url_for(Path::new("D:/shots/0.png"));
        let first_token = first.rsplit('/').next().unwrap().to_owned();
        for i in 1..=(MAX_REGISTERED_IMAGES + 10) {
            let p = PathBuf::from(format!("D:/shots/{i}.png"));
            let _ = images.url_for(&p);
        }
        assert_eq!(images.lookup(&first_token), None);
        images.shrink();
        let last = PathBuf::from(format!("D:/shots/{}.png", MAX_REGISTERED_IMAGES + 10));
        let last_url = images.url_for(&last);
        let last_token = last_url.rsplit('/').next().unwrap();
        assert_eq!(images.lookup(last_token).as_deref(), Some(last.as_path()));
    }

    #[test]
    fn parses_http_byte_ranges_safely() {
        assert_eq!(parse_byte_range("bytes=0-1023", 5000), Some((0, 1023)));
        assert_eq!(parse_byte_range("bytes=0-", 5000), Some((0, 4999)));
        assert_eq!(parse_byte_range("bytes=100-99999", 5000), Some((100, 4999)));
        assert_eq!(parse_byte_range("bytes=-500", 5000), Some((4500, 4999)));
        assert_eq!(parse_byte_range("bytes=5000-", 5000), None);
        assert_eq!(parse_byte_range("bytes=100-50", 5000), None);
        assert_eq!(parse_byte_range("bytes=0-", 0), None);
    }
}
