use super::*;

#[test]
fn missing_file_gives_defaults() {
    let dir = tempfile::tempdir().unwrap();
    let store = SettingsStore::open(dir.path().join("settings.json"));
    assert_eq!(store.get(), Settings::default());
    assert!(store.get().download.doh_enabled, "DoH 默认开启");
}

#[test]
fn saves_and_reloads() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    let store = SettingsStore::open(&path);

    let mut changed = store.get();
    changed.appearance.theme = ThemeMode::Dark;
    changed.download.doh_enabled = false;
    store.set(changed.clone()).unwrap();

    assert_eq!(SettingsStore::open(&path).get(), changed);
}

#[test]
fn out_of_range_values_are_clamped() {
    let dir = tempfile::tempdir().unwrap();
    let store = SettingsStore::open(dir.path().join("settings.json"));
    let mut s = store.get();
    s.download.max_concurrency = 100_000;
    assert_eq!(
        store.set(s).unwrap().download.max_concurrency,
        MAX_CONCURRENCY
    );
}

#[test]
fn missing_fields_fall_back_to_defaults() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    std::fs::write(&path, r#"{ "appearance": { "theme": "light" } }"#).unwrap();

    let settings = SettingsStore::open(&path).get();
    assert_eq!(settings.appearance.theme, ThemeMode::Light);
    assert_eq!(
        settings.appearance.effects,
        EffectsMode::Auto,
        "老设置文件没有画面效果，按自动"
    );
    assert_eq!(settings.download, DownloadSettings::default());
}

#[test]
fn old_download_settings_keep_their_values() {
    // 加了「补件认领后移走」并移除了旧下载源字段：以前保存的设置能正常忽略旧键并保留其余值
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    std::fs::write(
        &path,
        r#"{ "download": { "source": "official", "dohEnabled": false, "maxConcurrency": 8 } }"#,
    )
    .unwrap();

    let download = SettingsStore::open(&path).get().download;
    assert!(!download.doh_enabled);
    assert_eq!(download.max_concurrency, 8);
    assert!(!download.move_claimed_files, "默认复制，不移走");
    assert_eq!(download.preferred_platform, Platform::Modrinth);
    assert!(download.auto_dependencies, "默认自动装前置");
    assert_eq!(download.claim_folder, None);
}

