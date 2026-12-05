//! 从同一次启动的记录判断常见问题，并导出经过脱敏的本地诊断包。

use std::fs::File;
use std::io::{self, Cursor, Read, Seek, SeekFrom, Write};
use std::path::Path;

use serde::Serialize;
use serde_json::json;
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

use super::record::{LaunchOutcome, LaunchRecord, QuickPlayRecord, record_file, records_dir};
use lumi_foundation::redact::{SanitizeOptions, sanitize_diagnostic_text};
use lumi_net::RedactedProxySummary;

const LOG_LIMIT: u64 = 2 * 1024 * 1024;
const REPORT_LIMIT: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum CrashKind {
    Java,
    Memory,
    Dependency,
    Conflict,
    Files,
    QuickPlay,
    Unknown,
}

pub fn classify(text: &str, error_code: Option<&str>) -> CrashKind {
    // 剔除 `-verbose:class` / `-Xlog:class+load` 打印的类加载跟踪行，防止加载
    // `java.lang.OutOfMemoryError` 等异常类时污染崩溃类型判定。
    let filtered: String = text
        .lines()
        .filter(|line| !super::log::is_jvm_class_load(line))
        .collect::<Vec<_>>()
        .join("\n");
    let text = filtered.to_ascii_lowercase();
    let has = |signals: &[&str]| signals.iter().any(|signal| text.contains(signal));
    if error_code == Some("java.missing")
        || text
            .lines()
            .any(|line| line.contains("hard_dep") && line.contains("depends java @"))
        || has(&[
            "unsupportedclassversionerror",
            "unsupported class file major version",
            "compiled by a more recent version of the java runtime",
            "could not create the java virtual machine: java version",
            "cannot be cast to class java.net.urlclassloader",
            "appclassloader cannot be cast to",
        ])
    {
        CrashKind::Java
    } else if has(&[
        "outofmemoryerror",
        "could not reserve enough space for",
        "insufficient memory for the java runtime environment",
        "native memory allocation (malloc) failed",
        "gc overhead limit exceeded",
    ]) {
        CrashKind::Memory
    } else if has(&[
        "hard_dep_no_candidate",
        "missing or unsupported mandatory dependencies",
        "missing mandatory dependencies",
        "missingmods exception",
        "missingmodsexception",
        "missing dependencies:",
        "which is missing!",
        "which is missing.",
        "but it is missing",
        "但没有安装它",
    ]) && (text.contains("mod")
        || text.contains("模组")
        || text.contains("mandatory dependencies"))
    {
        CrashKind::Dependency
    } else if has(&[
        "invalidmixinexception",
        "unsupported mixin class version",
        "mixinapplyerror",
        "mixintransformerexception",
        "mixin transformation failed",
        "critical injection failure",
    ]) || (has(&[
        "neg_hard_dep",
        "hard_break",
        "duplicatemodsfoundexception",
        "found duplicate mods",
        "duplicate mod id",
        "conflicts with",
        "incompatible with",
        "some of your mods are incompatible",
        "但存在匹配的版本",
        "模组冲突",
    ]) && (text.contains("mod")
        || text.contains("模组")
        || text.contains("mixin")))
    {
        CrashKind::Conflict
    } else if error_code == Some("install.files_invalid")
        || has(&[
            "invalid or corrupt jarfile",
            "could not find or load main class net.minecraft.client.main.main",
        ])
        || (has(&[
            "zip end header not found",
            "invalid loc header",
            "zip file is empty",
        ]) && text
            .lines()
            .any(|line| line.contains(".jar") && has_game_file_path(line)))
    {
        CrashKind::Files
    } else if has(&[
        "net.minecraft.client.quickplay.quickplay.joinsingleplayerworld",
        "net.minecraft.client.quickplay.quickplay.joinmultiplayerworld",
        "net.minecraft.client.quickplay.quickplay.joinrealmsworld",
        "net.minecraft.client.quickplay.quickplay.connect",
    ]) {
        CrashKind::QuickPlay
    } else {
        CrashKind::Unknown
    }
}

fn has_game_file_path(line: &str) -> bool {
    ["libraries", "versions", "assets"].iter().any(|folder| {
        line.contains(&format!("/{folder}/")) || line.contains(&format!("\\{folder}\\"))
    })
}

