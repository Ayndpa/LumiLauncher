//! 给 Java 进程的游戏参数只经过本次启动的标准输入管道。

use std::io;
use std::path::Path;
use std::time::Duration;

use tempfile::TempDir;
use tokio::io::AsyncWriteExt;
use tokio::process::Child;
use tokio_util::sync::CancellationToken;

use super::args::LaunchArguments;
use lumi_foundation::redact::Secret;

pub(super) const MAIN: &str = "com.lumilauncher.bootstrap.SessionPipe";
const CLASS: &[u8] = include_bytes!("../data/java/SessionPipe.class");
const MAX_ARGUMENTS: usize = 4096;
const MAX_BYTES: usize = 1024 * 1024;
const HANDOFF_TIMEOUT: Duration = Duration::from_secs(15);

/// Java 从此目录加载 Lumi 自己的类。目录只含发布时嵌入的 class，不写游戏参数。
pub(super) fn stage() -> io::Result<TempDir> {
    let dir = tempfile::Builder::new().prefix("lumi-game-").tempdir()?;
    let package = dir.path().join("com/lumilauncher/bootstrap");
    std::fs::create_dir_all(&package)?;
    std::fs::write(package.join("SessionPipe.class"), CLASS)?;
    Ok(dir)
}

/// 最后一个显式类路径是 Java 实际使用的类路径。加入引导类后保留原条目顺序。
pub(super) fn jvm_args(launch: &LaunchArguments, bootstrap: &Path) -> Vec<String> {
    let args = &launch.jvm;
    let mut result = args.clone();
    let mut options = args.iter().enumerate().rev();
    let bridge = bootstrap.to_string_lossy();
    let separator = if cfg!(windows) { ';' } else { ':' };
    if let Some((index, flag)) = options.find(|(_, arg)| {
        matches!(arg.as_str(), "-cp" | "-classpath" | "--class-path")
            || arg.starts_with("--class-path=")
    }) {
        if let Some(classpath) = flag.strip_prefix("--class-path=") {
            result[index] = format!("--class-path={bridge}{separator}{classpath}");
        } else if let Some(classpath) = result.get_mut(index + 1) {
            *classpath = format!("{bridge}{separator}{classpath}");
        }
    } else {
        result.extend(["-cp".to_owned(), format!("{bridge}{separator}.")]);
    }
    if needs_bootstraplauncher_export(launch) {
        result.push(
            "--add-exports=cpw.mods.bootstraplauncher/cpw.mods.bootstraplauncher=ALL-UNNAMED"
                .to_owned(),
        );
    }
    result.push(MAIN.to_owned());
    result
}

/// 当使用 JPMS `-p` / `--module-path` 启动 `BootstrapLauncher`（覆盖 Forge 1.17.1 `0.1.17`、
/// 1.18.2 `1.0.0` 及后续全系列）时，自动补全跨模块导出避免 `IllegalAccessException`。
fn needs_bootstraplauncher_export(launch: &LaunchArguments) -> bool {
    if launch.main != "cpw.mods.bootstraplauncher.BootstrapLauncher" {
        return false;
    }
    let has_module_path = launch.jvm.iter().any(|arg| {
        matches!(arg.as_str(), "-p" | "--module-path") || arg.starts_with("--module-path=")
    });
    let already_exported = launch.jvm.iter().any(|arg| {
        arg.contains("cpw.mods.bootstraplauncher/cpw.mods.bootstraplauncher=ALL-UNNAMED")
    });
    has_module_path && !already_exported
}

pub(super) fn payload(launch: &LaunchArguments) -> io::Result<Secret<Vec<u8>>> {
    let args = launch.game.expose();
    let values = std::iter::once(&launch.main).chain(args);
    let size = values.clone().fold(4usize, |size, value| {
        size.saturating_add(4).saturating_add(value.len())
    });
    if args.len() > MAX_ARGUMENTS || size > MAX_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "game arguments exceed the launch pipe limit",
        ));
    }
    let mut bytes = Vec::with_capacity(size);
    bytes.extend_from_slice(&(args.len() as u32).to_be_bytes());
    for value in values {
        bytes.extend_from_slice(&(value.len() as u32).to_be_bytes());
        bytes.extend_from_slice(value.as_bytes());
    }
    Ok(Secret::new(bytes))
}

pub(super) async fn send(
    child: &mut Child,
    payload: &Secret<Vec<u8>>,
    stop: &CancellationToken,
) -> io::Result<()> {
    let mut pipe = child
        .stdin
        .take()
        .ok_or_else(|| io::Error::other("missing game launch pipe"))?;
    let write = async {
        pipe.write_all(payload.expose()).await?;
        pipe.shutdown().await
    };
    tokio::select! {
        biased;
        () = stop.cancelled() => Err(io::ErrorKind::Interrupted.into()),
        result = tokio::time::timeout(HANDOFF_TIMEOUT, write) => {
            result.map_err(|_| io::ErrorKind::TimedOut)?
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_class_targets_java_7_or_older_bytecode() {
        assert!(CLASS.len() >= 8);
        assert_eq!(&CLASS[0..4], &[0xCA, 0xFE, 0xBA, 0xBE]);
        let major = u16::from_be_bytes([CLASS[6], CLASS[7]]);
        assert!(
            major <= 51,
            "SessionPipe.class 主版本应不超过 Java 7 (51)，实际为 {major}"
        );
    }

    #[test]
    fn adds_bootstraplauncher_export_for_all_jpms_module_versions() {
        for jar in [
            "libraries/cpw/mods/bootstraplauncher/0.1.17/bootstraplauncher-0.1.17.jar",
            "libraries/cpw/mods/bootstraplauncher/1.0.0/bootstraplauncher-1.0.0.jar",
            "libraries/cpw/mods/bootstraplauncher/2.0.2/bootstraplauncher-2.0.2.jar",
        ] {
            let launch = LaunchArguments {
                jvm: vec!["-p".to_owned(), jar.to_owned()],
                main: "cpw.mods.bootstraplauncher.BootstrapLauncher".to_owned(),
                game: Secret::new(Vec::new()),
            };
            let args = jvm_args(&launch, Path::new("/tmp/bridge"));
            assert!(args.iter().any(|a| {
                a == "--add-exports=cpw.mods.bootstraplauncher/cpw.mods.bootstraplauncher=ALL-UNNAMED"
            }));
        }
    }
}
