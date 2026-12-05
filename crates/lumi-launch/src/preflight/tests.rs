use std::io::Write;

use zip::write::SimpleFileOptions;

use super::*;

fn write_jar(path: &Path, files: &[(&str, &[u8])]) {
    let file = std::fs::File::create(path).unwrap();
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
    let dir = tempfile::tempdir().unwrap();
    let nf = dir.path().join("nf.jar");
    write_jar(
        &nf,
        &[(
            "META-INF/neoforge.mods.toml",
            br#"
[[mods]]
modId="demo"

[[dependencies.demo]]
modId="architectury"
side="BOTH"
"#,
        )],
    );
    let nf_probe = lumi_content::jar_probe::probe_jar(&nf).unwrap();
    assert_eq!(nf_probe.mod_id.as_deref(), Some("demo"));
    assert!(nf_probe.depends.iter().any(|d| d.id == "architectury"));

    // Legacy Forge omitting mandatory/type does NOT default to required
    let forge = dir.path().join("forge.jar");
    write_jar(
        &forge,
        &[(
            "META-INF/mods.toml",
            br#"
[[mods]]
modId="demo"

[[dependencies.demo]]
modId="architectury"
side="BOTH"
"#,
        )],
    );
    let forge_probe = lumi_content::jar_probe::probe_jar(&forge).unwrap();
    assert!(forge_probe.depends.is_empty());
}

#[test]
fn quilt_provides_mcmod_info_and_inline_table_toml() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path().join("mods");
    std::fs::create_dir_all(&mods).unwrap();

    write_jar(
        &mods.join("quilt-lib.jar"),
        &[(
            "quilt.mod.json",
            br#"{"schema_version":1,"quilt_loader":{"id":"myq","provides":["alias_a",{"id":"alias_b"}]}}"#,
        )],
    );
    let q = lumi_content::jar_probe::probe_jar(&mods.join("quilt-lib.jar")).unwrap();
    assert!(q.provides.contains(&"alias_a".to_owned()));
    assert!(q.provides.contains(&"alias_b".to_owned()));

    write_jar(
        &mods.join("legacy-addon.jar"),
        &[(
            "mcmod.info",
            br#"{"modList":[{"modid":"legacyaddon","name":"Legacy Addon","requiredMods":["CodeChickenLib@3.2.0"]}]}"#,
        )],
    );
    let mc = lumi_content::jar_probe::probe_jar(&mods.join("legacy-addon.jar")).unwrap();
    assert_eq!(mc.mod_id.as_deref(), Some("legacyaddon"));
    assert_eq!(mc.name.as_deref(), Some("Legacy Addon"));
    assert!(mc.depends.iter().any(|d| d.id == "CodeChickenLib"));

    let multiline = dir.path().join("multiline.jar");
    write_jar(
        &multiline,
        &[(
            "META-INF/mods.toml",
            br#"
[[mods]]
modId="ml"
description="""
multi
[[dependencies.fake]]
"""

[dependencies]
ml=[{modId="jei",mandatory=true}]
"#,
        )],
    );
    let ml_probe = lumi_content::jar_probe::probe_jar(&multiline).unwrap();
    assert_eq!(ml_probe.mod_id.as_deref(), Some("ml"));
    assert!(ml_probe.depends.iter().any(|d| d.id == "jei"));
}

#[test]
fn detects_launchwrapper_java_8_upper_bound_and_optifine_shader_conflict() {
    let dir = tempfile::tempdir().unwrap();
    let game = GameDir::new(dir.path().to_path_buf());
    let config = lumi_instance::InstanceConfig::new(
        "OF 1.8.9",
        "1.8.9",
        Some(lumi_instance::LoaderRef {
            kind: LoaderKind::Forge,
            version: "11.15.1.2318".into(),
        }),
    );
    let instance = lumi_instance::register(&game, "of-1.8.9", &config).unwrap();
    let ver_id = instance.version_id();
    let ver_dir = game.version_dir(&ver_id).unwrap();
    std::fs::create_dir_all(&ver_dir).unwrap();
    std::fs::write(
        ver_dir.join(format!("{ver_id}.json")),
        format!(
            r#"{{"id":"{ver_id}","type":"release","mainClass":"net.minecraft.launchwrapper.Launch","libraries":[{{"name":"net.minecraft:launchwrapper:1.12"}}]}}"#
        ),
    )
    .unwrap();
    let inst_dir = game.instance_dir("of-1.8.9").unwrap();
    let mods = inst_dir.join("mods");
    std::fs::create_dir_all(mods.join("1.8.9")).unwrap();
    write_jar(
        &mods.join("OptiFine_1.8.9_HD_U_M5.jar"),
        &[(
            "META-INF/MANIFEST.MF",
            b"Manifest-Version: 1.0\r\nTweakClass: optifine.OptiFineForge\r\n Tweaker\r\n",
        )],
    );
    write_jar(
        &mods.join("1.8.9/sodium-fake.jar"),
        &[(
            "META-INF/mods.toml",
            br#"[[mods]]
modId="sodium"
displayName="Sodium"
version="0.5.0"
"#,
        )],
    );

    let report = check(&game, &instance, Some(17));
    assert!(
        report
            .issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::JavaIncompatible)
    );
    assert!(
        report
            .issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::MixinConflict)
    );
}

