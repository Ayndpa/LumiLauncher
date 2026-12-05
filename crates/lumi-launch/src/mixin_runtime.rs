//! LaunchWrapper（1.6–1.12.2）时代多份 Mixin 运行时的类路径择优。
//!
//! 版本 JSON 里的 LiteLoader 自带一整份 `org.spongepowered.asm`（1.8.9 是 Mixin 0.5.3），
//! 而 EntityCulling 等模组在自己的 jar 里打包了更新的 Mixin（0.7.11），通过 `TweakClass:
//! org.spongepowered.asm.launch.MixinTweaker` 被 FML 追加到类加载路径的末尾。
//! `org.spongepowered.asm.launch.*` 被排除在 `LaunchClassLoader` 之外、交给系统类加载器按
//! classpath 顺序解析：LiteLoader 在启动 classpath 上，于是旧版先到、`MixinBootstrap` 单例被钉死，
//! 模组按 Java 8 编译的 mixin 类全部被判 `Unsupported mixin class version 52` 丢弃。
//!
//! 修法：从自带最新 Mixin 的模组 jar 里只抽出 `org/spongepowered/**`，生成一个小的运行时 jar，
//! 插到 classpath 上第一个旧版提供者之前，让新版 Mixin 抢到单例。只抽 Mixin 本身而不把整个模组
//! jar 放上 classpath，是因为 FML 会扫描 classpath 找模组，同一个模组出现两次会报重复。

use std::fs::File;
use std::io::{self, Cursor};
use std::path::{Path, PathBuf};

use lumi_content::jar_probe::{bundled_mixin_runtime, compare_mixin_versions};
use lumi_content::mod_scan::scan_mod_files;
use lumi_foundation::fs::write_atomic;
use lumi_instance::META_DIR;
use zip::{ZipArchive, ZipWriter};

const LAUNCHWRAPPER_MAIN: &str = "net.minecraft.launchwrapper.Launch";
const MIXIN_PACKAGE_PREFIX: &str = "org/spongepowered/";
const RUNTIME_DIR: &str = "mixin-runtime";

/// 一次启动的 Mixin 运行时择优结果。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MixinRuntimeOverride {
    /// 生成的只含 `org/spongepowered/**` 的运行时 jar
    pub runtime_jar: PathBuf,
    /// 插入 classpath 的位置（第一个旧版提供者之前）
    pub insert_at: usize,
    /// 写进启动记录与诊断包的说明
    pub note: String,
}