fn open_record_file(dir: &Path, id: &str, suffix: &str) -> io::Result<File> {
    let base = records_dir(dir);
    let file = record_file(&base, id, suffix).map_err(io::Error::other)?;
    let root = dir.canonicalize()?;
    let base = base.canonicalize()?;
    let file = file.canonicalize()?;
    if !base.starts_with(root) || file.parent() != Some(&base) {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "启动记录路径超出实例",
        ));
    }
    File::open(file)
}

fn read_record(dir: &Path, id: &str) -> io::Result<LaunchRecord> {
    let file = open_record_file(dir, id, ".json")?;
    let record: LaunchRecord =
        serde_json::from_reader(file.take(REPORT_LIMIT)).map_err(io::Error::other)?;
    if record.id != id {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "启动记录编号不一致",
        ));
    }
    Ok(record)
}

fn read_text(
    dir: &Path,
    id: &str,
    suffix: &str,
    limit: u64,
    tail: bool,
) -> io::Result<Option<String>> {
    let mut file = match open_record_file(dir, id, suffix) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let size = file.metadata()?.len();
    let clipped = size > limit;
    if tail && clipped {
        file.seek(SeekFrom::Start(size - limit))?;
    }
    let mut bytes = Vec::new();
    file.take(limit).read_to_end(&mut bytes)?;
    let text = String::from_utf8_lossy(&bytes);
    let text = match (clipped, tail) {
        (true, true) => {
            let rest = text.split_once('\n').map_or("", |(_, rest)| rest);
            format!("[只保留最近的部分输出]\n{rest}")
        }
        (true, false) => {
            let prefix = text.rsplit_once('\n').map_or("", |(prefix, _)| prefix);
            format!("{prefix}\n[崩溃报告超出导出大小限制]")
        }
        _ => text.into_owned(),
    };
    Ok(Some(text))
}

fn reason_opt(record: &LaunchRecord, log: Option<&str>, report: Option<&str>) -> Option<CrashKind> {
    if !matches!(
        record.outcome,
        LaunchOutcome::Failed | LaunchOutcome::Crashed
    ) || (record.exit_code == Some(0) && record.outcome != LaunchOutcome::Crashed)
    {
        return None;
    }
    let text = [
        record.error.as_deref().unwrap_or_default(),
        report.unwrap_or_default(),
        log.unwrap_or_default(),
    ]
    .join("\n");
    let kind = classify(&text, record.error_code.as_deref());
    if kind == CrashKind::Unknown
        && record.quick_play.is_some()
        && !record.reached_world
        && text.to_ascii_lowercase().contains("quickplay")
    {
        return Some(CrashKind::QuickPlay);
    }
    Some(kind)
}

pub fn diagnose(dir: &Path, id: &str) -> io::Result<CrashKind> {
    let record = read_record(dir, id)?;
    let log = read_text(dir, id, ".log", LOG_LIMIT, true)?;
    let report = read_text(dir, id, ".crash.txt", REPORT_LIMIT, false)?;
    Ok(reason_opt(&record, log.as_deref(), report.as_deref()).unwrap_or(CrashKind::Unknown))
}

#[derive(Debug, Clone, Default)]
pub struct DiagnosticExportContext<'a> {
    pub home: Option<&'a Path>,
    pub proxy: Option<RedactedProxySummary>,
}

/// 只打包所选启动的摘要和输出（默认无附加代理摘要）。
pub fn export(dir: &Path, id: &str, home: Option<&Path>) -> io::Result<Vec<u8>> {
    export_with_context(dir, id, DiagnosticExportContext { home, proxy: None })
}

