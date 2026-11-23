use tauri::AppHandle;

use crate::domain::error::AppErrorDto;
use crate::domain::space::SpaceInfoDto;
use crate::services::space_service;

/// Controller：列出统一 Space 视图（既有笔记仓库 + Sync Folder Registry）。
#[tauri::command]
pub fn space_list(app: AppHandle) -> Result<Vec<SpaceInfoDto>, AppErrorDto> {
    space_service::list_spaces(&app).map_err(AppErrorDto::from)
}
