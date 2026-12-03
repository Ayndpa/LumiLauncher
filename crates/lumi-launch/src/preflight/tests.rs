use std::io::Write;

use zip::write::SimpleFileOptions;

use super::*;

fn write_jar(path: &Path, files: &[(&str, &[u8])]) {
    let file = File::create(path).unwrap();
    let mut zip = zip::ZipWriter::new(file);
    let opts = SimpleFileOptions::default();
    for (name, bytes) in files {
        zip.start_file(*name, opts).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap();
}

#[test]
fn detects_missing_dep_duplicate_and_wrong_loader() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path();

    // NeoForge 模组缺少前置 balm
    write_jar(
        &mods.join("waystones.jar"),
        &[(
            "META-INF/neoforge.mods.toml",
            br#"
[[mods]]
modId="waystones"
displayName="Waystones"
[[dependencies.waystones]]
modId="balm"
type="required"
side="BOTH"
[[dependencies.waystones]]
modId="neoforge"
type="required"
"#,
        )],
    );
    // 重复的 waystones
    write_jar(
        &mods.join("waystones-old.jar"),
        &[(
            "META-INF/neoforge.mods.toml",
            br#"
[[mods]]
modId="waystones"
displayName="Waystones"
"#,
        )],
    );
    // 混进来的纯 Fabric 模组
    write_jar(
        &mods.join("sodium-fabric.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"sodium","name":"Sodium","depends":{"fabricloader":">=0.15"}}"#,
        )],
    );
    // 停用的模组不参与检查
    write_jar(
        &mods.join("disabled.jar.disabled"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"waystones","name":"Disabled"}"#,
        )],
    );

    let (checked, issues) = check_mods_dir(mods, Some(LoaderKind::NeoForge));
    assert_eq!(checked, 3);
    assert!(
        issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::DuplicateModId && i.target == "waystones"),
        "应检出重复 modId：{issues:?}"
    );
    assert!(
        issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::MissingDependency && i.target == "balm"),
        "应检出缺失前置 balm：{issues:?}"
    );
    assert!(
        issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::WrongLoader && i.target == "Fabric"),
        "应检出加载器错配：{issues:?}"
    );
    assert!(
        !issues.iter().any(|i| i.target == "neoforge"),
        "内置运行时 neoforge 不应误报"
    );
}

#[test]
fn clean_fabric_setup_with_fabric_api_has_no_issues() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path();

    write_jar(
        &mods.join("fabric-api.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"fabric-api","name":"Fabric API"}"#,
        )],
    );
    write_jar(
        &mods.join("cool-mod.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"coolmod","name":"Cool Mod","depends":{"fabric":"*","fabric-resource-loader-v0":"*","minecraft":"~1.21"}}"#,
        )],
    );

    let (checked, issues) = check_mods_dir(mods, Some(LoaderKind::Fabric));
    assert_eq!(checked, 2);
    assert!(issues.is_empty(), "正常 Fabric 组合不应误报：{issues:?}");
}

#[test]
fn sinytra_connector_skips_wrong_loader_warning() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path();

    write_jar(
        &mods.join("connector.jar"),
        &[(
            "META-INF/neoforge.mods.toml",
            br#"[[mods]]
modId="connector"
displayName="Sinytra Connector"
"#,
        )],
    );
    write_jar(
        &mods.join("fabric-only.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"fabonly","name":"FabOnly"}"#,
        )],
    );

    let (_, issues) = check_mods_dir(mods, Some(LoaderKind::NeoForge));
    assert!(
        !issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::WrongLoader),
        "装了 Sinytra Connector 不应误报加载器错配：{issues:?}"
    );
}

#[test]
fn detects_java_too_old_against_version_json() {
    let dir = tempfile::tempdir().unwrap();
    let game = GameDir::new(dir.path().to_path_buf());
    let ver_dir = game.version_dir("1.21.1").unwrap();
    std::fs::create_dir_all(&ver_dir).unwrap();
    std::fs::write(
        ver_dir.join("1.21.1.json"),
        r#"{"id":"1.21.1","type":"release","mainClass":"net.minecraft.client.main.Main","javaVersion":{"component":"java-runtime-delta","majorVersion":21},"libraries":[]}"#,
    )
    .unwrap();
    std::fs::create_dir_all(game.instance_dir("test").unwrap()).unwrap();
    let config = lumi_instance::InstanceConfig::new("test", "1.21.1", None);
    let instance = lumi_instance::register(&game, "test", &config).unwrap();

    let bad = check(&game, &instance, Some(17));
    assert!(
        bad.issues
            .iter()
            .any(|i| { i.kind == PreflightIssueKind::JavaTooOld && i.target == "Java 21" })
    );
    let ok = check(&game, &instance, Some(21));
    assert!(ok.issues.is_empty());
}

