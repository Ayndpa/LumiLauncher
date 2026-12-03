use std::time::{Duration, UNIX_EPOCH};

use image::{Rgb, RgbImage, Rgba, RgbaImage};

use super::*;

/// 有细节的「游戏画面」：棋盘格（不管多大，缩小算分时格子都一样大）加一点渐变
fn scene(width: u32, height: u32) -> RgbImage {
    let block = (width / 40).max(1);
    RgbImage::from_fn(width, height, |x, y| {
        let check = ((x / block + y / block) % 2) as u8 * 90;
        Rgb([60 + check, 90 + check, (x % 200) as u8])
    })
}

/// 开着菜单：整个画面压暗到四分之一
fn darkened(image: &RgbImage) -> RgbImage {
    RgbImage::from_fn(image.width(), image.height(), |x, y| {
        let p = image.get_pixel(x, y);
        Rgb([p[0] / 4, p[1] / 4, p[2] / 4])
    })
}

fn write_png(path: &Path, image: &DynamicImage) {
    image.save_with_format(path, ImageFormat::Png).unwrap();
}

#[test]
fn blank_screens_have_no_score_and_menus_score_lower() {
    let black = RgbImage::from_pixel(640, 360, Rgb([0, 0, 0]));
    assert_eq!(detail_score(&black), None, "黑屏");
    let loading = RgbImage::from_pixel(640, 360, Rgb([70, 50, 40]));
    assert_eq!(detail_score(&loading), None, "纯色加载画面");
    assert_eq!(detail_score(&scene(32, 32)), None, "太小");

    let playing = scene(1280, 720);
    let menu = darkened(&playing);
    let a = detail_score(&playing).unwrap();
    let b = detail_score(&menu).unwrap();
    assert!(b * 10 < a * 6, "压暗后细节分明显变低：{a} → {b}");
}

#[test]
fn keeps_the_newest_few_and_skips_menu_shots() {
    let dir = tempfile::tempdir().unwrap();
    let playing = scene(2560, 1440);
    let menu = darkened(&playing);
    let minute = 60_000;
    let base = 1_800_000_000_000_u64;

    let first = save_auto(dir.path(), "New World", &playing, base)
        .unwrap()
        .unwrap();
    let saved = image::image_dimensions(&first).unwrap();
    // 2560×1440 自动界面缩放是 6：底下 52×6 = 312 像素的快捷栏裁掉，再缩到 1920 宽
    assert_eq!(saved, (1920, 846), "去掉快捷栏后缩到 1920 宽");
    save_auto(dir.path(), "New World", &playing, base + 3 * minute).unwrap();
    // 最新的一张刚好开着背包：跳过它，用前一张
    save_auto(dir.path(), "New World", &menu, base + 6 * minute).unwrap();
    let covers = Covers::load(dir.path());
    let best = covers.auto("New World").unwrap();
    assert!(
        best.file_name()
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with(&(base + 3 * minute).to_string()),
        "选的是 {}",
        best.display()
    );

    save_auto(dir.path(), "New World", &playing, base + 9 * minute).unwrap();
    save_auto(dir.path(), "New World", &playing, base + 12 * minute).unwrap();
    save_auto(dir.path(), "New World", &playing, base + 15 * minute).unwrap();
    let left = auto_entries(&auto_dir(dir.path(), "New World"));
    assert_eq!(left.len(), AUTO_KEEP, "只留最近 5 张");
    assert_eq!(left[0].time, base + 15 * minute);
    assert_eq!(
        covers.auto("New World").unwrap(),
        left[0].path,
        "最新的正常画面"
    );

    assert_eq!(covers.auto("别的世界"), None);
    assert_eq!(
        save_auto(
            dir.path(),
            "New World",
            &RgbImage::new(800, 600),
            base + 18 * minute
        )
        .unwrap(),
        None,
        "黑屏不存"
    );
}

