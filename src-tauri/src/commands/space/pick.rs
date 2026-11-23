use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

use crate::commands::blocking;
use crate::domain::error::{AppError, AppErrorDto};

/// Controller：选择本机目录（用于登记 Sync Folder）。用户取消时返回 null。
#[tauri::command]
pub async fn space_pick_directory(app: AppHandle) -> Result<Option<String>, AppErrorDto> {
    blocking::run(move || {
        app.dialog()
            .file()
            .blocking_pick_folder()
            .map(|folder| folder.into_path())
            .transpose()
            .map_err(|err| AppError::Io(err.to_string()))
            .map(|path| path.map(|path| path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(AppErrorDto::from)
}
