//! Windows WebView2 原生内存目标级别与挂起/唤醒 COM 封装。
//!
//! 本模块位于全仓唯一允许 `unsafe` 的 `crates/lumi-platform` 内，
//! 每个 `unsafe` 块严格仅包含单个 COM 调用并附 `// SAFETY:` 证明。

use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    ICoreWebView2, ICoreWebView2_3, ICoreWebView2_19, ICoreWebView2Controller,
};
use webview2_com::TrySuspendCompletedHandler;
use windows_core::Interface;

fn core_webview2(controller: &ICoreWebView2Controller) -> Option<ICoreWebView2> {
    // SAFETY: `controller` 是 Tauri 提供的有效 `ICoreWebView2Controller` COM 接口引用，
    // 必须在 UI 线程（`with_webview` 回调）内调用；`CoreWebView2()` 返回带引用计数的包装对象。
    unsafe { controller.CoreWebView2() }.ok()
}

/// 切换 WebView2 内存使用目标级别（`low = true` 启用 `LOW`，否则恢复 `NORMAL`）。
/// 旧版 WebView2 运行时不支持 `ICoreWebView2_19` 时静默返回 `false`。
pub fn webview_set_low_memory(controller: &ICoreWebView2Controller, low: bool) -> bool {
    let Some(webview) = core_webview2(controller) else {
        return false;
    };
    let Ok(webview19) = webview.cast::<ICoreWebView2_19>() else {
        return false;
    };
    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    // SAFETY: `webview19` 已通过 `QueryInterface` 校验为有效的 `ICoreWebView2_19` 接口，
    // `level` 为 WebView2 SDK 定义的合法枚举常量。
    unsafe { webview19.SetMemoryUsageTargetLevel(level) }.is_ok()
}

/// 挂起或恢复 WebView2 渲染进程（仅应在窗口已隐藏或最小化时挂起，显示前务必恢复）。
pub fn webview_set_suspended(controller: &ICoreWebView2Controller, suspended: bool) -> bool {
    let Some(webview) = core_webview2(controller) else {
        return false;
    };
    let Ok(webview3) = webview.cast::<ICoreWebView2_3>() else {
        return false;
    };
    if suspended {
        let handler = TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(())));
        // SAFETY: `webview3` 已通过 `QueryInterface` 校验，`handler` 是符合 COM 引用计数契约的回调实例。
        unsafe { webview3.TrySuspend(&handler) }.is_ok()
    } else {
        // SAFETY: `webview3` 已通过 `QueryInterface` 校验，在 UI 线程调用 `Resume` 幂等且安全。
        unsafe { webview3.Resume() }.is_ok()
    }
}
