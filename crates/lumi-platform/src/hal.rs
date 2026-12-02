//! 跨平台操作系统特性探测与命令行包装原语（Windows × Linux × macOS）。

use std::path::{Path, PathBuf};

/// 当前编译目标操作系统标识。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetOs {
    Windows,
    Linux,
    MacOs,
    Other,
}

pub const fn current_os() -> TargetOs {
    if cfg!(target_os = "windows") {
        TargetOs::Windows
    } else if cfg!(target_os = "linux") {
        TargetOs::Linux
    } else if cfg!(target_os = "macos") {
        TargetOs::MacOs
    } else {
        TargetOs::Other
    }
}

/// macOS 运行 LWJGL / GLFW 游戏窗口必须注入 `-XstartOnFirstThread`。
pub const fn needs_start_on_first_thread() -> bool {
    cfg!(target_os = "macos")
}

/// 检测可执行文件路径是否落入 macOS App Translocation 只读随机沙盒路径。
pub fn is_app_translocated_path(exe_path: &Path) -> bool {
    exe_path.to_string_lossy().contains("/AppTranslocation/")
}

/// 检测 Linux Wayland + NVIDIA 专有驱动环境，用于在 `main()` 极早期规避 WebKitGTK DMABUF 黑屏。
pub fn should_disable_webkit_dmabuf(
    wayland_display: Option<&str>,
    has_nvidia_driver: bool,
) -> bool {
    let is_wayland = wayland_display.is_some_and(|v| !v.trim().is_empty());
    is_wayland && has_nvidia_driver
}

/// 进程 `main()` 单线程极早期调用：在 Linux Wayland + NVIDIA 环境下自动设置
/// `WEBKIT_DISABLE_DMABUF_RENDERER=1`，避免 WebKitGTK 黑屏崩溃。
pub fn apply_early_runtime_workarounds() {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            let wayland = std::env::var("WAYLAND_DISPLAY").ok();
            let has_nvidia = Path::new("/proc/driver/nvidia/version").exists()
                || Path::new("/dev/nvidiactl").exists();
            if should_disable_webkit_dmabuf(wayland.as_deref(), has_nvidia) {
                // SAFETY: 仅在进程 main() 启动首行、尚未创建任何子线程前调用，无并发读环境变量竞争。
                unsafe {
                    std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
                }
            }
        }
    }
}

/// 将可选的 Linux Wrapper（如 `["gamemoderun"]` 或 `["mangohud", "--dlsym"]`）与目标程序和参数
/// 纯数组组合为 `(executable, args)`，100% 杜绝 Shell 字符串拼接注入。
pub fn wrap_command_args(
    wrapper: &[String],
    program: &Path,
    program_args: &[String],
) -> (PathBuf, Vec<String>) {
    let cleaned: Vec<&str> = wrapper
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if let Some((first, rest)) = cleaned.split_first() {
        let mut args = Vec::with_capacity(rest.len() + 1 + program_args.len());
        args.extend(rest.iter().map(|s| (*s).to_owned()));
        args.push(program.to_string_lossy().into_owned());
        args.extend(program_args.iter().cloned());
        (PathBuf::from(first), args)
    } else {
        (program.to_path_buf(), program_args.to_vec())
    }
}

/// 只读探测主显示适配器名称，用于替代前端冷启动创建 WebGL 上下文探测显卡（省 80–130 MB GPU 进程常驻内存）。
/// Windows 直接读取系统注册表显示适配器 `DriverDesc`（零 `unsafe`、零驱动初始化），优先返回独立/集成硬件显卡；
/// 若全部均为软渲染器（如 Microsoft Basic Display/Render）则返回该软渲染器名；未知环境返回 `None`。
pub fn detect_gpu_renderer() -> Option<String> {
    #[cfg(windows)]
    {
        use winreg::RegKey;
        use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};

        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let class_key = hklm
            .open_subkey_with_flags(
                r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}",
                KEY_READ,
            )
            .ok()?;

        let mut fallback: Option<String> = None;
        for name in class_key.enum_keys().flatten() {
            if !name.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let Ok(sub) = class_key.open_subkey_with_flags(&name, KEY_READ) else {
                continue;
            };
            let Ok(desc) = sub.get_value::<String, _>("DriverDesc") else {
                continue;
            };
            let trimmed = desc.trim();
            if trimmed.is_empty() {
                continue;
            }
            let lower = trimmed.to_ascii_lowercase();
            let is_soft = lower.contains("microsoft basic")
                || lower.contains("basic render")
                || lower.contains("swiftshader")
                || lower.contains("llvmpipe")
                || lower.contains("software");
            if !is_soft {
                return Some(trimmed.to_owned());
            }
            if fallback.is_none() {
                fallback = Some(trimmed.to_owned());
            }
        }
        fallback
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_macos_app_translocation() {
        assert!(is_app_translocated_path(Path::new(
            "/private/var/folders/xx/AppTranslocation/ABCD/d/Lumi.app/Contents/MacOS/Lumi"
        )));
        assert!(!is_app_translocated_path(Path::new(
            "/Applications/Lumi.app/Contents/MacOS/Lumi"
        )));
    }

    #[test]
    fn wraps_linux_command_as_pure_arg_array() {
        let (exe, args) = wrap_command_args(
            &["gamemoderun".to_owned(), "mangohud".to_owned()],
            Path::new("/usr/bin/java"),
            &[
                "-Xmx4G".to_owned(),
                "-jar".to_owned(),
                "game.jar".to_owned(),
            ],
        );
        assert_eq!(exe, PathBuf::from("gamemoderun"));
        assert_eq!(
            args,
            vec!["mangohud", "/usr/bin/java", "-Xmx4G", "-jar", "game.jar"]
        );
    }

    #[test]
    fn detects_wayland_nvidia_dmabuf_workaround() {
        assert!(should_disable_webkit_dmabuf(Some("wayland-0"), true));
        assert!(!should_disable_webkit_dmabuf(None, true));
        assert!(!should_disable_webkit_dmabuf(Some("wayland-0"), false));
    }
}
