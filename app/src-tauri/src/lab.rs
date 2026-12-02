//! 实验室（Beta）命令入口：
//!
//! 全部仅接收不透明 `instance_id` / `world_folder` / `preset_id`，不在前后端之间暴露本机绝对路径；
//! 涉及写回 `options.txt` 或改名 `mods/*.jar` 的操作均先获取 `InstanceTurns` 写锁。

use std::path::PathBuf;

use launcher_core::content::diff::{self, ModDiffReport, ModPreset, PresetApplyReport};
use launcher_core::content::keybinds::{self, KeybindReport};
use launcher_core::content::pack_audit::{self, PackAuditReport};
use launcher_core::launch::bisect::{self, BisectOutcome, BisectSessionView};
use launcher_core::saves::atlas::{
    self, SlimeGridResult, StrongholdRay, StrongholdResult, WorldAtlasInfo,
};
use tauri::State;

use crate::error::AppError;
use crate::state::AppState;
use crate::turns::busy_error;

fn resolve_instance(state: &AppState, instance_id: &str) -> Result<(PathBuf, String), AppError> {
    let game = state.game();
    let instance = launcher_core::instance::load(&game, instance_id)?
        .ok_or_else(|| AppError::new("instance.not_found", "找不到这个实例，可能已经被删除"))?;
    let dir = instance.game_dir(&game)?;
    Ok((dir, instance.config.game_version))
}

/// 读取指定单人存档的 `level.dat` 种子、出生点与玩家当前坐标。
#[tauri::command]
#[specta::specta]
pub async fn lab_atlas_inspect(
    state: State<'_, AppState>,
    instance_id: String,
    world_folder: String,
) -> Result<WorldAtlasInfo, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    tauri::async_runtime::spawn_blocking(move || atlas::inspect_world_atlas(&dir, &world_folder))
        .await
        .map_err(|e| AppError::new("lab.atlas.failed", "读取世界图谱失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.atlas.failed", "无法解析该存档的 level.dat").with_detail(e))
}

/// 计算指定种子与中心区块周边的史莱姆区块网格（纯内存计算，无磁盘写入）。
#[tauri::command]
#[specta::specta]
pub fn lab_atlas_slime_grid(
    seed_input: String,
    center_chunk_x: i32,
    center_chunk_z: i32,
    radius: u32,
) -> Result<SlimeGridResult, AppError> {
    atlas::compute_slime_grid(&seed_input, center_chunk_x, center_chunk_z, radius)
        .map_err(|msg| AppError::new("lab.atlas.invalid_seed", msg))
}

/// 通过两次末影之眼观测点 `(x, z, yaw°)` 交叉解算要塞主世界与下界坐标。
#[tauri::command]
#[specta::specta]
pub fn lab_atlas_triangulate(
    a: StrongholdRay,
    b: StrongholdRay,
) -> Result<StrongholdResult, AppError> {
    atlas::triangulate_stronghold(a, b).map_err(|msg| AppError::new("lab.atlas.triangulate", msg))
}

/// 离线扫描实例 `options.txt` 与模组语言文件，输出键位热图与冲突簇。
#[tauri::command]
#[specta::specta]
pub async fn lab_keybinds_scan(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<KeybindReport, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    tauri::async_runtime::spawn_blocking(move || keybinds::scan_keybinds(&dir))
        .await
        .map_err(|e| AppError::new("lab.keybinds.failed", "扫描键位失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.keybinds.failed", "读取键位配置失败").with_detail(e))
}

/// 原子改写实例 `options.txt` 中的指定键位绑定并返回刷新后的冲突报告。
#[tauri::command]
#[specta::specta]
pub async fn lab_keybinds_set(
    state: State<'_, AppState>,
    instance_id: String,
    option_key: String,
    new_raw_code: String,
) -> Result<KeybindReport, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || {
        keybinds::set_keybind(&dir, &option_key, &new_raw_code)
    })
    .await
    .map_err(|e| AppError::new("lab.keybinds.save", "保存键位失败").with_detail(e))?
    .map_err(|e| AppError::new("lab.keybinds.save", "写入 options.txt 失败").with_detail(e))
}