#[test]
fn locking_auto_cover_pins_it_and_pauses_overwrites() {
    let dir = tempfile::tempdir().unwrap();
    let playing = scene(1280, 720);
    let base = 1_800_000_000_000_u64;
    let minute = 60_000;

    save_auto(dir.path(), "W", &playing, base).unwrap();
    save_auto(dir.path(), "W", &playing, base + minute).unwrap();
    let items = list_auto(dir.path(), "W");
    assert_eq!(items.len(), 2);
    let older = items[1].file.clone();

    assert!(lock_auto(dir.path(), "W", &older).unwrap());
    assert!(is_auto_locked(dir.path(), "W"));
    assert_eq!(
        Covers::load(dir.path())
            .auto("W")
            .unwrap()
            .file_name()
            .unwrap()
            .to_str()
            .unwrap(),
        older
    );
    // 锁定期间不再写入新的自动封面
    assert_eq!(
        save_auto(dir.path(), "W", &playing, base + 2 * minute).unwrap(),
        None
    );
    assert_eq!(list_auto(dir.path(), "W").len(), 2);
    // 非法路径与不存在的文件被拒绝
    assert!(!lock_auto(dir.path(), "W", "../evil.jpg").unwrap());
    assert!(!lock_auto(dir.path(), "W", "999-1.jpg").unwrap());

    assert!(unlock_auto(dir.path(), "W").unwrap());
    assert!(!is_auto_locked(dir.path(), "W"));
    assert!(!unlock_auto(dir.path(), "W").unwrap());
    assert!(
        save_auto(dir.path(), "W", &playing, base + 3 * minute)
            .unwrap()
            .is_some()
    );
}

#[test]
fn old_shots_from_another_session_do_not_outvote_new_ones() {
    let entries = vec![
        AutoEntry {
            path: "c".into(),
            time: 100 * 60_000,
            score: 100,
        },
        AutoEntry {
            path: "b".into(),
            time: 40 * 60_000,
            score: 900,
        },
        AutoEntry {
            path: "a".into(),
            time: 37 * 60_000,
            score: 900,
        },
    ];
    assert_eq!(
        best_auto(&entries).unwrap().path,
        PathBuf::from("c"),
        "上一次游玩细节再多，也不压过这次的"
    );
    assert_eq!(best_auto(&[]), None);
}

#[test]
fn custom_backgrounds_are_copied_checked_and_can_be_reset() {
    let dir = tempfile::tempdir().unwrap();
    let pictures = tempfile::tempdir().unwrap();
    let wide = pictures.path().join("wallpaper.png");
    write_png(&wide, &DynamicImage::ImageRgb8(scene(1600, 900)));
    let portrait = pictures.path().join("立绘.png");
    let art = RgbaImage::from_fn(600, 1000, |x, _| {
        if x < 100 {
            Rgba([0, 0, 0, 0])
        } else {
            Rgba([200, 120, 160, 255])
        }
    });
    write_png(&portrait, &DynamicImage::ImageRgba8(art));

    assert_eq!(
        set_custom(dir.path(), "w", &wide, 1).unwrap(),
        ImageFit::Cover
    );
    let (first, fit) = Covers::load(dir.path()).custom("w").unwrap();
    assert_eq!(fit, ImageFit::Cover);
    assert!(
        first.starts_with(covers_dir(dir.path())),
        "复制到实例自己的文件夹"
    );

    // 换一张：新文件名（地址会变），旧文件删掉；立绘默认完整显示
    assert_eq!(
        set_custom(dir.path(), "w", &portrait, 2).unwrap(),
        ImageFit::Contain
    );
    let (second, fit) = Covers::load(dir.path()).custom("w").unwrap();
    assert_ne!(first, second);
    assert!(!first.exists(), "旧图删掉了");
    assert_eq!(fit, ImageFit::Contain);

    assert!(set_fit(dir.path(), "w", ImageFit::Cover).unwrap());
    assert_eq!(
        Covers::load(dir.path()).custom("w").unwrap().1,
        ImageFit::Cover
    );
    assert!(!set_fit(dir.path(), "没选过", ImageFit::Cover).unwrap());

    assert!(clear_custom(dir.path(), "w").unwrap());
    assert!(!second.exists());
    assert_eq!(Covers::load(dir.path()).custom("w"), None);
    assert!(!clear_custom(dir.path(), "w").unwrap(), "已经恢复过了");
}

