use tauri::AppHandle;

use crate::commands::blocking;
use crate::config;
use crate::domain::dto::RepoSizeDto;
use crate::domain::error::AppErrorDto;
use crate::repositories::git2_backend::Git2Backend;
use crate::services::repo_service;

/// Controller：统计指定绑定仓库（缺省为当前活动仓库）的本地磁盘占用。
#[tauri::command]
pub async fn get_repo_size(app: AppHandle, repo_id: Option<String>) -> Result<RepoSizeDto, AppErrorDto> {
    let root = config::repos::resolve_repo(&app, repo_id.as_deref())
        .map_err(AppErrorDto::from)?
        .path;
    let backend = Git2Backend;
    let bytes = blocking::run(move || repo_service::repo_size(&backend, &root))
        .await
        .map_err(AppErrorDto::from)?;
    Ok(RepoSizeDto { bytes })
}
