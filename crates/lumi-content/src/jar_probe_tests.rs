use super::*;
use std::io::Write;
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

fn build_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut buf = Cursor::new(Vec::new());
    {
        let mut writer = ZipWriter::new(&mut buf);
        let opts = SimpleFileOptions::default();
        for (name, data) in entries {
            writer.start_file(*name, opts).unwrap();
            writer.write_all(data).unwrap();
        }
        writer.finish().unwrap();
    }
    buf.into_inner()
}

#[test]
fn parses_72_byte_folded_optifine_manifest_and_tweak_class() {
    let manifest = concat!(
        "Manifest-Version: 1.0\r\n",
        "Implementation-Title: Opti\r\n",
        " Fine HD U M5\r\n",
        "Implementation-Version: 1.8.9_HD_\r\n",
        " U_M5\r\n",
        "TweakClass: optifine.OptiFineForge\r\n",
        " Tweaker\r\n",
    );
    let zip = build_zip(&[
        ("META-INF/MANIFEST.MF", manifest.as_bytes()),
        ("optifine/Config.class", b"\xCA\xFE\xBA\xBE"),
    ]);
    let probe = probe_jar_bytes(&zip).unwrap();
    assert!(probe.is_optifine);
    assert_eq!(probe.mod_id.as_deref(), Some("optifine"));
    assert_eq!(probe.name.as_deref(), Some("OptiFine HD U M5"));
    assert_eq!(probe.version.as_deref(), Some("1.8.9_HD_U_M5"));
    assert_eq!(
        probe.tweak_class.as_deref(),
        Some("optifine.OptiFineForgeTweaker")
    );
    assert_eq!(probe.loader.as_deref(), Some("optifine"));
}

#[test]
fn recognizes_kotlinforforge_langprovider_with_jij() {
    let inner = build_zip(&[(
        "META-INF/mods.toml",
        br#"
modLoader="javafml"
loaderVersion="[47,)"
[[mods]]
modId="kotlinforforge"
version="4.12.0"
displayName="Kotlin for Forge"
"#,
    )]);
    let jarjar_meta = br#"{"jars":[{"identifier":{"group":"thedarkcolour","artifact":"kfflang"},"path":"META-INF/jarjar/kfflang-4.12.0.jar"}]}"#;
    let manifest =
        b"Manifest-Version: 1.0\r\nFMLModType: LANGPROVIDER\r\nImplementation-Version: 4.12.0\r\n";
    let outer = build_zip(&[
        ("META-INF/MANIFEST.MF", manifest),
        ("META-INF/jarjar/metadata.json", jarjar_meta),
        (
            "META-INF/services/net.minecraftforge.forgespi.locating.IModLocator",
            b"thedarkcolour.kotlinforforge.KotlinModLocator\n",
        ),
        ("META-INF/jarjar/kfflang-4.12.0.jar", &inner),
    ]);
    let probe = probe_jar_bytes(&outer).unwrap();
    assert!(probe.is_language_provider_or_library);
    assert_eq!(probe.fml_mod_type.as_deref(), Some("LANGPROVIDER"));
    assert!(probe.has_recognized_identity());
    assert!(probe.matches_id("kotlinforforge"));
    assert!(probe.matches_id("kfflang"));
}

#[test]
fn parses_jsonc_fabric_mod_json_with_java_and_breaks() {
    let jsonc = r#"{
      // 野生注释 + 尾逗号
      "schemaVersion": 1,
      "id": "sodium",
      "version": "0.6.13",
      "name": "Sodium",
      "provides": ["indium"],
      "depends": {
        "fabricloader": ">=0.16.0",
        "minecraft": ["1.21.1", "1.21.4"],
        "java": ">=21",
      },
      "breaks": {
        "optifabric": "*",
      },
      "mixins": ["sodium.mixins.json"],
    }"#
    .as_bytes();
    let zip = build_zip(&[
        ("fabric.mod.json", jsonc),
        ("sodium.mixins.json", br#"{"required":true}"#),
    ]);
    let probe = probe_jar_bytes(&zip).unwrap();
    assert_eq!(probe.loader.as_deref(), Some("fabric"));
    assert_eq!(probe.mod_id.as_deref(), Some("sodium"));
    assert!(probe.has_mixin_config);
    assert_eq!(probe.minecraft_range.as_deref(), Some("1.21.1 || 1.21.4"));
    assert_eq!(probe.java_range.as_ref().unwrap().min_major(), Some(21));
    assert!(probe.matches_id("indium"));
    assert_eq!(probe.breaks.len(), 1);
    assert_eq!(probe.breaks[0].id, "optifabric");
}

