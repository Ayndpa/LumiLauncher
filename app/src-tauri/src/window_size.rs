//! 主窗口初始尺寸计算：根据当前显示器的可用工作区（不含任务栏）确定默认尺寸。
//! 空间充足时使用默认 `1200×800`（3:2）；空间不足时按 3:2 等比缩至工作区 90% 以内；
//! 大屏自动放大至 `1350×900`；所有情况均不低于最小尺寸 `940×600`。
//! 窗口正常关闭后由 `window-state` 插件记忆尺寸；升级默认尺寸规则或跨屏放不下时重新计算。

use std::path::Path;

use tauri::{AppHandle, LogicalSize, Manager, WebviewWindow};

/// 默认窗口尺寸（逻辑像素），与 `tauri.conf.json` 主窗口 `width` / `height` 保持一致。
pub const DEFAULT: (f64, f64) = (1200.0, 800.0);
/// 大屏（工作区逻辑尺寸 ≥ 2048×1200）默认窗口尺寸。
const LARGE: (f64, f64) = (1350.0, 900.0);
const LARGE_SCREEN: (f64, f64) = (2048.0, 1200.0);
/// 最小窗口尺寸，与 `tauri.conf.json` 主窗口 `minWidth` / `minHeight` 保持一致。
pub const MIN: (f64, f64) = (940.0, 600.0);
/// 首次打开时占工作区的最大比例。
const FIT: f64 = 0.9;
/// `window-state` 插件在配置目录中保存的状态文件名。
const STATE_FILE: &str = ".window-state.json";
/// 默认尺寸规则版本；调整默认尺寸后递增此值，使升级后的首次启动按新规则重算一次。
const RULE_VERSION: &str = "0.8.1";
/// 记录已应用规则版本的文件名。
const RULE_FILE: &str = ".window-size-rule";

/// 计算首次打开时的窗口尺寸（逻辑像素）。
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

/// 判断给定尺寸是否能完整放入当前屏幕工作区。
pub fn fits(size: (f64, f64), work: (f64, f64)) -> bool {
    size.0 <= work.0 && size.1 <= work.1
}

/// 检查 `window-state` 插件是否已按当前规则版本保存过有效窗口尺寸。
pub fn remembered(handle: &AppHandle, label: &str) -> bool {
    let Ok(dir) = handle.path().app_config_dir() else {
        return false;
    };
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

/// 判断已写入的规则版本标记是否与当前版本一致。
fn rule_is_current(dir: &Path) -> bool {
    std::fs::read_to_string(dir.join(RULE_FILE)).is_ok_and(|text| text.trim() == RULE_VERSION)
}

/// 判断窗口状态文件是否在规则版本标记写入之后更新过。
fn saved_after_rule(dir: &Path) -> bool {
    let modified = |name: &str| std::fs::metadata(dir.join(name)).and_then(|meta| meta.modified());
    matches!((modified(STATE_FILE), modified(RULE_FILE)), (Ok(state), Ok(rule)) if state >= rule)
}

/// 写入当前规则版本标记，避免后续启动覆盖手动调整后的窗口尺寸。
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
        tracing::warn!(%error, "写入窗口尺寸规则版本标记失败");
    }
}

/// 首次启动或已保存尺寸超出当前屏幕工作区时，按屏幕重新计算尺寸并居中；最大化状态不调整。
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
        assert!(!rule_is_current(dir.path()));
        std::fs::write(dir.path().join(RULE_FILE), "0.7.0")?;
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