#[test]
fn detects_java_too_old_against_instance_patches() {
    let dir = tempfile::tempdir().unwrap();
    let game = GameDir::new(dir.path().to_path_buf());
    let ver_dir = game.version_dir("1.7.10").unwrap();
    std::fs::create_dir_all(&ver_dir).unwrap();
    std::fs::write(
        ver_dir.join("1.7.10.json"),
        r#"{"id":"1.7.10","type":"release","mainClass":"net.minecraft.client.main.Main","libraries":[]}"#,
    )
    .unwrap();
    let inst_dir = game.instance_dir("gtnh").unwrap();
    std::fs::create_dir_all(&inst_dir).unwrap();
    let config = lumi_instance::InstanceConfig::new("gtnh", "1.7.10", None);
    let instance = lumi_instance::register(&game, "gtnh", &config).unwrap();
    let patch = lumi_meta::patches::parse_patch(
        "lwjgl3ify.json",
        br#"{"uid":"com.gtnewhorizons.lwjgl3ify","compatibleJavaMajors":[17,21]}"#,
    )
    .unwrap();
    lumi_meta::patches::save_for_instance(
        &inst_dir,
        &lumi_meta::patches::InstancePatches::new(vec![patch], true),
    )
    .unwrap();

    let bad = check(&game, &instance, Some(8));
    assert!(
        bad.issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::JavaTooOld && i.target == "Java 21")
    );
    let ok = check(&game, &instance, Some(21));
    assert!(ok.issues.is_empty());
}

#[test]
fn parses_lenient_fabric_json_with_bom_comments_trailing_commas_and_nested_provides() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path();

    // 模拟汉化改包后的 sodium：带 UTF-8 BOM、行注释、字符串内换行与尾逗号
    let mut sodium_json = vec![0xEF, 0xBB, 0xBF];
    sodium_json.extend_from_slice(
        r#"{
            // 汉化说明
            "schemaVersion": 1,
            "id": "sodium",
            "name": "钠",
            "description": "第一行
第二行",
        }"#
        .as_bytes(),
    );
    write_jar(
        &mods.join("【钠】sodium.jar"),
        &[("fabric.mod.json", &sodium_json)],
    );

    // 模拟嵌套 JiJ 提供 malilib（通过 provides 声明）
    let mut nested_buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut nested_buf);
        z.start_file("fabric.mod.json", SimpleFileOptions::default())
            .unwrap();
        z.write_all(br#"{"schemaVersion":1,"id":"lib_bundle","provides":["malilib"]}"#)
            .unwrap();
        z.finish().unwrap();
    }
    write_jar(
        &mods.join("bundle.jar"),
        &[
            (
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"pack_helper","jars":[{"file":"META-INF/jars/nested.jar"}]}"#,
            ),
            ("META-INF/jars/nested.jar", nested_buf.get_ref()),
        ],
    );

    // Iris 依赖 sodium，ItemScroller 依赖 malilib
    write_jar(
        &mods.join("iris.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"iris","name":"Iris","depends":{"sodium":"*"}}"#,
        )],
    );
    write_jar(
        &mods.join("itemscroller.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"itemscroller","name":"Item Scroller","depends":{"malilib":"*"}}"#,
        )],
    );

    let (checked, issues) = check_mods_dir(mods, Some(LoaderKind::Fabric));
    assert_eq!(checked, 4);
    assert!(
        issues.is_empty(),
        "宽松 JSON 与嵌套 provides 不应误报：{issues:?}"
    );
}

#[test]
fn respects_fabric_loader_dependencies_overrides() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path().join("mods");
    let cfg = dir.path().join("config");
    std::fs::create_dir_all(&mods).unwrap();
    std::fs::create_dir_all(&cfg).unwrap();

    write_jar(
        &mods.join("shulkerfix.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"shulkerfix","name":"ShulkerFix","depends":{"carpet":"*"}}"#,
        )],
    );
    std::fs::write(
        cfg.join("fabric_loader_dependencies.json"),
        br#"{"version":1,"overrides":{"shulkerfix":{"-depends":{"carpet":"*"}}}}"#,
    )
    .unwrap();

    let overrides = load_fabric_dep_overrides(dir.path());
    let (_, issues) = check_mods_dir_with_overrides(&mods, Some(LoaderKind::Fabric), &overrides);
    assert!(
        issues.is_empty(),
        "fabric_loader_dependencies.json 解除的依赖不应误报：{issues:?}"
    );
}

