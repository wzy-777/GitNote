use tauri::AppHandle;

use crate::domain::error::AppErrorDto;
#[cfg(desktop)]
use crate::domain::error::AppError;

/// Controller：选择本机目录（用于登记 Sync Folder）。用户取消时返回 null。
///
/// 目录选择是桌面端能力：移动端仓库位于应用沙盒，不支持绑定任意本机文件夹，
/// 因此移动端返回可读错误，前端同时隐藏添加入口。
#[tauri::command]
pub async fn space_pick_directory(app: AppHandle) -> Result<Option<String>, AppErrorDto> {
    #[cfg(desktop)]
    {
        use crate::commands::blocking;
        use tauri_plugin_dialog::DialogExt;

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
    #[cfg(mobile)]
    {
        let _ = app;
        Err(AppErrorDto::from(AppError::Space(
            "移动端不支持选择本机文件夹".into(),
        )))
    }
}
