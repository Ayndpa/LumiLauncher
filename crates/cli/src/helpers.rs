//! CLI 辅助执行函数（整合包导入、加载器安装、Java 定位与进度输出）。

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Instant;

use anyhow::{Context, Result, bail};
use launcher_core::content::claim::{ClaimParams, ClaimSession, ClaimState};
use launcher_core::content::curseforge::CurseForge;
use launcher_core::content::store::{ContentStore, STORE_DIR};
use launcher_core::fs::{safe_join, write_atomic};
use launcher_core::install::{
    InstallError, InstallPhase, InstalledVersion, LoaderContext, LoaderProgress, install_files,
    load_or_fetch_version, loaders, neoforge,
};
use launcher_core::instance::{self, LoaderKind, LoaderRef};
use launcher_core::java::{self, JavaContext, JavaInstall, JavaLocator, JavaRequest};
use launcher_core::meta::{Environment, fetch_manifest, fetch_version_json, rules_allow};
use launcher_core::modpack::{
    self, ImportContext, ImportProgress, ModpackError, PackFormat, PackPlan, curseforge, mrpack,
    multimc,
};
use launcher_core::net::{DownloadError, DownloadItem, DownloadProgress, Downloader, build_client};
use launcher_core::paths::GameDir;
use tokio_util::sync::CancellationToken;

pub(crate) struct ImportOptions {
    pub(crate) name: Option<String>,
    pub(crate) java: Option<PathBuf>,
    pub(crate) dry_run: bool,
    pub(crate) downloads: Option<PathBuf>,
}

/// 读取并检查整合包；CurseForge 包还要联网查清每个文件
pub(crate) async fn inspect_pack(pack: &Path, curseforge: &CurseForge) -> Result<PackPlan> {
    let path = pack.to_path_buf();
    let format = tokio::task::spawn_blocking(move || modpack::detect(&path))
        .await
        .context("检查任务异常结束")??;
    let path = pack.to_path_buf();
    Ok(match format {
        PackFormat::Modrinth => tokio::task::spawn_blocking(move || mrpack::inspect(&path))
            .await
            .context("检查任务异常结束")??,
        PackFormat::CurseForge => {
            let cf_pack = tokio::task::spawn_blocking(move || curseforge::inspect(&path))
                .await
                .context("检查任务异常结束")??;
            curseforge::resolve(&curseforge.http(), curseforge, cf_pack).await?
        }
        PackFormat::MultiMc => tokio::task::spawn_blocking(move || multimc::inspect(&path))
            .await
            .context("检查任务异常结束")??,
    })
}

/// 系统的「下载」文件夹（补件默认盯着这里）
pub(crate) fn default_downloads() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").map(|home| PathBuf::from(home).join("Downloads"))
}