#[test]
fn rejects_files_that_are_not_pictures_or_too_small() {
    let dir = tempfile::tempdir().unwrap();
    let pictures = tempfile::tempdir().unwrap();
    let fake = pictures.path().join("fake.png");
    std::fs::write(&fake, b"not really a png").unwrap();
    assert!(matches!(
        set_custom(dir.path(), "w", &fake, 1),
        Err(CoverError::Unsupported)
    ));
    let tiny = pictures.path().join("tiny.png");
    write_png(&tiny, &DynamicImage::ImageRgb8(scene(32, 32)));
    assert!(matches!(
        set_custom(dir.path(), "w", &tiny, 1),
        Err(CoverError::TooSmall)
    ));
    assert_eq!(
        Covers::load(dir.path()).custom("w"),
        None,
        "失败时什么都不留"
    );
}

#[test]
fn gui_scale_matches_the_game() {
    assert_eq!(gui_scale(1920, 1080, 0), 4);
    assert_eq!(gui_scale(1920, 1080, 2), 2, "设置了就不超过设置的值");
    assert_eq!(gui_scale(1280, 720, 0), 3);
    assert_eq!(gui_scale(854, 480, 0), 2);
    assert_eq!(gui_scale(640, 480, 0), 2);
    assert_eq!(gui_scale(320, 240, 0), 1);
}

#[test]
fn reads_the_gui_scale_from_options() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(
        gui_scale_setting(dir.path()),
        0,
        "没有 options.txt 按自动算"
    );
    std::fs::write(
        dir.path().join("options.txt"),
        "version:3955\nguiScale:2\nfov:0.0\n",
    )
    .unwrap();
    assert_eq!(gui_scale_setting(dir.path()), 2);
}

#[test]
fn auto_covers_drop_the_crosshair_and_hotbar() {
    // 1280×720 自动缩放是 3：准星 15×3 = 45 像素居中，快捷栏 22×3 = 66 像素贴底
    let sky = Rgb([120, 160, 220]);
    let mut shot = RgbImage::from_pixel(1280, 720, sky);
    for d in 0..45 {
        for t in 0..3 {
            shot.put_pixel(618 + d, 359 + t, Rgb([255, 255, 255]));
            shot.put_pixel(639 + t, 338 + d, Rgb([255, 255, 255]));
        }
    }
    for y in 654..720 {
        for x in 400..880 {
            shot.put_pixel(x, y, Rgb([20, 20, 20]));
        }
    }
    let clean = without_hud(&shot, 0);
    assert_eq!(clean.dimensions(), (1280, 720 - 52 * 3), "快捷栏那一截裁掉");
    assert!(clean.pixels().all(|p| *p == sky), "准星补成了周围的天空色");

    // 设置成 2 倍界面时准星和快捷栏都更小，裁掉的也更少
    assert_eq!(without_hud(&shot, 2).height(), 720 - 52 * 2);
    // 很扁的图（裁完不到一半高）只补准星、不裁
    let flat = RgbImage::from_pixel(320, 100, sky);
    assert_eq!(without_hud(&flat, 0).dimensions(), (320, 100));
}

#[test]
fn finds_the_world_that_is_open_by_its_session_lock() {
    let dir = tempfile::tempdir().unwrap();
    let saves = dir.path().join("saves");
    for name in ["old", "now"] {
        std::fs::create_dir_all(saves.join(name)).unwrap();
        std::fs::write(saves.join(name).join("session.lock"), "☃").unwrap();
    }
    std::fs::create_dir_all(saves.join("no-lock")).unwrap();
    let old = std::fs::File::options()
        .write(true)
        .open(saves.join("old/session.lock"))
        .unwrap();
    old.set_modified(SystemTime::now() - Duration::from_secs(3600))
        .unwrap();

    let since = SystemTime::now() - Duration::from_secs(60);
    assert_eq!(open_world(dir.path(), since).as_deref(), Some("now"));
    assert_eq!(
        open_world(dir.path(), SystemTime::now() + Duration::from_secs(60)),
        None,
        "进世界以后没有存档被打开（多人游戏）"
    );
    assert_eq!(open_world(&dir.path().join("nothing"), UNIX_EPOCH), None);
}