/// 只打包所选启动的摘要与经过全面脱敏的运行环境/代理摘要。存档、模组与凭据绝不导出。
pub fn export_with_context(
    dir: &Path,
    id: &str,
    ctx: DiagnosticExportContext<'_>,
) -> io::Result<Vec<u8>> {
    let record = read_record(dir, id)?;
    let log = read_text(dir, id, ".log", LOG_LIMIT, true)?;
    let report = read_text(dir, id, ".crash.txt", REPORT_LIMIT, false)?;
    let kind = reason_opt(&record, log.as_deref(), report.as_deref());
    let server = match &record.quick_play {
        Some(QuickPlayRecord::Server { address }) => Some(address.as_str()),
        _ => None,
    };
    let sanitize = |text: &str| sanitize(text, dir, ctx.home, server);
    let mods: Vec<_> = record
        .mods
        .iter()
        .map(|item| {
            // 文件名以磁盘实际值为准；若它本身就是「UTF-8 被按 Latin-1 解码」的乱码，
            // 给出还原后的名字，同时保留磁盘上的原值便于定位文件
            let repaired = lumi_foundation::zip_name::repair_utf8_mojibake(&item.file_name);
            let dir_of = item
                .file_name
                .rsplit_once('/')
                .map_or_else(|| "mods".to_owned(), |(sub, _)| format!("mods/{sub}"));
            json!({
                "title": sanitize(&item.title),
                "version": item.version.as_deref().map(sanitize),
                "fileName": sanitize(repaired.as_deref().unwrap_or(&item.file_name)),
                "fileNameOnDisk": repaired.as_ref().map(|_| sanitize(&item.file_name)),
                "dir": sanitize(&dir_of),
                "enabled": item.enabled,
                "source": item.source,
                "component": item.component,
            })
        })
        .collect();
    let patches = lumi_meta::patches::load_for_instance(dir)
        .ok()
        .flatten()
        .map(|bundle| {
            let items: Vec<_> = bundle
                .patches
                .iter()
                .map(|patch| {
                    json!({
                        "uid": sanitize(&patch.uid),
                        "name": patch.name.as_deref().map(sanitize),
                        "version": patch.version.as_deref().map(sanitize),
                        "mainClass": patch.main_class.as_deref().map(sanitize),
                        "libraryCount": patch.libraries.len(),
                        "mavenFileCount": patch.maven_files.len(),
                        "tweakers": patch.tweakers.iter().map(|t| sanitize(t)).collect::<Vec<_>>(),
                        "compatibleJavaMajors": patch.compatible_java_majors,
                    })
                })
                .collect();
            json!({
                "replaceLwjgl2": bundle.replace_lwjgl2,
                "components": items,
            })
        });
    let exit_code_hex = record
        .exit_code
        .filter(|&code| code < 0)
        .map(|code| format!("0x{:08X}", u32::from_ne_bytes(code.to_ne_bytes())));
    let findings: Vec<_> = record
        .insights
        .findings
        .iter()
        .map(|f| {
            json!({
                "kind": f.kind,
                "count": f.count,
                "firstAtSecs": f.first_at_secs,
                "samples": f.samples.iter().map(|s| sanitize(s)).collect::<Vec<_>>(),
            })
        })
        .collect();
    // 主加载器 + 辅助组件，结构化列出（`loader` 字段保持原样兼容旧的读取方）
    let split_loader = |text: &str| {
        let (name, version) = text
            .split_once(' ')
            .map_or((text, None), |(n, v)| (n, Some(v)));
        json!({ "name": sanitize(name), "version": version.map(sanitize) })
    };
    let loaders: Vec<_> = record
        .loader
        .iter()
        .chain(record.auxiliary_loaders.iter())
        .map(|l| split_loader(l))
        .collect();
    let summary = json!({
        "launcherVersion": env!("CARGO_PKG_VERSION"),
        "startedAt": record.started_at,
        "endedAt": record.ended_at,
        "gameVersion": sanitize(&record.game_version),
        "loader": record.loader.as_deref().map(sanitize),
        "javaPath": record.java_path.as_deref().map(sanitize),
        "javaVersion": record.java_version.as_deref().map(sanitize),
        "memoryMb": record.memory_mb,
        "os": std::env::consts::OS,
        "osVersion": lumi_platform::hal::os_version(),
        "arch": std::env::consts::ARCH,
        "auxiliaryLoaders": record.auxiliary_loaders,
        "loaders": loaders,
        "jvmArgs": record.jvm_args.iter().map(|arg| sanitize(arg)).collect::<Vec<_>>(),
        "classpath": record.classpath_summary,
        "timings": record.timings,
        "logWarnings": record.log_warnings.iter().map(|w| sanitize(w)).collect::<Vec<_>>(),
        "proxy": ctx.proxy,
        "outcome": record.outcome,
        "exitCode": record.exit_code,
        "exitCodeHex": exit_code_hex,
        // 玩家点了「结束游戏」：启动器结束进程时的退出码（Windows 上常见 1）不代表失败
        "stoppedByUser": record.outcome == LaunchOutcome::Stopped,
        "reachedMainMenu": record.reached_main_menu,
        "reachedWorld": record.reached_world,
        "error": record.error.as_deref().map(sanitize),
        "errorCode": record.error_code.as_deref().map(sanitize),
        "diagnosis": kind,
        // 不会让游戏崩溃、但会让模组/优化静默失效的问题（命中次数 + 首次出现时间 + 样例）
        "findings": findings,
        "logFacts": record.insights.facts,
        "patches": patches,
        "mods": mods,
    });
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    zip.start_file("record.json", options)
        .map_err(io::Error::other)?;
    serde_json::to_writer_pretty(&mut zip, &summary).map_err(io::Error::other)?;
    if let Some(text) = log {
        zip.start_file("game.log", options)
            .map_err(io::Error::other)?;
        zip.write_all(sanitize(&text).as_bytes())?;
    }
    if let Some(text) = report {
        zip.start_file("crash-report.txt", options)
            .map_err(io::Error::other)?;
        zip.write_all(sanitize(&text).as_bytes())?;
    }
    Ok(zip.finish().map_err(io::Error::other)?.into_inner())
}