#[test]
fn parses_mod_java_requirements_including_nested_jij_and_or_ranges() {
    assert_eq!(parse_java_version_range(">=25"), Some(25));
    assert_eq!(parse_java_version_range(">24"), Some(25));
    assert_eq!(parse_java_version_range(">=21 <26"), Some(21));
    assert_eq!(parse_java_version_range(">=1.8"), Some(8));
    assert_eq!(parse_java_version_range("[25,)"), Some(25));
    assert_eq!(parse_java_version_range("(24,)"), Some(25));
    assert_eq!(parse_java_version_range("*"), None);
    assert_eq!(parse_java_version_range("<25"), None);
    assert_eq!(
        parse_fabric_java_requirement(&serde_json::json!([">=21", ">=25"])),
        Some(21)
    );
    assert_eq!(
        parse_fabric_java_requirement(&serde_json::json!(["*", ">=25"])),
        None
    );

    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path().join("mods");
    std::fs::create_dir_all(&mods).unwrap();

    // 模拟 C2ME 嵌套子模组 c2me-opts-natives-math 要求 java >= 25
    let mut nested_buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut nested_buf);
        z.start_file("fabric.mod.json", SimpleFileOptions::default())
            .unwrap();
        z.write_all(
            br#"{"schemaVersion":1,"id":"c2me-opts-natives-math","depends":{"java":">=25"}}"#,
        )
        .unwrap();
        z.finish().unwrap();
    }
    write_jar(
        &mods.join("c2me-1.21.11.jar"),
        &[
            (
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"c2me","name":"C2ME","depends":{"java":">=21"},"jars":[{"file":"META-INF/jars/c2me-opts-natives-math.jar"}]}"#,
            ),
            (
                "META-INF/jars/c2me-opts-natives-math.jar",
                nested_buf.get_ref(),
            ),
        ],
    );

    assert_eq!(mods_required_java(dir.path()), Some(25));

    // 若 fabric_loader_dependencies.json 显式屏蔽了 java 依赖，则不再强制抬升
    let cfg = dir.path().join("config");
    std::fs::create_dir_all(&cfg).unwrap();
    std::fs::write(
        cfg.join("fabric_loader_dependencies.json"),
        br#"{"version":1,"overrides":{"c2me":{"-depends":{"java":"*"}}}}"#,
    )
    .unwrap();
    assert_eq!(mods_required_java(dir.path()), None);
}

#[test]
fn preflight_flags_java_too_old_when_mod_requires_newer_java_than_mc() {
    let dir = tempfile::tempdir().unwrap();
    let game = GameDir::new(dir.path().to_path_buf());
    let ver_dir = game.version_dir("1.21.11").unwrap();
    std::fs::create_dir_all(&ver_dir).unwrap();
    std::fs::write(
        ver_dir.join("1.21.11.json"),
        r#"{"id":"1.21.11","type":"release","mainClass":"net.minecraft.client.main.Main","javaVersion":{"component":"java-runtime-delta","majorVersion":21},"libraries":[]}"#,
    )
    .unwrap();
    let inst_dir = game.instance_dir("cpvp-1.21.11").unwrap();
    let mods = inst_dir.join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    write_jar(
        &mods.join("my-addon.jar"),
        &[(
            "fabric.mod.json",
            br#"{"schemaVersion":1,"id":"my-addon","name":"Catnip","depends":{"java":">=25"}}"#,
        )],
    );
    let config = lumi_instance::InstanceConfig::new("CPVP 1.21.11", "1.21.11", None);
    let instance = lumi_instance::register(&game, "cpvp-1.21.11", &config).unwrap();

    let report = check(&game, &instance, Some(21));
    assert!(report.issues.iter().any(|i| {
        i.kind == PreflightIssueKind::JavaTooOld
            && i.target == "Java 25"
            && i.detail == "Java 21"
            && i.mod_name.as_deref() == Some("Catnip")
    }));

    let ok = check(&game, &instance, Some(25));
    assert!(ok.issues.is_empty());
}

#[test]
fn neoforge_20_5_omitted_dependency_type_defaults_to_required() {
    let toml = r#"
[[mods]]
modId="demo"

[[dependencies.demo]]
modId="architectury"
side="BOTH"
"#;
    let mut ids = Vec::new();
    let mut display_name = None;
    let mut deps = Vec::new();
    parse_mods_toml(toml, &mut ids, &mut display_name, &mut deps, true);
    assert_eq!(ids, vec!["demo"]);
    assert_eq!(deps, vec!["architectury"]);

    // Legacy Forge omitting mandatory/type does NOT default to required
    let mut forge_ids = Vec::new();
    let mut forge_display = None;
    let mut forge_deps = Vec::new();
    parse_mods_toml(
        toml,
        &mut forge_ids,
        &mut forge_display,
        &mut forge_deps,
        false,
    );
    assert!(forge_deps.is_empty());
}
