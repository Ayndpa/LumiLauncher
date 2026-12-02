//! 子进程公共创建原语：100% 数组传参，Windows 静默隐藏黑色控制台窗口。

use std::path::Path;

use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 创建一个不弹控制台窗口的异步子进程命令。参数一律使用 `.arg()` / `.args()` 数组传递。
pub fn hidden_command(program: &Path) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new(program);
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

/// 创建一个不弹控制台窗口的同步子进程命令。
pub fn hidden_std_command(program: &Path) -> std::process::Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}