#[test]
fn kotlinforforge_langprovider_satisfies_i18nupdatemod_with_no_false_positives() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path().join("mods");
    std::fs::create_dir_all(&mods).unwrap();

    // KotlinForForge (-all.jar): FMLModType: LANGPROVIDER + jarjar + service locator + mods.toml
    let mut kff_inner = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut kff_inner);
        z.start_file("META-INF/mods.toml", SimpleFileOptions::default())
            .unwrap();
        z.write_all(
            br#"[[mods]]
modId="kotlinforforge"
version="4.12.0"
displayName="Kotlin for Forge"
"#,
        )
        .unwrap();
        z.finish().unwrap();
    }
    write_jar(
        &mods.join("kotlinforforge-4.12.0-all.jar"),
        &[
            (
                "META-INF/MANIFEST.MF",
                b"Manifest-Version: 1.0\r\nFMLModType: LANGPROVIDER\r\nImplementation-Version: 4.12.0\r\n",
            ),
            (
                "META-INF/jarjar/metadata.json",
                br#"{"jars":[{"identifier":{"group":"thedarkcolour","artifact":"kfflang"},"path":"META-INF/jarjar/kfflang-4.12.0.jar"}]}"#,
            ),
            (
                "META-INF/services/net.minecraftforge.forgespi.locating.IModLocator",
                b"thedarkcolour.kotlinforforge.KotlinModLocator\n",
            ),
            ("META-INF/jarjar/kfflang-4.12.0.jar", kff_inner.get_ref()),
        ],
    );
    write_jar(
        &mods.join("I18nUpdateMod-3.7.0-all.jar"),
        &[
            (
                "META-INF/MANIFEST.MF",
                b"Manifest-Version: 1.0\r\nImplementation-Version: 3.7.0\r\n",
            ),
            (
                "META-INF/neoforge.mods.toml",
                br#"
modLoader="kotlinforforge"
[[mods]]
modId="i18nupdatemod"
version="${file.jarVersion}"
displayName="I18nUpdateMod"
[[dependencies.i18nupdatemod]]
modId="kotlinforforge"
type="required"
versionRange="[4.0,)"
"#,
            ),
        ],
    );

    let (checked, issues) = check_mods_dir(&mods, Some(LoaderKind::NeoForge));
    assert_eq!(checked, 2);
    assert!(
        issues.is_empty(),
        "KotlinForForge + I18nUpdateMod 不应误报：{issues:?}"
    );
}