pub(crate) async fn import_pack(
    game: &GameDir,
    pack: &Path,
    options: &ImportOptions,
    concurrency: usize,
) -> Result<()> {
    let started = Instant::now();
    let client = build_client()?;
    let curseforge = CurseForge::from_env(client.clone());
    let plan = inspect_pack(pack, &curseforge).await?;
    let p = &plan.preview;
    println!("整合包：{} {}", p.name, p.version);
    if let Some(summary) = &p.summary {
        println!("  简介：{summary}");
    }
    println!(
        "  Minecraft {} · {}",
        p.game_version,
        p.loader
            .as_ref()
            .map(|l| format!("{} {}", l.kind.label(), l.version))
            .unwrap_or_else(|| "原版".to_owned())
    );
    println!(
        "  要下载 {} 个文件（{:.1} MB），覆盖文件 {} 个；安全检查通过（{} 毫秒）",
        p.file_count,
        p.download_bytes / 1024.0 / 1024.0,
        p.override_count,
        started.elapsed().as_millis()
    );
    if !p.optional_files.is_empty() {
        println!("  可选文件：{}", p.optional_files.join("、"));
    }
    if p.from_modrinth > 0 {
        println!(
            "  有 {} 个文件作者不允许第三方启动器下载，但 Modrinth 上有一模一样的，改从 Modrinth 下载",
            p.from_modrinth
        );
    }
    if !p.manual_files.is_empty() {
        println!(
            "  有 {} 个文件作者不允许第三方启动器下载，要在浏览器里下载：",
            p.manual_files.len()
        );
        for file in &p.manual_files {
            println!(
                "    {}{} · {}（{:.0} KB）\n      {}",
                if file.required { "" } else { "[可选] " },
                file.project_name,
                file.display_name,
                file.size / 1024.0,
                file.page_url.as_deref().unwrap_or("（没有下载页）")
            );
        }
    }
    if options.dry_run {
        return Ok(());
    }

    let vanilla = load_or_fetch_version(game, &p.game_version, &client)
        .await
        .with_context(|| format!("读取 {} 的版本描述失败", p.game_version))?;
    let java = pick_java(options.java.as_deref(), vanilla.required_java())?;
    let downloader =
        Downloader::new(client.clone(), concurrency).with_host_header(curseforge.download_header());
    let cancel = ctrl_c_token();
    let temp_root = game.root().join(".mcl-tmp");
    let session = (!p.manual_files.is_empty()).then(|| {
        let watch: Vec<PathBuf> = options
            .downloads
            .clone()
            .or_else(default_downloads)
            .into_iter()
            .collect();
        for dir in &watch {
            println!("  正在盯着 {}，下载好的文件会自动认领", dir.display());
        }
        ClaimSession::new(
            ClaimParams {
                job_id: "cli".to_owned(),
                title: p.name.clone(),
                files: p.manual_files.clone(),
                watch,
                store: ContentStore::new(game.root().join(STORE_DIR)),
                curseforge: curseforge.clone(),
                move_claimed: false,
            },
            |snapshot| {
                let claimed = snapshot
                    .entries
                    .iter()
                    .filter(|e| e.state == ClaimState::Claimed)
                    .count();
                eprintln!("\r  补件：{claimed}/{} 已认领", snapshot.entries.len());
                if let Some(notice) = &snapshot.notice {
                    eprintln!("  提示：{notice}");
                }
            },
        )
    });
    if let Some(session) = &session {
        let session = session.clone();
        let cancel = cancel.clone();
        tokio::spawn(async move { session.watch(&cancel).await });
    }
    let ctx = ImportContext {
        loader: LoaderContext {
            game,
            client: &client,
            downloader: &downloader,
            java: &java.executable,
            work_dir: &temp_root,
            cancel: &cancel,
        },
        temp_root: &temp_root,
        manual: session.as_deref(),
    };

    let last_print = Mutex::new(Instant::now());
    let resume_key = modpack::file_resume_key(plan.pack_path());
    let result = modpack::import(
        &ctx,
        &plan,
        options.name.as_deref(),
        &resume_key,
        |progress| {
            let (label, done_files, total_files, done_bytes, total_bytes) = match &progress {
                ImportProgress::Loader(LoaderProgress::Processor { index, total, task }) => {
                    eprintln!(
                        "\r  [{:>5.1} 秒] 加载器处理器 {index}/{total}：{task}            ",
                        started.elapsed().as_secs_f64()
                    );
                    return;
                }
                ImportProgress::Loader(
                    LoaderProgress::GameJar(d)
                    | LoaderProgress::Installer(d)
                    | LoaderProgress::Libraries(d),
                ) => (
                    "安装加载器",
                    d.done_files,
                    d.total_files,
                    d.done_bytes,
                    d.total_bytes,
                ),
                ImportProgress::Files(d) => (
                    "整合包文件",
                    d.done_files,
                    d.total_files,
                    d.done_bytes,
                    d.total_bytes,
                ),
                ImportProgress::Overrides => {
                    eprintln!(
                        "\r  [{:>5.1} 秒] 解压覆盖文件                              ",
                        started.elapsed().as_secs_f64()
                    );
                    return;
                }
                ImportProgress::WaitingManual(n) => {
                    eprintln!(
                        "\r  [{:>5.1} 秒] 其他文件都下好了，等你补齐 {n} 个文件",
                        started.elapsed().as_secs_f64()
                    );
                    return;
                }
                ImportProgress::Game(_, d) => (
                    "游戏本体文件",
                    d.done_files,
                    d.total_files,
                    d.done_bytes,
                    d.total_bytes,
                ),
            };
            let mut last = last_print.lock().unwrap_or_else(|e| e.into_inner());
            if last.elapsed().as_millis() < 300 && done_files < total_files {
                return;
            }
            *last = Instant::now();
            eprint!(
                "\r  {label}：{done_files}/{total_files} 个文件  {:.1}/{:.1} MB      ",
                mb(done_bytes),
                mb(total_bytes)
            );
        },
    )
    .await;
    eprintln!();
    if let Some(session) = &session {
        session.close();
    }
    match result {
        Ok(instance) => {
            println!(
                "导入完成，用时 {:.1} 秒。实例名：{}（目录 {}）",
                started.elapsed().as_secs_f64(),
                instance.id,
                instance.game_dir(game)?.display()
            );
            println!("请在 Lumi 桌面端登录 Microsoft 账号后启动实例");
            Ok(())
        }
        Err(ModpackError::Install(InstallError::Processor { task, code, output })) => {
            eprintln!("处理器 {task} 失败（退出码 {code:?}），最后的输出：\n{output}");
            bail!("导入失败，未登记新实例。重新导入时会复用已通过校验的文件")
        }
        Err(ModpackError::Download(DownloadError::Failed(failures))) => {
            for failure in &failures {
                eprintln!("  失败：{} —— {}", failure.path.display(), failure.reason);
            }
            bail!(
                "有 {} 个文件下载失败，未登记新实例。重新导入时会复用已通过校验的文件",
                failures.len()
            )
        }
        Err(error) => {
            Err(error).context("导入失败，未登记新实例。重新导入时会复用已通过校验的文件")
        }
    }
}