#[test]
fn parses_litemod_with_mixin_tweaker_and_jar_version_placeholder() {
    let litemod = br#"{
      "name": "VoxelMap",
      "version": "1.6.22",
      "mcversion": "1.8.9",
      "mixinConfigs": ["mixins.voxelmap.json"]
    }"#;
    let zip = build_zip(&[
        ("litemod.json", litemod),
        ("org/spongepowered/asm/launch/MixinTweaker.class", b"class"),
    ]);
    let probe = probe_jar_bytes(&zip).unwrap();
    assert_eq!(probe.loader.as_deref(), Some("liteloader"));
    assert_eq!(probe.mod_id.as_deref(), Some("VoxelMap"));
    assert_eq!(probe.minecraft_range.as_deref(), Some("1.8.9"));
    assert!(probe.has_mixin_config);

    let neo = build_zip(&[
        (
            "META-INF/MANIFEST.MF",
            b"Manifest-Version: 1.0\r\nImplementation-Version: 3.7.0\r\n",
        ),
        (
            "META-INF/neoforge.mods.toml",
            br#"
modLoader="javafml"
loaderVersion="[1,)"
[[mods]]
modId="i18nupdatemod"
version="${file.jarVersion}"
displayName="I18nUpdateMod"
[[dependencies.i18nupdatemod]]
modId="kotlinforforge"
type="required"
versionRange="[4.0,)"
[[dependencies.i18nupdatemod]]
modId="optifine"
type="incompatible"
versionRange="*"
"#,
        ),
    ]);
    let neo_probe = probe_jar_bytes(&neo).unwrap();
    assert_eq!(neo_probe.loader.as_deref(), Some("neoforge"));
    assert_eq!(neo_probe.version.as_deref(), Some("3.7.0"));
    assert!(neo_probe.depends.iter().any(|d| d.id == "kotlinforforge"));
    assert!(neo_probe.breaks.iter().any(|b| b.id == "optifine"));
}

/// 构造只含常量池的最小类文件（足够让 `class_constant_version` 解析）。
fn fake_class(utf8s: &[&str]) -> Vec<u8> {
    let mut out = vec![0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, 52];
    // Utf8 条目 + 一个 Long（占两个槽位）+ 一个 Class 引用
    let count = u16::try_from(utf8s.len() + 1 + 2 + 1).unwrap();
    out.extend_from_slice(&count.to_be_bytes());
    out.push(5);
    out.extend_from_slice(&42u64.to_be_bytes());
    out.push(7);
    out.extend_from_slice(&1u16.to_be_bytes());
    for s in utf8s {
        out.push(1);
        out.extend_from_slice(&u16::try_from(s.len()).unwrap().to_be_bytes());
        out.extend_from_slice(s.as_bytes());
    }
    out
}

#[test]
fn reads_bundled_mixin_runtime_version_and_mixin_classes() {
    let bootstrap = fake_class(&[
        "org/spongepowered/asm/launch/MixinBootstrap",
        "VERSION",
        "Ljava/lang/String;",
        "0.7.11-SNAPSHOT",
        "1.8",
    ]);
    let mixins = br#"{
      "package": "dev.tr7zw.entityculling.mixin",
      "compatibilityLevel": "JAVA_8",
      "client": ["RenderManagerMixin", "WorldRendererMixin"],
      "mixins": ["MinecraftMixin"]
    }"#;
    let zip = build_zip(&[
        (
            "mcmod.info",
            br#"[{"modid":"entityculling","name":"EntityCulling","version":"1.5.0"}]"#,
        ),
        ("org/spongepowered/asm/launch/MixinTweaker.class", b"x"),
        (
            "org/spongepowered/asm/launch/MixinBootstrap.class",
            &bootstrap,
        ),
        ("entityculling.mixins.json", mixins),
    ]);
    let probe = probe_jar_bytes(&zip).unwrap();
    assert!(probe.bundles_mixin_runtime);
    assert_eq!(
        probe.mixin_runtime_version.as_deref(),
        Some("0.7.11-SNAPSHOT")
    );
    assert!(
        probe
            .mixin_classes
            .contains(&"dev.tr7zw.entityculling.mixin.RenderManagerMixin".to_owned())
    );
    assert_eq!(probe.mixin_classes.len(), 3);

    assert_eq!(
        compare_mixin_versions("0.5.3", "0.7.11-SNAPSHOT"),
        std::cmp::Ordering::Less
    );
    assert_eq!(class_constant_version(b"not a class"), None);
    assert_eq!(class_constant_version(&bootstrap[..12]), None);
}

#[test]
fn marks_optifine_and_litemods_as_loader_components_in_content_list() {
    use crate::{ContentKind, component_of};
    assert_eq!(
        component_of(ContentKind::Mod, "", "1.8.9/optifine_1.8.9_hd_u_m5.jar").as_deref(),
        Some("OptiFine")
    );
    assert_eq!(
        component_of(ContentKind::Mod, "OptiFine HD U M5", "of.jar").as_deref(),
        Some("OptiFine")
    );
    assert_eq!(
        component_of(ContentKind::Mod, "VoxelMap", "1.8.9/voxelmap.litemod").as_deref(),
        Some("LiteLoader")
    );
    assert_eq!(component_of(ContentKind::Mod, "Sodium", "sodium.jar"), None);
    assert_eq!(
        component_of(ContentKind::ResourcePack, "", "optifine-pack.zip"),
        None
    );
}
