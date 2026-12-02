//! 启动器核心库。
//!
//! 分层原则（详见 `ARCHITECTURE.md`）：
//! - 不依赖 Tauri，任何功能都能在单元测试和命令行工具里跑通；
//! - 模块从底到顶：`fs` / `config` ← `net` ← `meta` ← `java` / `auth`
//!   ← `install` / `content` / `modpack` ← `launch`，下层不许引用上层。

pub use lumi_foundation::{config, diagnosis, fs, hex, hydrator, jobs, now_millis, paths, redact};
pub use lumi_net as net;
pub use lumi_platform as platform;
pub use lumi_plugin as plugin;
pub use lumi_saves as saves;
pub use lumi_storage as storage_v2;

pub mod auth;
pub mod capture;
pub mod content;
pub mod deep_link;
pub mod external;
pub mod install;
pub mod instance;
pub mod java;
pub mod launch;
pub mod meta;
pub mod modpack;
mod process;
pub mod shortcut;
pub mod storage;
pub mod sync;
pub mod upgrade;