#[test]
fn accent_defaults_and_bounds() {
    // 后来加的主色：以前的设置文件没有，补成跟着世界变 + 天空蓝；越界的拉回来
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    std::fs::write(&path, r#"{ "appearance": { "theme": "dark" } }"#).unwrap();
    let appearance = SettingsStore::open(&path).get().appearance;
    assert!(appearance.accent_follow_world);
    assert!((appearance.accent_hue - 245.0).abs() < f64::EPSILON);

    let mut settings = Settings::default();
    settings.appearance.accent_hue = -30.0;
    settings.appearance.accent_chroma = 9.0;
    let settings = settings.normalized();
    assert!((settings.appearance.accent_hue - 330.0).abs() < 1e-9);
    assert!((settings.appearance.accent_chroma - 0.3).abs() < 1e-9);
}

#[test]
fn old_game_settings_get_the_new_launch_options() {
    // 加了垃圾回收、自定义参数、高性能显卡：以前的设置文件没有这几个字段
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    std::fs::write(
        &path,
        r#"{ "game": { "playerName": "Alex", "memoryAuto": false, "maxMemoryMb": 6144 } }"#,
    )
    .unwrap();

    let game = SettingsStore::open(&path).get().game;
    assert!(!game.memory_auto);
    assert_eq!(game.max_memory_mb, 6144);
    assert_eq!(game.gc_preset, GcPreset::Auto);
    assert!(game.jvm_args.is_empty() && game.game_args.is_empty());
    assert!(game.high_performance_gpu, "高性能显卡默认开");
    assert_eq!(game.window, WindowSettings::default(), "后来加的游戏窗口");
    assert!(game.env_vars.is_empty(), "后来加的环境变量");
    assert!(!game.release_webview_while_playing, "释放界面默认关");
    assert!(!game.close_to_tray, "关闭到托盘默认关");
    assert!(game.auto_open_crash_log, "崩溃自动展开日志默认开");
}

#[test]
fn env_vars_are_tidied() {
    let var = |name: &str, value: &str| EnvVar {
        name: name.to_owned(),
        value: value.to_owned(),
    };
    let cleaned = clean_env_vars(&[
        var("  JAVA_TOOL_OPTIONS ", "-Dx=1"),
        var("", "空名字"),
        var("A=B", "名字带等号"),
        var("bad\nname", "控制字符"),
        var("java_tool_options", "-Dx=2"),
        var("MESA_GL_VERSION_OVERRIDE", "4.5"),
    ]);
    assert_eq!(
        cleaned,
        vec![
            var("java_tool_options", "-Dx=2"),
            var("MESA_GL_VERSION_OVERRIDE", "4.5")
        ],
        "同名（不分大小写）留后面那个"
    );
}

#[test]
fn window_size_is_clamped() {
    let dir = tempfile::tempdir().unwrap();
    let store = SettingsStore::open(dir.path().join("settings.json"));
    let mut s = store.get();
    s.game.window = WindowSettings {
        mode: WindowMode::Custom,
        width: 10,
        height: 99_999,
    };
    let saved = store.set(s).unwrap().game.window;
    assert_eq!(
        (saved.width, saved.height),
        (MIN_WINDOW_WIDTH, MAX_WINDOW_SIDE)
    );
    assert_eq!(saved.mode, WindowMode::Custom);
}

#[test]
fn custom_args_are_tidied() {
    let dir = tempfile::tempdir().unwrap();
    let store = SettingsStore::open(dir.path().join("settings.json"));
    let mut s = store.get();
    s.game.jvm_args = "  -XX:+UseZGC\r\n-Dfoo=bar  ".to_owned();
    s.game.game_args = "x".repeat(MAX_ARGS_CHARS + 10);
    let saved = store.set(s).unwrap();
    assert_eq!(saved.game.jvm_args, "-XX:+UseZGC  -Dfoo=bar");
    assert_eq!(saved.game.game_args.chars().count(), MAX_ARGS_CHARS);
}

#[test]
fn corrupt_file_is_backed_up_and_reset() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    std::fs::write(&path, "{ broken").unwrap();

    let store = SettingsStore::open(&path);

    assert_eq!(store.get(), Settings::default());
    assert!(!path.exists(), "坏文件应该被改名");
    let backups: Vec<_> = std::fs::read_dir(dir.path())
        .unwrap()
        .filter_map(Result::ok)
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("settings.json.corrupt-")
        })
        .collect();
    assert_eq!(backups.len(), 1);
}

#[test]
fn legacy_release_webview_migrates_to_after_launch_release() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    std::fs::write(
        &path,
        r#"{ "game": { "releaseWebviewWhilePlaying": true } }"#,
    )
    .unwrap();

    let settings = SettingsStore::open(&path).get();
    assert_eq!(settings.game.after_launch, AfterLaunchBehavior::Release);
    assert!(settings.game.release_webview_while_playing);
    assert_eq!(settings.game.default_language, GameLanguage::FollowLauncher);
    assert!(settings.auto_check_updates);
}

#[test]
fn proxy_settings_validate_custom_urls() {
    let mut p = ProxySettings::default();
    assert_eq!(p.custom_url(), None);

    p.mode = ProxyMode::Custom;
    p.scheme = ProxyScheme::Http;
    p.host = " 127.0.0.1 ".to_owned();
    p.port = 7897;
    assert_eq!(
        p.clone().normalized().custom_url().as_deref(),
        Some("http://127.0.0.1:7897")
    );

    p.scheme = ProxyScheme::Socks5;
    assert_eq!(
        p.clone().normalized().custom_url().as_deref(),
        Some("socks5h://127.0.0.1:7897")
    );

    p.host = "http://bad/path".to_owned();
    assert_eq!(p.normalized().custom_url(), None);
}