/// 只含常量池的最小 `MixinBootstrap.class`，`VERSION` 常量为 `version`。
fn fake_mixin_bootstrap(version: &str) -> Vec<u8> {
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

/// 1.8.9 Forge + LiteLoader（自带 Mixin 0.5.3）+ OptiFine（`mods/1.8.9/`）+ EntityCulling（自带 Mixin 0.7.11）
fn liteloader_instance(dir: &Path, with_liteloader: bool) -> (GameDir, lumi_instance::Instance) {
    let game = GameDir::new(dir.to_path_buf());
    let config = lumi_instance::InstanceConfig::new(
        "LL 1.8.9",
        "1.8.9",
        Some(lumi_instance::LoaderRef {
            kind: LoaderKind::Forge,
            version: "11.15.1.1902".into(),
        }),
    );
    let instance = lumi_instance::register(&game, "ll-1.8.9", &config).unwrap();
    let ver_id = instance.version_id();
    let ver_dir = game.version_dir(&ver_id).unwrap();
    std::fs::create_dir_all(&ver_dir).unwrap();
    let liteloader_lib = if with_liteloader {
        r#",{"name":"com.mumfrey:liteloader:1.8.9-SNAPSHOT"}"#
    } else {
        ""
    };
    std::fs::write(
        ver_dir.join(format!("{ver_id}.json")),
        format!(
            r#"{{"id":"{ver_id}","type":"release","mainClass":"net.minecraft.launchwrapper.Launch","minecraftArguments":"--tweakClass net.minecraftforge.fml.common.launcher.FMLTweaker","libraries":[{{"name":"net.minecraft:launchwrapper:1.12"}}{liteloader_lib}]}}"#
        ),
    )
    .unwrap();
    if with_liteloader {
        let lib = game
            .library("com/mumfrey/liteloader/1.8.9-SNAPSHOT/liteloader-1.8.9-SNAPSHOT.jar")
            .unwrap();
        std::fs::create_dir_all(lib.parent().unwrap()).unwrap();
        write_jar(
            &lib,
            &[
                ("org/spongepowered/asm/launch/MixinTweaker.class", b"x"),
                (
                    "org/spongepowered/asm/launch/MixinBootstrap.class",
                    &fake_mixin_bootstrap("0.5.3"),
                ),
            ],
        );
    }

    let inst_dir = game.instance_dir("ll-1.8.9").unwrap();
    let mods = inst_dir.join("mods");
    std::fs::create_dir_all(mods.join("1.8.9")).unwrap();
    write_jar(
        &mods.join("1.8.9/optifine_1.8.9_hd_u_m5.jar"),
        &[(
            "META-INF/MANIFEST.MF",
            b"Manifest-Version: 1.0\r\nTweakClass: optifine.OptiFineForgeTweaker\r\n",
        )],
    );
    write_jar(
        &mods.join("entityculling-forge-mc1.8.9-1.5.0.jar"),
        &[
            (
                "mcmod.info",
                br#"[{"modid":"entityculling","name":"EntityCulling","version":"1.5.0","mcversion":"1.8.9"}]"#,
            ),
            ("org/spongepowered/asm/launch/MixinTweaker.class", b"x"),
            (
                "org/spongepowered/asm/launch/MixinBootstrap.class",
                &fake_mixin_bootstrap("0.7.11-SNAPSHOT"),
            ),
            (
                "entityculling.mixins.json",
                br#"{"package":"dev.tr7zw.entityculling.mixin","client":["RenderManagerMixin","WorldRendererMixin"]}"#,
            ),
        ],
    );
    (game, instance)
}

#[test]
fn warns_when_liteloader_mixin_runtime_preempts_newer_mod_mixin() {
    let dir = tempfile::tempdir().unwrap();
    let (game, instance) = liteloader_instance(dir.path(), true);
    let report = check(&game, &instance, Some(8));

    let runtime = report
        .issues
        .iter()
        .find(|i| i.kind == PreflightIssueKind::MixinConflict && i.target.contains("LiteLoader"))
        .expect("应提示 LiteLoader 自带的 Mixin 抢占");
    assert!(runtime.target.contains("0.5.3"), "{runtime:?}");
    assert!(
        runtime
            .detail
            .contains("EntityCulling（自带 Mixin 0.7.11-SNAPSHOT）")
    );
    assert!(
        runtime
            .detail
            .contains("com.mumfrey:liteloader:1.8.9-SNAPSHOT")
    );
    assert!(
        runtime
            .detail
            .contains("自动优先使用 EntityCulling 自带的 Mixin 0.7.11-SNAPSHOT"),
        "{runtime:?}"
    );

    // #15：OptiFine（在 mods/1.8.9/ 子目录里也要识别）+ 带渲染 Mixin 的模组
    let of = report
        .issues
        .iter()
        .find(|i| i.target.starts_with("OptiFine + "))
        .expect("应提示 OptiFine 与渲染 Mixin 模组的潜在冲突");
    assert!(of.target.contains("EntityCulling"));
    assert!(of.detail.contains("1.8.9/optifine_1.8.9_hd_u_m5.jar"));

    // Java 8 + 1.8.9：不应有 Java 问题，也不应把 OptiFine / LiteLoader 判成加载器错配
    assert!(!report.issues.iter().any(|i| matches!(
        i.kind,
        PreflightIssueKind::JavaTooOld
            | PreflightIssueKind::JavaIncompatible
            | PreflightIssueKind::WrongLoader
    )));
    // OptiFine 在子目录里也要算进已检查的模组数
    assert_eq!(report.checked_mods, 2);
}

#[test]
fn no_mixin_runtime_warning_without_liteloader_and_java_17_is_flagged_for_1_8_9() {
    let dir = tempfile::tempdir().unwrap();
    let (game, instance) = liteloader_instance(dir.path(), false);
    let report = check(&game, &instance, Some(17));
    assert!(
        !report
            .issues
            .iter()
            .any(|i| i.target.contains("LiteLoader")),
        "{:?}",
        report.issues
    );
    // #15 缺 2：1.8.9 选了 Java 17 必须在启动前提示
    assert!(
        report
            .issues
            .iter()
            .any(|i| i.kind == PreflightIssueKind::JavaIncompatible && i.mod_name.is_none())
    );
}

#[test]
fn liteloader_with_newer_or_equal_mixin_does_not_warn() {
    let lite = rules::ClasspathMixinRuntime {
        label: "LiteLoader".into(),
        library: "com.mumfrey:liteloader:1.12.2-SNAPSHOT".into(),
        version: Some("0.7.11".into()),
    };
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path().join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    write_jar(
        &mods.join("old-mixin-mod.jar"),
        &[
            (
                "mcmod.info",
                br#"[{"modid":"oldmod","name":"OldMod","version":"1"}]"#,
            ),
            ("org/spongepowered/asm/launch/MixinTweaker.class", b"x"),
            (
                "org/spongepowered/asm/launch/MixinBootstrap.class",
                &fake_mixin_bootstrap("0.7.10"),
            ),
        ],
    );
    let (_, parsed) = rules::scan_enabled_mods(&mods, None);
    assert!(rules::check_classpath_mixin_runtime(&parsed, &[lite]).is_empty());
}

#[test]
fn universal_all_jars_with_fabric_and_forge_metadata_are_not_wrong_loader() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path().join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    // fabric.mod.json 写在 mods.toml 前面（ZIP 顺序不能影响判定）
    write_jar(
        &mods.join("I18nUpdateMod-3.7.0-all.jar"),
        &[
            (
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"i18nupdatemod","version":"3.7.0","depends":{"fabricloader":"*"}}"#,
            ),
            (
                "META-INF/mods.toml",
                br#"modLoader="javafml"
loaderVersion="[1,)"
[[mods]]
modId="i18nupdatemod"
version="3.7.0"
"#,
            ),
        ],
    );
    write_jar(
        &mods.join("kotlinforforge-4.12.0-all.jar"),
        &[
            (
                "fabric.mod.json",
                br#"{"schemaVersion":1,"id":"kotlinforforge","version":"4.12.0"}"#,
            ),
            (
                "META-INF/mods.toml",
                br#"modLoader="kotlinforforge"
loaderVersion="[4,)"
[[mods]]
modId="kotlinforforge"
version="4.12.0"
"#,
            ),
        ],
    );
    write_jar(
        &mods.join("needs-kff.jar"),
        &[(
            "META-INF/mods.toml",
            br#"modLoader="kotlinforforge"
loaderVersion="[4,)"
[[mods]]
modId="needskff"
version="1.0"
[[dependencies.needskff]]
modId="kotlinforforge"
mandatory=true
versionRange="[4.0,)"
"#,
        )],
    );

    let (_, forge_issues) = check_mods_dir(&mods, Some(LoaderKind::Forge));
    assert!(
        forge_issues.is_empty(),
        "Forge 下不应误报：{forge_issues:?}"
    );

    let (_, fabric_issues) = check_mods_dir(&mods, Some(LoaderKind::Fabric));
    assert!(
        fabric_issues
            .iter()
            .filter(|i| i.kind == PreflightIssueKind::WrongLoader)
            .all(|i| i.detail == "needs-kff.jar"),
        "Fabric 下只有纯 Forge 模组才算错配：{fabric_issues:?}"
    );
}

