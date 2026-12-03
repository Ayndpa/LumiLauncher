use super::*;
use crate::instance::{InstanceConfig, InstanceOverrides};

fn make_instance(
    game: &GameDir,
    id: &str,
    sync_disabled: bool,
    sync_exclusions: InstanceSyncExclusions,
) -> Instance {
    let config = InstanceConfig {
        format: 2,
        name: id.to_owned(),
        game_version: "1.21.1".to_owned(),
        loader: None,
        version_id: "1.21.1".to_owned(),
        created_at: 1.0,
        source: None,
        last_played: None,
        recommended_memory_mb: None,
        overrides: InstanceOverrides {
            sync_disabled,
            sync_exclusions,
            ..InstanceOverrides::default()
        },
        group: None,
        pinned_at: None,
        cover_preset: None,
        link: None,
    };
    let inst_dir = game.instances().join(id);
    std::fs::create_dir_all(inst_dir.join(META_DIR)).unwrap();
    write_json_atomic(&inst_dir.join(META_DIR).join("instance.json"), &config).unwrap();
    instance::load(game, id).unwrap().unwrap()
}

#[test]
fn options_sync_only_touches_enabled_keys_and_creates_first_backup() {
    let temp = tempfile::tempdir().unwrap();
    let game = GameDir::new(temp.path());
    let inst_a = make_instance(&game, "A", false, InstanceSyncExclusions::default());
    let inst_b = make_instance(&game, "B", false, InstanceSyncExclusions::default());

    let dir_a = inst_a.game_dir(&game).unwrap();
    let dir_b = inst_b.game_dir(&game).unwrap();

    std::fs::write(
        dir_a.join("options.txt"),
        "key_key.jump:key.keyboard.r\nsoundCategory_master:0.4\nrenderDistance:20\nmod.customKey:fromA\n",
    )
    .unwrap();
    std::fs::write(
        dir_b.join("options.txt"),
        "key_key.jump:key.keyboard.space\nrenderDistance:8\nmod.customKey:fromB\n",
    )
    .unwrap();

    let settings = SyncSettings {
        enabled: true,
        options: true,
        options_categories: OptionsSyncCategories {
            keybinds: true,
            audio: true,
            video: false,
            accessibility: true,
        },
        servers: false,
        resource_packs: false,
        shader_packs: false,
        command_history: false,
        hotbar: false,
    };

    sync_after_exit(&game, &settings, &inst_a).unwrap();
    sync_before_launch(&game, &settings, &inst_b).unwrap();

    let b_opts = read_options_map(&dir_b.join("options.txt"));
    assert_eq!(
        b_opts.get("key_key.jump").map(String::as_str),
        Some("key.keyboard.r")
    );
    assert_eq!(
        b_opts.get("soundCategory_master").map(String::as_str),
        Some("0.4")
    );
    assert_eq!(
        b_opts.get("renderDistance").map(String::as_str),
        Some("8"),
        "未启用的视频键保持实例 B 自己的值"
    );
    assert_eq!(
        b_opts.get("mod.customKey").map(String::as_str),
        Some("fromB"),
        "模组特有键不受影响"
    );

    let backup = std::fs::read_to_string(
        dir_b
            .join(META_DIR)
            .join(FIRST_BACKUP_DIR)
            .join("options.txt"),
    )
    .unwrap();
    assert!(backup.contains("key_key.jump:key.keyboard.space"));
}

#[test]
fn servers_sync_merges_without_duplicates_or_data_loss() {
    let temp = tempfile::tempdir().unwrap();
    let game = GameDir::new(temp.path());
    let inst_a = make_instance(&game, "A", false, InstanceSyncExclusions::default());
    let inst_b = make_instance(&game, "B", false, InstanceSyncExclusions::default());

    let dir_a = inst_a.game_dir(&game).unwrap();
    let dir_b = inst_b.game_dir(&game).unwrap();

    servers::add(&dir_a, "生存服", "play.a.example").unwrap();
    servers::add(&dir_b, "建筑服", "play.b.example").unwrap();

    let settings = SyncSettings {
        enabled: true,
        options: false,
        servers: true,
        ..SyncSettings::default()
    };

    let result = sync_apply(&game, &settings, SyncStrategy::Merge, None).unwrap();
    assert_eq!(result.updated_instances, 2);

    let a_list = servers::list(&dir_a);
    let b_list = servers::list(&dir_b);
    assert_eq!(a_list.len(), 2);
    assert_eq!(b_list.len(), 2);
    assert!(a_list.iter().any(|s| s.address == "play.b.example"));
    assert!(b_list.iter().any(|s| s.address == "play.a.example"));
}