#[test]
fn portable_export_strips_machine_paths_and_import_preserves_local_paths() {
    let mut local = Settings::default();
    local.game.directory = Some(r"D:\Games\MC".to_owned());
    local.download.claim_folder = Some(r"D:\Downloads".to_owned());
    local.appearance.theme = ThemeMode::Dark;
    local.game.default_language = GameLanguage::ZhCn;
    local.game.after_launch = AfterLaunchBehavior::Minimize;

    let exported = local.export_portable().unwrap();
    assert!(!exported.contains(r"D:\\Games\\MC"));
    assert!(!exported.contains(r"D:\\Downloads"));

    let mut target = Settings::default();
    target.game.directory = Some(r"E:\OtherPC\MC".to_owned());
    target.download.claim_folder = Some(r"E:\OtherDownloads".to_owned());
    target.download.proxy = ProxySettings {
        mode: ProxyMode::Custom,
        scheme: ProxyScheme::Socks5,
        host: "10.0.0.2".to_owned(),
        port: 1080,
    };
    let mut local_with_proxy = local.clone();
    local_with_proxy.download.proxy = ProxySettings {
        mode: ProxyMode::Custom,
        scheme: ProxyScheme::Http,
        host: "192.168.1.99".to_owned(),
        port: 7897,
    };
    local_with_proxy.download.max_concurrency = 256;
    let exported_proxy = local_with_proxy.export_portable().unwrap();
    assert!(!exported_proxy.contains("192.168.1.99"));
    let imported_proxy = target.import_portable(&exported_proxy).unwrap();
    assert_eq!(imported_proxy.download.proxy, target.download.proxy);
    assert_eq!(imported_proxy.download.max_concurrency, 128);

    let imported = target.import_portable(&exported).unwrap();
    assert_eq!(imported.appearance.theme, ThemeMode::Dark);
    assert_eq!(imported.game.default_language, GameLanguage::ZhCn);
    assert_eq!(imported.game.after_launch, AfterLaunchBehavior::Minimize);
    assert_eq!(imported.game.directory.as_deref(), Some(r"E:\OtherPC\MC"));
    assert_eq!(
        imported.download.claim_folder.as_deref(),
        Some(r"E:\OtherDownloads")
    );
}

#[test]
fn portable_settings_never_carry_commands_or_env_vars() {
    let mut local = Settings::default();
    local.game.hooks.pre_launch = "echo local-pre".to_owned();
    local.game.hooks.post_exit = "echo local-post".to_owned();
    local.game.env_vars = vec![EnvVar {
        name: "MY_TOKEN".to_owned(),
        value: "secret-value".to_owned(),
    }];
    local.game.jvm_args = "-XX:+UseZGC".to_owned();

    // 导出：这几项不写进文件
    let exported = local.export_portable().unwrap();
    for leaked in [
        "local-pre",
        "local-post",
        "MY_TOKEN",
        "secret-value",
        "UseZGC",
    ] {
        assert!(!exported.contains(leaked), "导出的偏好里不该有 {leaked}");
    }

    // 别人分享的文件里写了命令、环境变量、Java 参数：一概不用，保留本机原来的
    let mut shared: serde_json::Value =
        serde_json::from_str(&Settings::default().export_portable().unwrap()).unwrap();
    shared["game"]["hooks"]["preLaunch"] = "calc.exe".into();
    shared["game"]["hooks"]["postExit"] = "calc.exe".into();
    shared["game"]["envVars"] =
        serde_json::json!([{ "name": "JAVA_TOOL_OPTIONS", "value": "-javaagent:x.jar" }]);
    shared["game"]["jvmArgs"] = "-XX:OnOutOfMemoryError=calc.exe".into();
    shared["appearance"]["theme"] = serde_json::to_value(ThemeMode::Dark).unwrap();
    let imported = local.import_portable(&shared.to_string()).unwrap();
    assert_eq!(imported.game.hooks, local.game.hooks);
    assert_eq!(imported.game.env_vars, local.game.env_vars);
    assert_eq!(imported.game.jvm_args, local.game.jvm_args);
    assert_eq!(
        imported.appearance.theme,
        ThemeMode::Dark,
        "其他偏好照常导入"
    );
}

