//! 主窗口第一次打开时的大小（3.4 阶段 5）：按当前显示器的可用区域（去掉任务栏）算。
//! 放得下就是默认的 1200×800（3:2）；放不下按 3:2 等比缩到可用区域的 90% 以内；大屏放大到 1350×900；
//! 都不小于最小尺寸 940×600（1080p、100% 缩放时能左右二分屏）。之后记住用户自己拖的大小（window-state 插件），
//! 换到更小的显示器、记住的大小放不下时再按这里重算。
//! 默认大小改过一次（3.4：1180×760 → 1200×800）：升级后第一次打开时，3.4 之前记住的大小不算，按新规则重算一次。

use std::path::Path;

use tauri::{AppHandle, LogicalSize, Manager, WebviewWindow};

/// 默认大小（逻辑像素）。要和 `tauri.conf.json` 里主窗口的 width / height 一致
pub const DEFAULT: (f64, f64) = (1200.0, 800.0);
/// 大屏（可用区域逻辑尺寸至少 2048×1200）用的大小
const LARGE: (f64, f64) = (1350.0, 900.0);
const LARGE_SCREEN: (f64, f64) = (2048.0, 1200.0);
/// 最小尺寸。要和 `tauri.conf.json` 里主窗口的 minWidth / minHeight 一致
pub const MIN: (f64, f64) = (940.0, 600.0);
/// 第一次打开时最多占可用区域的这么多
const FIT: f64 = 0.9;
/// window-state 插件记住窗口状态的文件（插件的默认文件名，放在应用配置目录）
const STATE_FILE: &str = ".window-state.json";
/// 窗口大小规则的版本：默认大小改了、要让已经记住旧大小的人也按新规则重算一次时改它
const RULE_VERSION: &str = "3.4";
/// 记下「已经按哪一版规则算过」的文件（应用配置目录）
const RULE_FILE: &str = ".window-size-rule";

/// 第一次打开时的大小（逻辑像素）；`work_w` / `work_h` 是显示器可用区域的逻辑尺寸
pub fn first_size(work_w: f64, work_h: f64) -> (f64, f64) {
    if work_w >= LARGE_SCREEN.0 && work_h >= LARGE_SCREEN.1 {
        return LARGE;
    }
    let ratio = (work_w * FIT / DEFAULT.0)
        .min(work_h * FIT / DEFAULT.1)
        .min(1.0);
    let width = (DEFAULT.0 * ratio).floor().max(MIN.0);
    let height = (DEFAULT.1 * ratio).floor().max(MIN.1);
    (width, height)
}

/// 记住的大小在这块屏幕的可用区域里放得下
pub fn fits(size: (f64, f64), work: (f64, f64)) -> bool {
    size.0 <= work.0 && size.1 <= work.1
}

/// window-state 插件有没有按现在这版规则记住过主窗口的大小（第一次打开、刚升级到新规则时都没有）
pub fn remembered(handle: &AppHandle, label: &str) -> bool {
    let Ok(dir) = handle.path().app_config_dir() else {
        return false;
    };
    // 旧规则下记住的大小不算（那时默认还是 1180×760），按屏幕重算一次；
    // 记下新规则以后窗口还没正常关过（插件还没存下新的大小，比如第一次打开就崩了）也再算一次
    if !rule_is_current(&dir) || !saved_after_rule(&dir) {
        return false;
    }
    let Ok(text) = std::fs::read_to_string(dir.join(STATE_FILE)) else {
        return false;
    };
    serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|states| states.get(label)?.get("width")?.as_u64())
        .is_some_and(|width| width > 0)
}

/// 配置目录里记的规则版本是不是现在这一版
fn rule_is_current(dir: &Path) -> bool {
    std::fs::read_to_string(dir.join(RULE_FILE)).is_ok_and(|text| text.trim() == RULE_VERSION)
}

/// 窗口状态文件是不是在记下规则之后才存的（正常关窗口时插件会重存一遍）
fn saved_after_rule(dir: &Path) -> bool {
    let modified = |name: &str| std::fs::metadata(dir.join(name)).and_then(|meta| meta.modified());
    matches!((modified(STATE_FILE), modified(RULE_FILE)), (Ok(state), Ok(rule)) if state >= rule)
}