/// 游戏目录转成绝对路径：游戏进程的工作目录会切过去，类路径里的相对路径就失效了
pub(crate) fn game_dir_from(path: &Path) -> Result<GameDir> {
    let absolute = std::path::absolute(path)
        .with_context(|| format!("无法解析游戏目录 {}", path.display()))?;
    let game = GameDir::new(absolute);
    // 和启动器一样：早先放在 versions/<实例名>/ 的实例先搬到 instances/
    let report = instance::migrate_legacy(&game);
    if report.moved > 0 || report.failed > 0 {
        eprintln!(
            "老实例搬到 instances/：搬了 {} 个，没搬成 {} 个（被占用，下次再搬）",
            report.moved, report.failed
        );
    }
    Ok(game)
}

pub(crate) async fn install_java(
    game: &GameDir,
    request: &JavaRequest,
    use_system: bool,
    concurrency: usize,
) -> Result<JavaInstall> {
    let client = build_client()?;
    let downloader = Downloader::new(client.clone(), concurrency);
    let locator = JavaLocator {
        use_system,
        ..JavaLocator::for_game(game.root())
    };
    let cancel = CancellationToken::new();
    let ctx = JavaContext {
        locator: &locator,
        client: &client,
        downloader: &downloader,
        cancel: &cancel,
    };
    let started = Instant::now();
    let last_print = Mutex::new(Instant::now());
    let found = java::find_or_install(&ctx, request, |p| {
        let mut last = last_print.lock().unwrap_or_else(|e| e.into_inner());
        if last.elapsed().as_millis() >= 1000 || p.done_files == p.total_files {
            *last = Instant::now();
            println!(
                "  下载 Java {}：{}/{} 个文件，{:.1}/{:.1} MB",
                request.major,
                p.done_files,
                p.total_files,
                p.done_bytes as f64 / 1e6,
                p.total_bytes as f64 / 1e6
            );
        }
    })
    .await
    .context("准备 Java 失败")?;
    println!(
        "Java {}（{}，来源：{}），用时 {:.1} 秒",
        found.version,
        found.executable.display(),
        found.origin.label(),
        started.elapsed().as_secs_f64()
    );
    Ok(found)
}

pub(crate) fn list_java() {
    let started = Instant::now();
    let installs = java::scan(&[], &[]);
    println!(
        "找到 {} 个 Java（用时 {} 毫秒）：",
        installs.len(),
        started.elapsed().as_millis()
    );
    for install in &installs {
        println!(
            "  Java {:<3} {:<14} {}  {}  [{}]",
            install.major,
            install.version,
            if install.is_64bit { "64 位" } else { "32 位" },
            install.home.display(),
            install.origin.label()
        );
    }
}

