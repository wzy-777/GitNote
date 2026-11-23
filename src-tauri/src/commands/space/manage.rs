use tauri::AppHandle;

use crate::domain::error::AppErrorDto;
use crate::services::space_service;

/// Controller：移除 Space 登记（Notebook 必须走仓库管理）。
#[tauri::command]
pub fn space_remove(app: AppHandle, id: String) -> Result<(), AppErrorDto> {
    space_service::remove_space(&app, &id).map_err(AppErrorDto::from)
}

/// Controller：重命名 Space（Notebook 委托给仓库重命名）。
#[tauri::command]
pub fn space_rename(app: AppHandle, id: String, name: String) -> Result<(), AppErrorDto> {
    space_service::rename_space(&app, &id, &name).map_err(AppErrorDto::from)
}

/// Controller：切换活动 Space（Notebook 返回新仓库路径，Sync Folder 返回 null）。
#[tauri::command]
pub fn space_switch(app: AppHandle, id: String) -> Result<Option<String>, AppErrorDto> {
    space_service::switch_space(&app, &id).map_err(AppErrorDto::from)
}