/// 离线透视实例的资源包版本匹配度、纹理覆盖冲突与光影渲染前置链。
#[tauri::command]
#[specta::specta]
pub async fn lab_packs_audit(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<PackAuditReport, AppError> {
    let (dir, version) = resolve_instance(&state, &instance_id)?;
    tauri::async_runtime::spawn_blocking(move || pack_audit::audit_packs(&dir, Some(&version)))
        .await
        .map_err(|e| AppError::new("lab.packs.failed", "扫描资源包与光影失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.packs.failed", "分析资源包或光影失败").with_detail(e))
}

/// 比对两个实例的 `mods/` 差异，定位缺失、多出与版本不一致的模组。
#[tauri::command]
#[specta::specta]
pub async fn lab_mod_diff(
    state: State<'_, AppState>,
    left_instance_id: String,
    right_instance_id: String,
) -> Result<ModDiffReport, AppError> {
    let (left_dir, _) = resolve_instance(&state, &left_instance_id)?;
    let (right_dir, _) = resolve_instance(&state, &right_instance_id)?;
    tauri::async_runtime::spawn_blocking(move || diff::compare_instance_mods(&left_dir, &right_dir))
        .await
        .map_err(|e| AppError::new("lab.diff.failed", "比对模组清单失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.diff.failed", "读取模组目录失败").with_detail(e))
}

/// 列出实例保存的全部「场景模组预设」。
#[tauri::command]
#[specta::specta]
pub async fn lab_presets_list(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<Vec<ModPreset>, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    tauri::async_runtime::spawn_blocking(move || diff::list_presets(&dir))
        .await
        .map_err(|e| AppError::new("lab.presets.list", "读取场景预设失败").with_detail(e))
}

/// 将当前已启用的模组快照保存为一个命名场景预设。
#[tauri::command]
#[specta::specta]
pub async fn lab_presets_save(
    state: State<'_, AppState>,
    instance_id: String,
    name: String,
    description: String,
) -> Result<ModPreset, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || diff::save_preset(&dir, &name, &description))
        .await
        .map_err(|e| AppError::new("lab.presets.save", "保存场景预设失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.presets.save", e.to_string()))
}

/// 一键应用指定场景预设（自动启用/停用对应模组）。
#[tauri::command]
#[specta::specta]
pub async fn lab_presets_apply(
    state: State<'_, AppState>,
    instance_id: String,
    preset_id: String,
) -> Result<PresetApplyReport, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || diff::apply_preset(&dir, &preset_id))
        .await
        .map_err(|e| AppError::new("lab.presets.apply", "切换场景预设失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.presets.apply", e.to_string()))
}

/// 删除指定场景预设。
#[tauri::command]
#[specta::specta]
pub async fn lab_presets_delete(
    state: State<'_, AppState>,
    instance_id: String,
    preset_id: String,
) -> Result<bool, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || diff::delete_preset(&dir, &preset_id))
        .await
        .map_err(|e| AppError::new("lab.presets.delete", "删除场景预设失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.presets.delete", e.to_string()))
}

/// 查询实例当前是否存在进行中的「冲突外科」二分排错会话。
#[tauri::command]
#[specta::specta]
pub async fn lab_bisect_get(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<Option<BisectSessionView>, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    tauri::async_runtime::spawn_blocking(move || bisect::get_session(&dir))
        .await
        .map_err(|e| AppError::new("lab.bisect.get", "读取二分排错会话失败").with_detail(e))
}

/// 启动一轮依赖感知自动二分排错，并应用第 1 轮半数测试配置。
#[tauri::command]
#[specta::specta]
pub async fn lab_bisect_start(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<BisectSessionView, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || bisect::start_session(&dir))
        .await
        .map_err(|e| AppError::new("lab.bisect.start", "启动二分排错失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.bisect.start", e.to_string()))
}

/// 提交本轮测试反馈（崩溃 / 正常 / 跳过），自动折半缩小嫌疑池并切换下一轮。
#[tauri::command]
#[specta::specta]
pub async fn lab_bisect_step(
    state: State<'_, AppState>,
    instance_id: String,
    outcome: BisectOutcome,
) -> Result<BisectSessionView, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || bisect::step_session(&dir, outcome))
        .await
        .map_err(|e| AppError::new("lab.bisect.step", "推进二分排错失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.bisect.step", e.to_string()))
}

/// 中止二分排错并 100% 还原所有模组到开始前的原始启停状态。
#[tauri::command]
#[specta::specta]
pub async fn lab_bisect_abort(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<(), AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || bisect::abort_session(&dir))
        .await
        .map_err(|e| AppError::new("lab.bisect.abort", "中止二分排错失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.bisect.abort", e.to_string()))
}

/// 锁定元凶后一键收尾：恢复其余模组、仅停用元凶模组并关闭会话。
#[tauri::command]
#[specta::specta]
pub async fn lab_bisect_disable_culprit(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<Vec<String>, AppError> {
    let (dir, _) = resolve_instance(&state, &instance_id)?;
    let _turn = state.turns.try_take(&dir).ok_or_else(busy_error)?;
    tauri::async_runtime::spawn_blocking(move || bisect::finish_disable_culprit(&dir))
        .await
        .map_err(|e| AppError::new("lab.bisect.finish", "禁用元凶模组失败").with_detail(e))?
        .map_err(|e| AppError::new("lab.bisect.finish", e.to_string()))
}
