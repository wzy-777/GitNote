use tauri::AppHandle;

use crate::domain::error::AppErrorDto;
use crate::repositories::space_files::SpaceEntryDto;
use crate::services::space_router_service;

/// Controller：列出 Sync Folder 内的目录项（只读，跳过 `.git` 与 `.gitignore` 命中项）。
#[tauri::command]
pub fn space_list_entries(
    app: AppHandle,
    space_id: String,
    path: String,
) -> Result<Vec<SpaceEntryDto>, AppErrorDto> {
    space_router_service::list_entries(&app, &space_id, &path).map_err(AppErrorDto::from)
}

/// Controller：读取 Sync Folder 内文本文件用于只读预览（限 2 MiB）。
#[tauri::command]
pub fn space_read_file(
    app: AppHandle,
    space_id: String,
    path: String,
) -> Result<String, AppErrorDto> {
    space_router_service::read_text(&app, &space_id, &path).map_err(AppErrorDto::from)
}
