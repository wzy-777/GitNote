use tauri::AppHandle;

use crate::domain::error::AppErrorDto;
use crate::domain::space::ResolvedSpaceResourceDto;
use crate::services::space_router_service;

/// Controller：把 `gitnote://space/...` 解析为逻辑资源（不回传本机绝对路径）。
#[tauri::command]
pub fn space_resolve_uri(
    app: AppHandle,
    uri: String,
) -> Result<ResolvedSpaceResourceDto, AppErrorDto> {
    space_router_service::resolve_uri(&app, &uri).map_err(AppErrorDto::from)
}
