use tauri::AppHandle;

use crate::commands::blocking;
use crate::config;
use crate::domain::error::AppErrorDto;
use crate::services::repo_lock::RepoWriteGuard;
use crate::services::wiki_refactor_service;

/// Controller：笔记改名/移动后重写全库双链引用，返回更新处数。
#[tauri::command]
pub async fn wiki_rewrite_references(
    app: AppHandle,
    old_names: Vec<String>,
    new_name: String,
) -> Result<usize, AppErrorDto> {
    let root = config::require_repo_path(&app)?;
    let _guard = RepoWriteGuard::acquire(&app, root.to_string_lossy().into_owned())
        .map_err(AppErrorDto::from)?;
    blocking::run(move || wiki_refactor_service::rewrite_references(&root, &old_names, &new_name))
        .await
        .map_err(AppErrorDto::from)
}
