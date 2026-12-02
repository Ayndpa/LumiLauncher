//! Windows 窗口平滑过渡（仅在 `crates/lumi-platform::winmem` 使用 `unsafe`，每个 `unsafe` 块严格单调用并附带安全证明）：
//! - 关闭 Windows DWM 默认最小化/还原缩放动画（`DWMWA_TRANSITIONS_FORCEDISABLED`）；
//! - 挂载 `SetWindowSubclass` 拦截系统菜单/快捷键触发的 `SC_MINIMIZE`，交由前端播完纯渐隐淡出后再静默入栏；
//! - 监听 `WM_SIZE` 进入 `SIZE_MINIMIZED`（如 Win11 任务栏左键直接最小化）与脱离 `SIZE_MINIMIZED`，
//!   同步前端预置透明态并驱动零闪屏纯渐入。

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::{DWMWA_TRANSITIONS_FORCEDISABLED, DwmSetWindowAttribute};
use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    IsIconic, SC_MINIMIZE, SIZE_MINIMIZED, SW_MINIMIZE, ShowWindow, WM_NCDESTROY, WM_SIZE,
    WM_SYSCOMMAND,
};

const SUBCLASS_ID: usize = 0x4C55_4D49;

struct SubclassState {
    on_minimize_request: Arc<dyn Fn() + Send + Sync>,
    on_minimized: Arc<dyn Fn() + Send + Sync>,
    on_restore: Arc<dyn Fn() + Send + Sync>,
    was_minimized: AtomicBool,
}

unsafe extern "system" fn window_fx_proc(
    hwnd: HWND,
    umsg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _uid_subclass: usize,
    dw_ref_data: usize,
) -> LRESULT {
    if umsg == WM_NCDESTROY {
        // SAFETY: hwnd 与 window_fx_proc / SUBCLASS_ID 由下方 install_smooth_window_transitions 成对注册；
        // 在 WM_NCDESTROY 时移除子类化以防窗口销毁后继续回调。
        unsafe { RemoveWindowSubclass(hwnd, Some(window_fx_proc), SUBCLASS_ID) };
        if dw_ref_data != 0 {
            // SAFETY: dw_ref_data 来自下方 Box::into_raw 分配的 SubclassState，且 WM_NCDESTROY 只触发一次，
            // 移除子类化后再回收所有权确保无双释放或悬垂读取。
            let boxed = unsafe { Box::from_raw(dw_ref_data as *mut SubclassState) };
            drop(boxed);
        }
        // SAFETY: 交还默认子类化分发链完成销毁流程。
        return unsafe { DefSubclassProc(hwnd, umsg, wparam, lparam) };
    }

    if umsg == WM_SYSCOMMAND && (wparam & 0xFFF0) == (SC_MINIMIZE as usize) && dw_ref_data != 0 {
        // SAFETY: hwnd 是系统传入当前窗口句柄，IsIconic 只读取其最小化状态位。
        let already_iconic = unsafe { IsIconic(hwnd) } != 0;
        if !already_iconic {
            let callback = {
                // SAFETY: dw_ref_data 指向活的 SubclassState，且仅在上方 WM_NCDESTROY 才被释放；
                // 此处仅短暂借用不可变引用并克隆 Arc。
                let state = unsafe { &*(dw_ref_data as *const SubclassState) };
                Arc::clone(&state.on_minimize_request)
            };
            callback();
            return 0;
        }
    }

    if umsg == WM_SIZE && dw_ref_data != 0 {
        let size_cb = {
            // SAFETY: dw_ref_data 指向活的 SubclassState，在 WM_NCDESTROY 之前持续有效；
            // 此处仅使用原子状态并返回可选 Arc 克隆。
            let state = unsafe { &*(dw_ref_data as *const SubclassState) };
            if wparam == (SIZE_MINIMIZED as usize) {
                if !state.was_minimized.swap(true, Ordering::SeqCst) {
                    Some(Arc::clone(&state.on_minimized))
                } else {
                    None
                }
            } else if state.was_minimized.swap(false, Ordering::SeqCst) {
                Some(Arc::clone(&state.on_restore))
            } else {
                None
            }
        };
        if let Some(callback) = size_cb {
            callback();
        }
    }

    // SAFETY: 所有参数均由 Win32 窗口消息循环原始传入，转交下游子类过程处理。
    unsafe { DefSubclassProc(hwnd, umsg, wparam, lparam) }
}

