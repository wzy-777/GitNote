use serde::Deserialize;
use tauri::AppHandle;

use crate::commands::blocking;
use crate::config;
use crate::domain::error::AppErrorDto;
use crate::services::{note_batch_service, repo_lock::RepoWriteGuard};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteUpdateInput {
    path: String,
    content: String,
}

/// Controller：批量更新多篇笔记（标签治理等）；单次写入，失败时尽力回滚。
#[tauri::command]
pub async fn batch_update_notes(
    app: AppHandle,
    updates: Vec<NoteUpdateInput>,
) -> Result<(), AppErrorDto> {
    let root = config::require_repo_path(&app)?;
    let _guard = RepoWriteGuard::acquire(&app, root.to_string_lossy().into_owned())
        .map_err(AppErrorDto::from)?;
    let updates: Vec<(String, String)> = updates
        .into_iter()
        .map(|item| (item.path, item.content))
        .collect();
    blocking::run(move || note_batch_service::batch_update(&root, &updates))
        .await
        .map_err(AppErrorDto::from)
}