/// 计划并生成 Mixin 运行时覆盖。不是 LaunchWrapper 版本、classpath 上没有自带 Mixin 的库、
/// 或模组自带的 Mixin 不比它新时返回 `None`。
pub fn plan(
    classpath: &[PathBuf],
    main_class: Option<&str>,
    game_dir: &Path,
    game_version: &str,
) -> Option<MixinRuntimeOverride> {
    if main_class != Some(LAUNCHWRAPPER_MAIN) {
        return None;
    }
    // classpath 上第一个自带 Mixin 运行时的库（按顺序先到先得）
    let (insert_at, cp_jar, cp_version) = classpath.iter().enumerate().find_map(|(i, path)| {
        let version = bundled_mixin_runtime(path).ok()??;
        Some((i, path, version))
    })?;
    let cp_version = cp_version?;

    // 已启用模组里自带的最新 Mixin
    let (mod_jar, mod_version) = scan_mod_files(game_dir, Some(game_version))
        .into_iter()
        .filter(|m| m.enabled && !m.is_litemod)
        .filter_map(|m| {
            let version = bundled_mixin_runtime(&m.path).ok()??;
            version.map(|v| (m.path, v))
        })
        .max_by(|a, b| compare_mixin_versions(&a.1, &b.1))?;
    if !compare_mixin_versions(&cp_version, &mod_version).is_lt() {
        return None;
    }

    let runtime_jar = match write_runtime_jar(&mod_jar, &mod_version, game_dir) {
        Ok(path) => path,
        Err(error) => {
            tracing::warn!(%error, "生成 Mixin 运行时 jar 失败，按原 classpath 启动");
            return None;
        }
    };
    let file_name = |p: &Path| {
        p.file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let note = format!(
        "Mixin 运行时：优先使用 {} 自带的 Mixin {mod_version}（原先会先加载 {} 自带的 Mixin {cp_version}）",
        file_name(&mod_jar),
        file_name(cp_jar),
    );
    tracing::info!("{note}");
    Some(MixinRuntimeOverride {
        runtime_jar,
        insert_at,
        note,
    })
}

/// 从模组 jar 抽出 `org/spongepowered/**` 写到实例的 `Lumi/mixin-runtime/` 下（同版本同大小复用）。
fn write_runtime_jar(mod_jar: &Path, version: &str, game_dir: &Path) -> io::Result<PathBuf> {
    let source_len = std::fs::metadata(mod_jar)?.len();
    let safe_version: String = version
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let target = game_dir
        .join(META_DIR)
        .join(RUNTIME_DIR)
        .join(format!("mixin-{safe_version}-{source_len}.jar"));
    if target.is_file() {
        return Ok(target);
    }

    let mut archive = ZipArchive::new(File::open(mod_jar)?).map_err(io::Error::other)?;
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let mut copied = 0usize;
    for idx in 0..archive.len() {
        let entry = archive.by_index_raw(idx).map_err(io::Error::other)?;
        if entry.is_dir()
            || !entry
                .name_raw()
                .starts_with(MIXIN_PACKAGE_PREFIX.as_bytes())
        {
            continue;
        }
        writer.raw_copy_file(entry).map_err(io::Error::other)?;
        copied += 1;
    }
    if copied == 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "模组 jar 里没有 Mixin 类",
        ));
    }
    let bytes = writer.finish().map_err(io::Error::other)?.into_inner();
    write_atomic(&target, &bytes).map_err(io::Error::other)?;
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn write_jar(path: &Path, files: &[(&str, &[u8])]) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut zip = ZipWriter::new(File::create(path).unwrap());
        for (name, bytes) in files {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    fn bootstrap(version: &str) -> Vec<u8> {
        let utf8s = [
            "org/spongepowered/asm/launch/MixinBootstrap",
            "VERSION",
            version,
        ];
        let mut out = vec![0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, 52];
        out.extend_from_slice(&u16::try_from(utf8s.len() + 1).unwrap().to_be_bytes());
        for s in utf8s {
            out.push(1);
            out.extend_from_slice(&u16::try_from(s.len()).unwrap().to_be_bytes());
            out.extend_from_slice(s.as_bytes());
        }
        out
    }

    fn mixin_jar(path: &Path, version: &str, extra: &[(&str, &[u8])]) {
        let boot = bootstrap(version);
        let mut files: Vec<(&str, &[u8])> = vec![
            (
                "org/spongepowered/asm/launch/MixinTweaker.class",
                b"tweaker",
            ),
            ("org/spongepowered/asm/launch/MixinBootstrap.class", &boot),
        ];
        files.extend_from_slice(extra);
        write_jar(path, &files);
    }

    /// 1.8.9：classpath = [launchwrapper, liteloader(Mixin 0.5.3), 1.8.9.jar]；
    /// mods/ 里 EntityCulling 自带 Mixin 0.7.11 → 运行时 jar 插到 LiteLoader 之前，只含 Mixin 类。
    #[test]
    fn prefers_newer_mod_mixin_over_liteloader_and_extracts_only_mixin_classes() {
        let dir = tempfile::tempdir().unwrap();
        let libs = dir.path().join("libraries");
        let launchwrapper = libs.join("launchwrapper-1.12.jar");
        write_jar(
            &launchwrapper,
            &[("net/minecraft/launchwrapper/Launch.class", b"x")],
        );
        let liteloader = libs.join("liteloader-1.8.9-SNAPSHOT.jar");
        mixin_jar(&liteloader, "0.5.3", &[]);
        let client = libs.join("1.8.9.jar");
        write_jar(&client, &[("net/minecraft/client/main/Main.class", b"x")]);
        let classpath = vec![launchwrapper, liteloader.clone(), client];

        let game_dir = dir.path().join("instance");
        mixin_jar(
            &game_dir.join("mods/entityculling-forge-mc1.8.9-1.5.0.jar"),
            "0.7.11-SNAPSHOT",
            &[
                ("mcmod.info", b"[]"),
                ("dev/tr7zw/entityculling/EntityCullingMod.class", b"mod"),
            ],
        );
        // 停用的、更新的 Mixin 不算
        mixin_jar(&game_dir.join("mods/disabled.jar.disabled"), "0.8.5", &[]);

        let plan = plan(&classpath, Some(LAUNCHWRAPPER_MAIN), &game_dir, "1.8.9")
            .expect("应优先使用模组自带的 0.7.11");
        assert_eq!(plan.insert_at, 1, "插在 LiteLoader 之前");
        assert!(plan.note.contains("0.7.11-SNAPSHOT"));
        assert!(plan.note.contains("liteloader-1.8.9-SNAPSHOT.jar"));
        assert!(plan.runtime_jar.starts_with(game_dir.join(META_DIR)));

        let mut runtime = ZipArchive::new(File::open(&plan.runtime_jar).unwrap()).unwrap();
        let names: Vec<String> = (0..runtime.len())
            .map(|i| runtime.by_index(i).unwrap().name().unwrap().into_owned())
            .collect();
        assert!(
            names.iter().all(|n| n.starts_with(MIXIN_PACKAGE_PREFIX)),
            "{names:?}"
        );
        assert_eq!(
            bundled_mixin_runtime(&plan.runtime_jar).unwrap(),
            Some(Some("0.7.11-SNAPSHOT".to_owned()))
        );

        // 第二次启动复用已生成的 jar
        let again = super::plan(&classpath, Some(LAUNCHWRAPPER_MAIN), &game_dir, "1.8.9").unwrap();
        assert_eq!(again.runtime_jar, plan.runtime_jar);
    }

    #[test]
    fn leaves_classpath_alone_when_not_needed() {
        let dir = tempfile::tempdir().unwrap();
        let liteloader = dir.path().join("libraries/liteloader.jar");
        mixin_jar(&liteloader, "0.7.11", &[]);
        let game_dir = dir.path().join("instance");
        mixin_jar(&game_dir.join("mods/old.jar"), "0.7.10", &[]);
        let classpath = vec![liteloader];

        // 库里的 Mixin 已经不旧
        assert!(plan(&classpath, Some(LAUNCHWRAPPER_MAIN), &game_dir, "1.12.2").is_none());
        // 不是 LaunchWrapper（ModLauncher / Fabric 自己管 Mixin）
        mixin_jar(&game_dir.join("mods/new.jar"), "0.8.7", &[]);
        assert!(
            plan(
                &classpath,
                Some("cpw.mods.bootstraplauncher.BootstrapLauncher"),
                &game_dir,
                "1.20.1"
            )
            .is_none()
        );
        // classpath 上没有任何 Mixin 提供者
        assert!(plan(&[], Some(LAUNCHWRAPPER_MAIN), &game_dir, "1.12.2").is_none());
    }
}