#[test]
fn pack_sync_links_shared_packs_and_never_deletes_private_packs() {
    let temp = tempfile::tempdir().unwrap();
    let game = GameDir::new(temp.path());
    let inst = make_instance(&game, "Survival", false, InstanceSyncExclusions::default());
    let dir = inst.game_dir(&game).unwrap();

    std::fs::create_dir_all(dir.join(RESOURCE_PACKS_DIR)).unwrap();
    std::fs::write(dir.join(RESOURCE_PACKS_DIR).join("private.zip"), b"private").unwrap();

    let shared_rp = shared_folder_path(&game, SharedFolderKind::ResourcePacks);
    std::fs::create_dir_all(&shared_rp).unwrap();
    std::fs::write(shared_rp.join("shared.zip"), b"shared-pack").unwrap();

    let settings = SyncSettings {
        enabled: true,
        options: false,
        servers: false,
        resource_packs: true,
        shader_packs: false,
        ..SyncSettings::default()
    };

    sync_before_launch(&game, &settings, &inst).unwrap();
    assert!(dir.join(RESOURCE_PACKS_DIR).join("shared.zip").is_file());
    assert!(dir.join(RESOURCE_PACKS_DIR).join("private.zip").is_file());

    std::fs::remove_file(shared_rp.join("shared.zip")).unwrap();
    sync_before_launch(&game, &settings, &inst).unwrap();
    assert!(!dir.join(RESOURCE_PACKS_DIR).join("shared.zip").exists());
    assert!(dir.join(RESOURCE_PACKS_DIR).join("private.zip").is_file());
}

#[test]
fn detached_instances_are_excluded_from_sync() {
    let temp = tempfile::tempdir().unwrap();
    let game = GameDir::new(temp.path());
    let inst_a = make_instance(&game, "Synced", false, InstanceSyncExclusions::default());
    let inst_b = make_instance(&game, "Detached", true, InstanceSyncExclusions::default());

    let dir_a = inst_a.game_dir(&game).unwrap();
    let dir_b = inst_b.game_dir(&game).unwrap();
    std::fs::write(dir_a.join("options.txt"), "key_key.jump:key.keyboard.k\n").unwrap();
    std::fs::write(
        dir_b.join("options.txt"),
        "key_key.jump:key.keyboard.space\n",
    )
    .unwrap();

    let settings = SyncSettings {
        enabled: true,
        options: true,
        servers: false,
        ..SyncSettings::default()
    };

    let overview = sync_overview(&game, &settings);
    assert_eq!(overview.participating_instances, 1);
    assert_eq!(overview.detached_instances, 1);

    sync_apply(&game, &settings, SyncStrategy::Merge, None).unwrap();
    let b_opts = read_options_map(&dir_b.join("options.txt"));
    assert_eq!(
        b_opts.get("key_key.jump").map(String::as_str),
        Some("key.keyboard.space"),
        "脱离同步的实例不受影响"
    );
}

#[test]
fn command_history_and_hotbar_sync_with_exclusions_and_backup() {
    let temp = tempfile::tempdir().unwrap();
    let game = GameDir::new(temp.path());
    let inst_a = make_instance(&game, "BuilderA", false, InstanceSyncExclusions::default());
    let inst_b = make_instance(
        &game,
        "BuilderB",
        false,
        InstanceSyncExclusions {
            hotbar: true,
            ..InstanceSyncExclusions::default()
        },
    );
    let dir_a = inst_a.game_dir(&game).unwrap();
    let dir_b = inst_b.game_dir(&game).unwrap();

    std::fs::write(
        dir_a.join(COMMAND_HISTORY_FILE),
        "/gamemode creative\n/time set day\n",
    )
    .unwrap();
    std::fs::write(
        dir_b.join(COMMAND_HISTORY_FILE),
        "/time set day\n/weather clear\n",
    )
    .unwrap();
    std::fs::write(dir_a.join(HOTBAR_FILE), b"hotbar-from-a").unwrap();
    std::fs::write(dir_b.join(HOTBAR_FILE), b"hotbar-from-b").unwrap();

    let settings = SyncSettings {
        enabled: true,
        options: false,
        servers: false,
        resource_packs: false,
        shader_packs: false,
        command_history: true,
        hotbar: true,
        ..SyncSettings::default()
    };

    let res = sync_apply(&game, &settings, SyncStrategy::Merge, None).unwrap();
    assert!(res.commands_merged >= 2);

    let a_cmds = read_command_lines(&dir_a.join(COMMAND_HISTORY_FILE));
    let b_cmds = read_command_lines(&dir_b.join(COMMAND_HISTORY_FILE));
    assert_eq!(a_cmds.len(), 3);
    assert_eq!(b_cmds.len(), 3);
    assert!(a_cmds.contains(&"/weather clear".to_owned()));
    assert!(b_cmds.contains(&"/gamemode creative".to_owned()));

    // BuilderB 单独排除了 hotbar，其 hotbar.nbt 必须保持原样
    assert_eq!(
        std::fs::read(dir_b.join(HOTBAR_FILE)).unwrap(),
        b"hotbar-from-b"
    );
}
