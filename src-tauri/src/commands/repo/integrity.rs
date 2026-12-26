use std::path::PathBuf;

use tauri::AppHandle;

use crate::commands::blocking;
use crate::config;
use crate::domain::error::AppErrorDto;
use crate::domain::maintenance::IntegrityReport;
use crate::repositories::git2_maintenance::Git2Maintenance;
use crate::services::maintenance_service;

/// Controller：对指定绑定仓库（缺省为当前活动仓库）做只读完整性检查。
#[tauri::command]
pub async fn check_repo_integrity(
    app: AppHandle,
    repo_id: Option<String>,
) -> Result<IntegrityReport, AppErrorDto> {
    let root = PathBuf::from(
        config::repos::resolve_repo(&app, repo_id.as_deref())
            .map_err(AppErrorDto::from)?
            .path,
    );
    blocking::run(move || maintenance_service::check(&Git2Maintenance, &root))
        .await
        .map_err(AppErrorDto::from)
}
