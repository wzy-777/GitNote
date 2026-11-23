use tauri::AppHandle;

use crate::commands::blocking;
use crate::domain::error::AppErrorDto;
use crate::domain::space::RegisterSpaceDto;
use crate::repositories::git2_backend::Git2Backend;
use crate::services::space_service;

/// Controller：登记一个普通 Git 文件夹为 Sync Folder Space。
///
/// `confirm_assign=false` 时只返回 `assign` 决策，绝不写身份文件；用户确认后再次调用
/// 并传 `confirm_assign=true`，才会生成 Space ID、原子写入 `.gitnote/space.json` 并做
/// 本地提交（不自动推送）。
#[tauri::command]
pub async fn space_register_sync_folder(
    app: AppHandle,
    path: String,
    name: Option<String>,
    confirm_assign: Option<bool>,
) -> Result<RegisterSpaceDto, AppErrorDto> {
    let backend = Git2Backend;
    let name = name.unwrap_or_default();
    let confirm = confirm_assign.unwrap_or(false);
    blocking::run(move || {
        space_service::register_sync_folder(&app, &backend, &path, &name, confirm)
    })
    .await
    .map_err(AppErrorDto::from)
}