#[test]
fn duplicate_mod_detail_names_versions_and_what_the_loader_does() {
    let dir = tempfile::tempdir().unwrap();
    let mods = dir.path().join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    for version in ["0.6.9+1.20.1+forge", "0.7.7+1.20.1+forge"] {
        write_jar(
            &mods.join(format!("fzzy_config-{version}.jar")),
            &[(
                "META-INF/mods.toml",
                format!(
                    "modLoader=\"javafml\"\nloaderVersion=\"[47,)\"\n[[mods]]\nmodId=\"fzzy_config\"\nversion=\"{version}\"\n"
                )
                .as_bytes(),
            )],
        );
    }
    let (_, parsed) = rules::scan_enabled_mods(&mods, None);
    let overrides = FabricDepOverrides::default();

    let modern = rules::evaluate_mods(
        &parsed,
        Some(LoaderKind::Forge),
        Some("1.20.1"),
        &[],
        &overrides,
    );
    let dup = modern
        .iter()
        .find(|i| i.kind == PreflightIssueKind::DuplicateModId)
        .unwrap();
    assert!(
        dup.detail
            .contains("fzzy_config-0.6.9+1.20.1+forge.jar（0.6.9+1.20.1+forge）"),
        "{dup:?}"
    );
    assert!(
        dup.detail
            .contains("只加载版本最高的 0.7.7+1.20.1+forge（fzzy_config-0.7.7+1.20.1+forge.jar）"),
        "{dup:?}"
    );
    assert!(!dup.detail.contains("无法启动"));

    let legacy = rules::evaluate_mods(
        &parsed,
        Some(LoaderKind::Forge),
        Some("1.12.2"),
        &[],
        &overrides,
    );
    let dup = legacy
        .iter()
        .find(|i| i.kind == PreflightIssueKind::DuplicateModId)
        .unwrap();
    assert!(
        dup.detail
            .ends_with("当前加载器遇到重复模组会直接报错，无法启动"),
        "{dup:?}"
    );
}