/// 按现在这版规则算过大小了，记一笔；之后就照用户自己拖的大小
pub fn mark_rule_applied(handle: &AppHandle) {
    let Ok(dir) = handle.path().app_config_dir() else {
        return;
    };
    if rule_is_current(&dir) {
        return;
    }
    if let Err(error) =
        launcher_core::fs::write_atomic(&dir.join(RULE_FILE), RULE_VERSION.as_bytes())
    {
        tracing::warn!(%error, "记不下窗口大小规则的版本，下次打开会再按屏幕算一次");
    }
}

/// 第一次打开，或者记住的大小在现在的屏幕上放不下时，按屏幕重算大小并居中；最大化的窗口不动
pub fn fit_to_screen(window: &WebviewWindow, remembered: bool) {
    if window.is_maximized().unwrap_or(false) {
        return;
    }
    let monitor = match window.current_monitor() {
        Ok(Some(monitor)) => monitor,
        Ok(None) => match window.primary_monitor() {
            Ok(Some(monitor)) => monitor,
            _ => return,
        },
        Err(error) => {
            tracing::warn!(%error, "读不到窗口所在的显示器，窗口保持原来的大小");
            return;
        }
    };
    let scale = monitor.scale_factor();
    let work = monitor.work_area().size.to_logical::<f64>(scale);
    let work = (work.width, work.height);
    if remembered {
        match window.outer_size() {
            Ok(size) => {
                let size = size.to_logical::<f64>(scale);
                if fits((size.width, size.height), work) {
                    return;
                }
            }
            Err(error) => {
                tracing::warn!(%error, "读不到窗口大小");
                return;
            }
        }
    }
    let (width, height) = first_size(work.0, work.1);
    tracing::info!(
        width,
        height,
        work_width = work.0,
        work_height = work.1,
        remembered,
        "按屏幕设主窗口大小"
    );
    if let Err(error) = window.set_size(LogicalSize::new(width, height)) {
        tracing::warn!(%error, "设置主窗口大小失败");
        return;
    }
    if let Err(error) = window.center() {
        tracing::warn!(%error, "主窗口居中失败");
    }
}

#[cfg(test)]
mod tests {
    use super::{
        DEFAULT, MIN, RULE_FILE, RULE_VERSION, STATE_FILE, first_size, fits, rule_is_current,
        saved_after_rule,
    };

    #[test]
    fn a_roomy_screen_gets_the_default_size() {
        // 1080p、100% 缩放，任务栏 48
        assert_eq!(first_size(1920.0, 1032.0), DEFAULT);
    }

    #[test]
    fn a_short_screen_scales_down_at_three_to_two() {
        // 1080p、125% 缩放的笔记本：可用区域 1536×816 → 1101×734
        assert_eq!(first_size(1536.0, 816.0), (1101.0, 734.0));
        assert_eq!(first_size(1366.0, 720.0), (972.0, 648.0));
    }

    #[test]
    fn a_large_screen_gets_the_large_size() {
        assert_eq!(first_size(2560.0, 1392.0), (1350.0, 900.0));
        // 宽够了、高不够大屏的门槛：还是默认大小
        assert_eq!(first_size(2560.0, 1080.0), DEFAULT);
    }

    #[test]
    fn never_smaller_than_the_minimum() {
        let (width, height) = first_size(1024.0, 600.0);
        assert!(width >= MIN.0 && height >= MIN.1, "{width}×{height}");
    }

    #[test]
    fn a_size_remembered_under_the_old_rule_is_recomputed_once() -> std::io::Result<()> {
        let dir = tempfile::tempdir()?;
        // 3.4 之前没有这个文件：记住的大小不算
        assert!(!rule_is_current(dir.path()));
        std::fs::write(dir.path().join(RULE_FILE), "3.3")?;
        assert!(!rule_is_current(dir.path()));
        std::fs::write(dir.path().join(RULE_FILE), RULE_VERSION)?;
        assert!(rule_is_current(dir.path()));
        Ok(())
    }

    #[test]
    fn the_size_counts_only_once_saved_after_the_rule() -> std::io::Result<()> {
        let dir = tempfile::tempdir()?;
        std::fs::write(dir.path().join(STATE_FILE), "{}")?;
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(dir.path().join(RULE_FILE), RULE_VERSION)?;
        // 记下规则以后窗口没正常关过：旧的大小还不算
        assert!(!saved_after_rule(dir.path()));
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(dir.path().join(STATE_FILE), "{}")?;
        assert!(saved_after_rule(dir.path()));
        Ok(())
    }

    #[test]
    fn a_remembered_size_must_fit_the_work_area() {
        assert!(fits((1200.0, 800.0), (1920.0, 1032.0)));
        assert!(!fits((1350.0, 900.0), (1536.0, 816.0)));
    }
}