pub(crate) async fn list_neoforge(game_version: Option<&str>, limit: usize) -> Result<()> {
    let started = Instant::now();
    let versions = neoforge::fetch_versions(&build_client()?)
        .await
        .context("获取 NeoForge 版本列表失败")?;
    let matching: Vec<_> = versions
        .iter()
        .filter(|v| game_version.is_none_or(|g| v.game_version == g))
        .collect();
    println!(
        "共 {} 个 NeoForge 版本，符合条件 {} 个（用时 {:.1} 秒）",
        versions.len(),
        matching.len(),
        started.elapsed().as_secs_f64()
    );
    for v in matching.iter().take(limit) {
        println!(
            "  {:<16} Minecraft {:<8} {}",
            v.version,
            v.game_version,
            if v.stable { "正式版" } else { "测试版" }
        );
    }
    Ok(())
}

/// `latest` → 这个游戏版本最新的 NeoForge；写了具体版本号就检查它和游戏版本对得上
pub(crate) async fn resolve_neoforge(game_version: &str, requested: &str) -> Result<String> {
    if requested != "latest" {
        let expected = neoforge::game_version_of(requested)
            .with_context(|| format!("认不出 NeoForge 版本号 {requested}"))?;
        if expected != game_version {
            bail!("NeoForge {requested} 对应的是 Minecraft {expected}，不是 {game_version}");
        }
        return Ok(requested.to_owned());
    }
    let versions = neoforge::fetch_versions(&build_client()?)
        .await
        .context("获取 NeoForge 版本列表失败")?;
    let latest = neoforge::latest_for(&versions, game_version)
        .with_context(|| format!("Minecraft {game_version} 没有可用的 NeoForge"))?;
    println!("NeoForge 最新版：{}", latest.version);
    Ok(latest.version.clone())
}

/// 安装 NeoForge（已装好时瞬间返回），返回版本 ID
pub(crate) async fn install_neoforge(
    game: &GameDir,
    loader_version: &str,
    concurrency: usize,
    java_override: Option<&Path>,
) -> Result<String> {
    let game_version = neoforge::game_version_of(loader_version)
        .with_context(|| format!("认不出 NeoForge 版本号 {loader_version}"))?;
    let loader = LoaderRef {
        kind: LoaderKind::NeoForge,
        version: loader_version.to_owned(),
    };
    install_loader(game, &game_version, &loader, concurrency, java_override).await
}

pub(crate) async fn install_loader(
    game: &GameDir,
    game_version: &str,
    loader: &LoaderRef,
    concurrency: usize,
    java_override: Option<&Path>,
) -> Result<String> {
    loaders::validate(game_version, loader)?;
    if loaders::is_installed(game, game_version, loader) {
        return Ok(loader.version_id(game_version));
    }
    let client = build_client()?;
    let java = if loader.kind.uses_processor() {
        let vanilla = load_or_fetch_version(game, game_version, &client)
            .await
            .with_context(|| format!("读取 {game_version} 的版本描述失败"))?;
        Some(pick_java(java_override, vanilla.required_java())?)
    } else {
        None
    };
    let label = loader.kind.label();
    let downloader = Downloader::new(client.clone(), concurrency);
    let cancel = ctrl_c_token();
    let work_dir = game.root().join(".mcl-tmp");
    let ctx = LoaderContext {
        game,
        client: &client,
        downloader: &downloader,
        java: java
            .as_ref()
            .map_or_else(|| Path::new(""), |j| j.executable.as_path()),
        work_dir: &work_dir,
        cancel: &cancel,
    };

    let started = Instant::now();
    let last_print = Mutex::new(Instant::now());
    let result = loaders::install(&ctx, game_version, loader, |progress| {
        let (label, p) = match progress {
            LoaderProgress::GameJar(p) => ("原版客户端", p),
            LoaderProgress::Installer(p) => ("加载器安装器", p),
            LoaderProgress::Libraries(p) => ("安装用的库", p),
            LoaderProgress::Processor { index, total, task } => {
                eprintln!(
                    "\r  [{:>5.1} 秒] 处理器 {index}/{total}：{task}            ",
                    started.elapsed().as_secs_f64()
                );
                return;
            }
        };
        let mut last = last_print.lock().unwrap_or_else(|e| e.into_inner());
        if last.elapsed().as_millis() < 300 && p.done_files < p.total_files {
            return;
        }
        *last = Instant::now();
        eprint!(
            "\r  {label}：{}/{} 个文件  {:.1}/{:.1} MB    ",
            p.done_files,
            p.total_files,
            mb(p.done_bytes),
            mb(p.total_bytes)
        );
    })
    .await;
    match result {
        Ok(id) => {
            let secs = started.elapsed().as_secs_f64();
            if secs > 1.0 {
                eprintln!();
                println!(
                    "{label} {} 安装完成，用时 {secs:.1} 秒，版本名 {id}",
                    loader.version
                );
            }
            Ok(id)
        }
        Err(InstallError::Processor { task, code, output }) => {
            eprintln!("\n处理器 {task} 失败（退出码 {code:?}），最后的输出：\n{output}");
            bail!("{label} 安装失败")
        }
        Err(InstallError::Download(DownloadError::Cancelled)) => bail!("已取消"),
        Err(error) => Err(error).with_context(|| format!("{label} 安装失败")),
    }
}

