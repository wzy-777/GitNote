//! 桌面端应用内更新：断点续传下载（Channel 进度）→ minisign 验签 → 调起安装器 / 替换应用。
//! 替代 updater 插件「整包读入内存再下载」的默认路径，让弱网下的下载失败可以续传；
//! 签名校验与安装动作仍完全复用插件的 `Update::verify` / `Update::install`。

#[cfg(desktop)]
mod flow;

use tauri::ipc::Channel;
use tauri::{AppHandle, Webview};

#[cfg(not(desktop))]
use crate::domain::error::AppError;
use crate::domain::error::AppErrorDto;
use crate::domain::update::UpdateDownloadProgressDto;

/// Controller：下载、验签并安装 `check_desktop_update` 返回的 Update 资源。
#[tauri::command]
pub async fn install_desktop_update(
    webview: Webview,
    app: AppHandle,
    rid: tauri::ResourceId,
    on_event: Channel<UpdateDownloadProgressDto>,
) -> Result<(), AppErrorDto> {
    #[cfg(desktop)]
    {
        flow::install(webview, app, rid, on_event)
            .await
            .map_err(AppErrorDto::from)
    }
    #[cfg(not(desktop))]
    {
        let _ = (&webview, &app, rid, &on_event);
        Err(AppErrorDto::from(AppError::UpdateInstall(
            "桌面端更新仅在桌面平台可用".into(),
        )))
    }
}
