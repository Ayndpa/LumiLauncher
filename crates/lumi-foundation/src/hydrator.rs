//! 本地内容水合抽象 Trait：斩断 `lumi-net -> lumi-storage / content` 跨层耦合。
//!
//! `lumi-net` 仅通过 [`Hydrator`] 查询与物化带强哈希的本地缓存对象；
//! 具体的 SQLite 倒排索引与 CAS v2 仓库实现由 `lumi-storage` 注入。

use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;

use tokio_util::sync::CancellationToken;

/// 一次本地水合请求的纯元数据描述。
#[derive(Debug, Clone)]
pub struct HydrateRequest {
    pub target: PathBuf,
    pub sha1: Option<String>,
    pub sha256: Option<String>,
    pub size: Option<u64>,
}

/// 异步对象安全水合接口（允许 `Arc<dyn Hydrator>` 注入下载引擎）。
pub trait Hydrator: Send + Sync {
    /// 更新本地游戏根目录与外部只读参考根目录。
    fn set_roots(&self, game_root: PathBuf, external_roots: Vec<PathBuf>);

    /// 仅更新外部只读参考根目录列表。
    fn set_external_roots(&self, external_roots: Vec<PathBuf>);

    /// 若本地已有通过强哈希校验的副本，则物化至 `req.target` 并返回字节数。
    fn try_hydrate<'a>(
        &'a self,
        req: &'a HydrateRequest,
        cancel: &'a CancellationToken,
    ) -> Pin<Box<dyn Future<Output = Option<u64>> + Send + 'a>>;

    /// 下载落盘校验通过后异步登记到本机倒排索引，绝不阻塞 Tokio 工作线程。
    fn record_file_async(
        &self,
        path: PathBuf,
        sha1: String,
        size: u64,
    ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>>;

    /// 同步登记文件至本机倒排索引。
    fn record_file(&self, path: &Path, sha1: &str, size: u64);
}

/// 零依赖空实现：供 `lumi-net` 独立单元测试或无持久化场景使用。
#[derive(Debug, Default)]
pub struct NoopHydrator;

impl Hydrator for NoopHydrator {
    fn set_roots(&self, _game_root: PathBuf, _external_roots: Vec<PathBuf>) {}

    fn set_external_roots(&self, _external_roots: Vec<PathBuf>) {}

    fn try_hydrate<'a>(
        &'a self,
        _req: &'a HydrateRequest,
        _cancel: &'a CancellationToken,
    ) -> Pin<Box<dyn Future<Output = Option<u64>> + Send + 'a>> {
        Box::pin(async { None })
    }

    fn record_file_async(
        &self,
        _path: PathBuf,
        _sha1: String,
        _size: u64,
    ) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
        Box::pin(async {})
    }

    fn record_file(&self, _path: &Path, _sha1: &str, _size: u64) {}
}