/// 读版本描述 → 补全全部文件。`quick` 为真时已存在的文件只比大小（启动前用）。
pub(crate) async fn install_version(
    game: &GameDir,
    id: &str,
    concurrency: usize,
    quick: bool,
) -> Result<InstalledVersion> {
    let client = build_client()?;
    let version = load_or_fetch_version(game, id, &client)
        .await
        .with_context(|| format!("读取 {id} 的版本描述失败"))?;
    let downloader = Downloader::new(client, concurrency).quick_verify(quick);
    let env = Environment::current();
    let cancel = ctrl_c_token();

    let started = Instant::now();
    let last_print = Mutex::new(Instant::now());
    let result = install_files(version, game, &env, &downloader, &cancel, |phase, p| {
        let mut last = last_print.lock().unwrap_or_else(|e| e.into_inner());
        if last.elapsed().as_millis() < 300 && p.done_files < p.total_files {
            return;
        }
        *last = Instant::now();
        let label = match phase {
            InstallPhase::AssetIndex => "资源索引",
            InstallPhase::Files => "补全文件",
            InstallPhase::Natives => "解压本地库",
        };
        let secs = started.elapsed().as_secs_f64().max(0.001);
        eprint!(
            "\r  {label}：{}/{} 个文件  {:.1}/{:.1} MB  {:.1} MB/s    ",
            p.done_files,
            p.total_files,
            mb(p.done_bytes),
            mb(p.total_bytes),
            mb(p.done_bytes) / secs
        );
    })
    .await;
    eprintln!();
    match result {
        Ok(installed) => Ok(installed),
        Err(InstallError::Download(DownloadError::Cancelled)) => bail!("已取消"),
        Err(InstallError::Download(DownloadError::Failed(failures))) => {
            for failure in &failures {
                eprintln!("  失败：{} —— {}", failure.path.display(), failure.reason);
            }
            bail!("有 {} 个文件下载失败", failures.len())
        }
        Err(error) => Err(error).context("补全文件失败"),
    }
}

pub(crate) fn pick_java(chosen: Option<&Path>, required: u32) -> Result<JavaInstall> {
    if let Some(path) = chosen {
        // 允许传 java.exe 或 Java 主目录
        let home = java::home_of(path);
        return java::inspect(&home, java::JavaOrigin::Manual)
            .with_context(|| format!("{} 不是可用的 Java 目录", path.display()));
    }
    let installs = java::scan(&[], &[]);
    match java::select(&installs, required) {
        Some(found) => Ok(found.clone()),
        None => bail!(
            "没找到能用的 Java {required}（找到 {} 个其他版本）。可以用 --java 指定，或先装一个",
            installs.len()
        ),
    }
}

/// Ctrl+C 时取消，已下载的部分保留
pub(crate) fn ctrl_c_token() -> CancellationToken {
    let cancel = CancellationToken::new();
    let on_ctrl_c = cancel.clone();
    tokio::spawn(async move {
        if tokio::signal::ctrl_c().await.is_ok() {
            eprintln!("\n正在取消……已下载的部分会保留，下次接着下");
            on_ctrl_c.cancel();
        }
    });
    cancel
}