fn sanitize(text: &str, dir: &Path, home: Option<&Path>, server: Option<&str>) -> String {
    sanitize_diagnostic_text(
        text,
        &SanitizeOptions {
            game_dir: Some(dir),
            home_dir: home,
            server_address: server,
            strip_chat: true,
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::log::{LogLevel, LogLine};
    use crate::record::{LaunchRecord, RecordEnd, RecordWriter};

    #[test]
    fn healthy_main_menu_export_has_null_diagnosis_and_redacted_proxy_summary() {
        let dir = tempfile::tempdir().unwrap();
        let rec = LaunchRecord::start(1000.0, "1.21.1".into(), None, None, &[]);
        let id = rec.id.clone();
        let mut writer = RecordWriter::begin(dir.path(), rec).unwrap();
        writer.set_launch(Path::new("C:/Users/Alice/java.exe"), "21.0.4", 4096);
        writer.set_prepared_meta(vec!["OptiFine".into()], vec!["-Xmx4096M".into()], None);
        writer.append(&[LogLine {
            level: LogLevel::Info,
            thread: Some("Render thread".into()),
            message: "Connecting to 203.0.113.42:25565 with Java 26.0.2.1".into(),
        }]);
        writer.finish(RecordEnd {
            ended_at: 2000.0,
            outcome: LaunchOutcome::Exited,
            exit_code: Some(0),
            reached_world: false,
            reached_main_menu: true,
            error: None,
            crash_report: None,
            timings: None,
            log_warnings: Vec::new(),
        });

        let snap = lumi_net::ProxyWatcher::new().snapshot();
        let bytes = export_with_context(
            dir.path(),
            &id,
            DiagnosticExportContext {
                home: Some(Path::new("C:/Users/Alice")),
                proxy: Some(lumi_net::summarize_proxy(
                    &lumi_foundation::config::ProxySettings {
                        mode: lumi_foundation::config::ProxyMode::Custom,
                        scheme: lumi_foundation::config::ProxyScheme::Http,
                        host: "198.51.100.77".to_owned(),
                        port: 7890,
                    },
                    &snap,
                )),
            },
        )
        .unwrap();

        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut record_json = String::new();
        zip.by_name("record.json")
            .unwrap()
            .read_to_string(&mut record_json)
            .unwrap();
        let val: serde_json::Value = serde_json::from_str(&record_json).unwrap();
        assert_eq!(val["diagnosis"], serde_json::Value::Null);
        assert_eq!(val["reachedMainMenu"], serde_json::Value::Bool(true));
        assert!(!record_json.contains("198.51.100.77"));
        assert!(!record_json.contains("7890"));
        assert!(!record_json.contains("Alice"));
        assert_eq!(val["proxy"]["mode"], "custom");
        assert_eq!(val["proxy"]["protocol"], "http");
        assert_eq!(val["proxy"]["loopback"], false);

        let mut log_txt = String::new();
        zip.by_name("game.log")
            .unwrap()
            .read_to_string(&mut log_txt)
            .unwrap();
        assert!(!log_txt.contains("203.0.113.42"));
        assert!(log_txt.contains("26.0.2.1"));
    }

    #[test]
    fn classifies_invalid_mixin_exception_as_conflict() {
        assert_eq!(
            classify(
                "org.spongepowered.asm.mixin.transformer.throwables.InvalidMixinException: bad",
                None
            ),
            CrashKind::Conflict
        );
    }

    /// #13 / #14 / #18 / #20：进了主菜单后被玩家结束（退出码 1），日志里有 LiteLoader 抢占导致的
    /// mixin 失效；导出的 record.json 要说明「玩家结束」，并带上结构化结论、辅助加载器与还原后的文件名。
    #[test]
    fn stopped_after_main_menu_exports_findings_loaders_and_repaired_file_names() {
        let dir = tempfile::tempdir().unwrap();
        let mut rec = LaunchRecord::start(
            1000.0,
            "1.8.9".into(),
            Some("Forge 11.15.1.1902".into()),
            None,
            &[],
        );
        let garbled: String = "猫薄荷-1.0.2.jar".bytes().map(char::from).collect();
        rec.mods = vec![
            crate::record::RecordedMod {
                title: "猫薄荷".into(),
                version: Some("1.0.2".into()),
                file_name: garbled.clone(),
                enabled: true,
                source: None,
                component: None,
            },
            crate::record::RecordedMod {
                title: "OptiFine".into(),
                version: None,
                file_name: "1.8.9/optifine_1.8.9_hd_u_m5.jar".into(),
                enabled: true,
                source: None,
                component: Some("OptiFine".into()),
            },
        ];
        let id = rec.id.clone();
        let mut writer = RecordWriter::begin(dir.path(), rec).unwrap();
        writer.set_prepared_meta(vec!["LiteLoader".into()], Vec::new(), None);
        let line = |level, message: &str| LogLine {
            level,
            thread: Some("main".into()),
            message: message.into(),
        };
        writer.append(&[
            line(LogLevel::Info, "Bootstrapping LiteLoader 1.8.9"),
            line(LogLevel::Info, "SpongePowered MIXIN Subsystem Version=0.5.3 Source=file:/x/liteloader-1.8.9-SNAPSHOT.jar"),
            line(LogLevel::Info, "Forge Mod Loader has detected optifine OptiFine_1.8.9_HD_U_M5, enabling compatibility features"),
            line(LogLevel::Error, "Mixin prepare for mixin config entityculling.mixins.json failed\norg.spongepowered.asm.mixin.transformer.throwables.InvalidMixinException: Unsupported mixin class version 52"),
            line(LogLevel::Info, "Discovered 0 total mod(s)"),
            line(LogLevel::Info, "Sound engine started"),
        ]);
        writer.finish(RecordEnd {
            ended_at: 2000.0,
            outcome: LaunchOutcome::Stopped,
            exit_code: Some(1),
            reached_world: false,
            reached_main_menu: true,
            error: None,
            crash_report: None,
            timings: None,
            log_warnings: Vec::new(),
        });

        let bytes = export(dir.path(), &id, None).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut record_json = String::new();
        zip.by_name("record.json")
            .unwrap()
            .read_to_string(&mut record_json)
            .unwrap();
        let val: serde_json::Value = serde_json::from_str(&record_json).unwrap();

        assert_eq!(val["outcome"], "stopped");
        assert_eq!(val["stoppedByUser"], true);
        assert_eq!(val["reachedMainMenu"], true);
        assert_eq!(val["diagnosis"], serde_json::Value::Null);
        assert_eq!(
            val["auxiliaryLoaders"],
            serde_json::json!(["LiteLoader 1.8.9", "OptiFine 1.8.9_HD_U_M5"])
        );
        let kinds: Vec<&str> = val["findings"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["kind"].as_str().unwrap())
            .collect();
        assert_eq!(kinds, ["mixinClassVersion", "liteLoaderNoMods"]);
        assert_eq!(val["logFacts"]["mixinVersion"], "0.5.3");
        assert_eq!(
            val["loaders"],
            serde_json::json!([
                { "name": "Forge", "version": "11.15.1.1902" },
                { "name": "LiteLoader", "version": "1.8.9" },
                { "name": "OptiFine", "version": "1.8.9_HD_U_M5" },
            ])
        );
        assert!(val["osVersion"].is_string());

        let mods = val["mods"].as_array().unwrap();
        let catnip = mods.iter().find(|m| m["title"] == "猫薄荷").unwrap();
        assert_eq!(catnip["fileName"], "猫薄荷-1.0.2.jar");
        assert_eq!(catnip["fileNameOnDisk"], garbled.as_str());
        let of = mods.iter().find(|m| m["title"] == "OptiFine").unwrap();
        assert_eq!(of["dir"], "mods/1.8.9");
        assert_eq!(of["fileNameOnDisk"], serde_json::Value::Null);
        assert_eq!(of["component"], "OptiFine");
    }
}