/// 强制禁用指定顶层窗口的 DWM 默认缩放/飞入过渡动画（返回 `HRESULT >= 0` 是否成功）。
pub fn ensure_dwm_transitions_disabled(hwnd: isize) -> bool {
    if hwnd == 0 {
        return false;
    }
    let raw_hwnd = hwnd as HWND;
    let flag: i32 = 1;
    let attr = DWMWA_TRANSITIONS_FORCEDISABLED as u32;
    let size = u32::try_from(size_of::<i32>()).unwrap_or(4);
    // SAFETY: raw_hwnd 为有效顶层窗口句柄，flag 为栈上有效的 i32，size 精确匹配其字节数。
    let hr = unsafe { DwmSetWindowAttribute(raw_hwnd, attr, (&raw const flag).cast(), size) };
    hr >= 0
}

/// 关闭窗口默认 DWM 缩放/飞入动画（保持纯粹渐隐渐入），并挂载最小化拦截、静默入栏与恢复监听。
pub fn install_smooth_window_transitions(
    hwnd: isize,
    on_minimize_request: Arc<dyn Fn() + Send + Sync>,
    on_minimized: Arc<dyn Fn() + Send + Sync>,
    on_restore: Arc<dyn Fn() + Send + Sync>,
) -> bool {
    if hwnd == 0 {
        return false;
    }
    let _ = ensure_dwm_transitions_disabled(hwnd);

    let raw_hwnd = hwnd as HWND;
    let state = Box::new(SubclassState {
        on_minimize_request,
        on_minimized,
        on_restore,
        was_minimized: AtomicBool::new(false),
    });
    let ptr = Box::into_raw(state);
    // SAFETY: raw_hwnd 为有效窗口句柄，window_fx_proc 为系统调用约定回调，ptr 在 SetWindowSubclass
    // 返回非零后由 WM_NCDESTROY 唯一释放；若失败则立即回收 ptr。
    let ok =
        unsafe { SetWindowSubclass(raw_hwnd, Some(window_fx_proc), SUBCLASS_ID, ptr as usize) };
    if ok == 0 {
        // SAFETY: SetWindowSubclass 安装失败，ptr 尚未移交窗口过程，此处立即唯一回收内存。
        let boxed = unsafe { Box::from_raw(ptr) };
        drop(boxed);
        return false;
    }
    true
}

/// 前端播完纯渐隐淡出后，先确认 DWM 默认动画已禁用，再执行 `ShowWindow(SW_MINIMIZE)` 静默入栏。
pub fn minimize_window_immediate(hwnd: isize) -> bool {
    if hwnd == 0 {
        return false;
    }
    let _ = ensure_dwm_transitions_disabled(hwnd);
    let raw_hwnd = hwnd as HWND;
    // SAFETY: raw_hwnd 非零且为上层传入的顶层窗口句柄，SW_MINIMIZE 仅变更窗口最小化状态。
    let _ = unsafe { ShowWindow(raw_hwnd, SW_MINIMIZE) };
    true
}

/// 查询窗口当前是否处于最小化状态（供 Rust 兜底任务检测）。
pub fn is_window_minimized(hwnd: isize) -> bool {
    if hwnd == 0 {
        return false;
    }
    // SAFETY: hwnd 非零且为上层传入的窗口句柄，IsIconic 为只读状态查询。
    unsafe { IsIconic(hwnd as HWND) != 0 }
}