pub(crate) async fn list_versions(snapshots: bool, limit: usize) -> Result<()> {
    let started = Instant::now();
    let client = build_client()?;
    let manifest = fetch_manifest(&client).await.context("获取版本清单失败")?;
    println!(
        "最新正式版：{}    最新快照：{}    （共 {} 个版本，用时 {:.1} 秒）",
        manifest.latest.release,
        manifest.latest.snapshot,
        manifest.versions.len(),
        started.elapsed().as_secs_f64()
    );
    for entry in manifest
        .versions
        .iter()
        .filter(|v| snapshots || v.is_release())
        .take(limit)
    {
        let date = entry
            .release_time
            .as_deref()
            .and_then(|t| t.get(..10))
            .unwrap_or("");
        println!("  {:<14} {:<10} {}", entry.id, entry.kind, date);
    }
    Ok(())
}

pub(crate) async fn fetch_version(id: &str, game_dir: &Path, concurrency: usize) -> Result<()> {
    let client = build_client()?;
    let manifest = fetch_manifest(&client).await.context("获取版本清单失败")?;
    let Some(entry) = manifest.find(id) else {
        bail!("版本清单里没有 {id}");
    };

    let (version, raw) = fetch_version_json(&client, entry).await?;
    let version_dir = safe_join(&game_dir.join("versions"), id)?;
    let json_path = version_dir.join(format!("{id}.json"));
    write_atomic(&json_path, &raw)?;
    println!(
        "版本描述文件已保存（SHA-1 校验通过）：{}",
        json_path.display()
    );

    let Some(client_jar) = version.downloads.as_ref().and_then(|d| d.client.as_ref()) else {
        bail!("{id} 没有客户端下载信息");
    };
    let item = DownloadItem {
        urls: vec![client_jar.url.clone()],
        path: version_dir.join(format!("{id}.jar")),
        sha1: client_jar.sha1.clone(),
        size: client_jar.size,
        ..Default::default()
    };
    run_downloads(&[item], concurrency).await?;
    println!("客户端已下载并校验");

    let env = Environment::current();
    let allowed = version
        .libraries
        .iter()
        .filter(|l| rules_allow(l.rules.as_deref(), &env))
        .count();
    println!();
    println!(
        "版本：{}（{}）",
        version.id,
        version.kind.as_deref().unwrap_or("未知类型")
    );
    println!(
        "主类：{}",
        version.main_class.as_deref().unwrap_or("（无）")
    );
    println!("需要 Java：{}", version.required_java());
    println!(
        "资源索引：{}",
        version
            .asset_index
            .as_ref()
            .map_or("（无）", |a| a.id.as_str())
    );
    println!(
        "依赖库：共 {} 个，当前系统（{} {}）需要 {} 个",
        version.libraries.len(),
        env.os_name,
        env.os_arch,
        allowed
    );
    Ok(())
}

/// 下载一批文件，在终端里显示进度；按 Ctrl+C 安全取消（已下的部分下次续传）。
pub(crate) async fn run_downloads(items: &[DownloadItem], concurrency: usize) -> Result<()> {
    let cancel = ctrl_c_token();
    let started = Instant::now();
    let last_print = Mutex::new(Instant::now());
    let print = |p: DownloadProgress, force: bool| {
        let mut last = last_print.lock().unwrap_or_else(|e| e.into_inner());
        if !force && last.elapsed().as_millis() < 300 {
            return;
        }
        *last = Instant::now();
        let secs = started.elapsed().as_secs_f64().max(0.001);
        eprint!(
            "\r  {}/{} 个文件  {:.1}/{:.1} MB  {:.1} MB/s    ",
            p.done_files,
            p.total_files,
            mb(p.done_bytes),
            mb(p.total_bytes),
            mb(p.done_bytes) / secs
        );
    };

    let downloader = Downloader::new(build_client()?, concurrency);
    let result = downloader
        .download_all(items, &cancel, |p| print(p, false))
        .await;
    eprintln!();
    match result {
        Ok(report) => {
            println!(
                "下载 {} 个，跳过 {} 个（已存在且校验通过），收到 {:.1} MB，用时 {:.1} 秒",
                report.downloaded,
                report.skipped,
                mb(report.bytes_received),
                started.elapsed().as_secs_f64()
            );
            Ok(())
        }
        Err(DownloadError::Cancelled) => bail!("已取消"),
        Err(DownloadError::Failed(failures)) => {
            for failure in &failures {
                eprintln!("  失败：{} —— {}", failure.path.display(), failure.reason);
            }
            bail!("有 {} 个文件下载失败", failures.len())
        }
    }
}

pub(crate) fn mb(bytes: u64) -> f64 {
    bytes as f64 / 1024.0 / 1024.0
}