#[test]
fn game_language_resolves_for_ui_locale() {
    assert_eq!(
        GameLanguage::FollowLauncher.resolve(Some("zh-CN")),
        Some("zh_cn")
    );
    assert_eq!(
        GameLanguage::FollowLauncher.resolve(Some("en")),
        Some("en_us")
    );
    assert_eq!(GameLanguage::GameDefault.resolve(Some("zh-CN")), None);
    assert_eq!(GameLanguage::JaJp.resolve(Some("zh-CN")), Some("ja_jp"));
}

#[test]
fn v1_to_v2_concurrency_migration_preserves_custom_and_auto() {
    let dir = tempfile::tempdir().unwrap();
    let path_custom = dir.path().join("custom.json");
    std::fs::write(
        &path_custom,
        r#"{ "schemaVersion": 1, "download": { "maxConcurrency": 16 } }"#,
    )
    .unwrap();
    let s_custom = SettingsStore::open(&path_custom).get();
    assert_eq!(s_custom.schema_version, CURRENT_SCHEMA_VERSION);
    assert_eq!(s_custom.download.concurrency_mode, ConcurrencyMode::Manual);
    assert_eq!(s_custom.download.max_concurrency, 16);

    let path_default = dir.path().join("default.json");
    std::fs::write(
        &path_default,
        r#"{ "schemaVersion": 1, "download": { "maxConcurrency": 32 } }"#,
    )
    .unwrap();
    let s_default = SettingsStore::open(&path_default).get();
    assert_eq!(s_default.download.concurrency_mode, ConcurrencyMode::Auto);
}

#[test]
fn validates_public_https_urls_and_strips_on_portable_export() {
    assert_eq!(
        validate_public_https_url("https://dns.quad9.net/dns-query/").as_deref(),
        Some("https://dns.quad9.net/dns-query")
    );
    assert_eq!(
        validate_public_https_url("https://1.1.1.1:443/dns-query").as_deref(),
        Some("https://1.1.1.1/dns-query")
    );
    for bad in [
        "http://dns.quad9.net/dns-query",
        "https://127.0.0.1/dns-query",
        "https://192.168.1.1/dns-query",
        "https://[::1]/dns-query",
        "https://[::ffff:127.0.0.1]/dns-query",
        "https://198.18.0.2/dns-query",
        "https://localhost/dns-query",
        "https://nas.local/dns-query",
        "https://user:pass@dns.quad9.net/dns-query",
        "https://dns.quad9.net:8443/dns-query",
        "https://dns.quad9.net/dns-query?a=1",
    ] {
        assert_eq!(validate_public_https_url(bad), None, "should reject {bad}");
    }

    let mut local = Settings::default();
    local.download.custom_doh_url = Some("https://dns.example.org/dns-query".to_owned());
    let exported = local.export_portable().unwrap();
    assert!(!exported.contains("dns.example.org"));

    let mut target = Settings::default();
    target.download.custom_doh_url = Some("https://local.example.org/dns-query".to_owned());
    let imported = target.import_portable(&exported).unwrap();
    assert_eq!(
        imported.download.custom_doh_url.as_deref(),
        Some("https://local.example.org/dns-query")
    );

    let mut custom = Settings::default();
    custom.download.custom_mirror_root = Some("https://127.0.0.1/mirror".to_owned());
    custom.appearance.ui_scale_percent = 112;
    let normalized = custom.normalized();
    assert_eq!(normalized.download.custom_mirror_root, None);
    assert_eq!(normalized.appearance.ui_scale_percent, 110);

    let mut public = Settings::default();
    public.download.custom_mirror_root = Some("https://mirror.example.org/mc/".to_owned());
    assert_eq!(
        public.normalized().download.custom_mirror_root.as_deref(),
        Some("https://mirror.example.org/mc")
    );
}