#[test]
fn instance_custom_cover_saves_loads_and_clears() {
    let dir = tempfile::tempdir().unwrap();
    let img = RgbImage::from_pixel(320, 180, Rgb([72, 130, 180]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgb8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .unwrap();

    let fit = set_instance_custom_bytes(dir.path(), &bytes, 1_000).unwrap();
    assert_eq!(fit, ImageFit::Cover);
    let (path, loaded_fit) = instance_custom(dir.path()).unwrap();
    assert!(path.is_file());
    assert_eq!(loaded_fit, ImageFit::Cover);

    assert!(clear_instance_custom(dir.path()).unwrap());
    assert!(instance_custom(dir.path()).is_none());
    assert!(!path.exists());
}

#[test]
fn custom_cover_accepts_animated_and_video_magic_bytes_and_rejects_fakes() {
    let dir = tempfile::tempdir().unwrap();
    let src = tempfile::tempdir().unwrap();

    let gif_ok = src.path().join("loop.gif");
    let mut gif_bytes = b"GIF89a".to_vec();
    gif_bytes.extend_from_slice(&128u16.to_le_bytes());
    gif_bytes.extend_from_slice(&72u16.to_le_bytes());
    gif_bytes.extend_from_slice(&[0u8; 16]);
    std::fs::write(&gif_ok, &gif_bytes).unwrap();
    assert_eq!(
        set_custom(dir.path(), "w", &gif_ok, 1).unwrap(),
        ImageFit::Cover
    );

    let gif_tiny = src.path().join("tiny.gif");
    let mut tiny_bytes = b"GIF89a".to_vec();
    tiny_bytes.extend_from_slice(&32u16.to_le_bytes());
    tiny_bytes.extend_from_slice(&32u16.to_le_bytes());
    std::fs::write(&gif_tiny, &tiny_bytes).unwrap();
    assert!(matches!(
        set_custom(dir.path(), "w", &gif_tiny, 2),
        Err(CoverError::TooSmall)
    ));

    let webp_ok = src.path().join("cover.webp");
    std::fs::write(&webp_ok, b"RIFF\x24\x00\x00\x00WEBPVP8 ").unwrap();
    assert_eq!(
        set_custom(dir.path(), "w", &webp_ok, 3).unwrap(),
        ImageFit::Cover
    );

    let mp4_ok = src.path().join("motion.mp4");
    let mut mp4_bytes = vec![0x00, 0x00, 0x00, 0x18];
    mp4_bytes.extend_from_slice(b"ftypisom\x00\x00\x02\x00");
    std::fs::write(&mp4_ok, &mp4_bytes).unwrap();
    assert_eq!(
        set_custom(dir.path(), "w", &mp4_ok, 4).unwrap(),
        ImageFit::Cover
    );
    let (saved_mp4, _) = Covers::load(dir.path()).custom("w").unwrap();
    assert!(is_video_path(&saved_mp4));

    let webm_ok = src.path().join("motion.webm");
    std::fs::write(&webm_ok, [0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81]).unwrap();
    assert_eq!(
        set_custom(dir.path(), "w", &webm_ok, 5).unwrap(),
        ImageFit::Cover
    );
    let (saved_webm, _) = Covers::load(dir.path()).custom("w").unwrap();
    assert!(is_video_path(&saved_webm));

    let fake_mp4 = src.path().join("fake.mp4");
    std::fs::write(&fake_mp4, b"not a real video container").unwrap();
    assert!(matches!(
        set_custom(dir.path(), "w", &fake_mp4, 6),
        Err(CoverError::Unsupported)
    ));

    // 超过图片 32 MiB 限制的大体积 RIFF/WebP 或 PNG 会被拒绝
    let huge_png = vec![0u8; (CUSTOM_MAX_BYTES as usize) + 1];
    assert!(matches!(
        validate_media_bytes(&huge_png, false),
        Err(CoverError::TooLarge)
    ));
}
