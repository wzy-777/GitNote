//! 移动端应用内更新：下载 APK（Channel 进度 + 可取消 + 断点续传）、校验后调起系统安装器。

mod state;

pub use state::UpdateDownloadState;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::commands::blocking;
use crate::domain::error::{AppError, AppErrorDto};
use crate::domain::update::{ApkDownloadDto, InstallApkDto, UpdateDownloadProgressDto};
use crate::platform;
use crate::services::update_service;

/// 前端传入的下载请求 ID 上限（仅用于精确取消，不落盘）。
const MAX_REQUEST_ID_LEN: usize = 64;

fn validate_request_id(request_id: Option<String>) -> Result<Option<String>, AppError> {
    if request_id
        .as_deref()
        .is_some_and(|id| id.len() > MAX_REQUEST_ID_LEN)
    {
        return Err(AppError::UpdateDownload("下载请求 ID 非法".into()));
    }
    Ok(request_id)
}

/// Controller：断点续传下载并校验新版本 APK；用户中途取消返回 `None`，不视为错误。
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    url: String,
    sha256_url: String,
    version: String,
    request_id: Option<String>,
    on_event: Channel<UpdateDownloadProgressDto>,
) -> Result<Option<ApkDownloadDto>, AppErrorDto> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| AppError::Io(err.to_string()))?
        .join("updates");

    let request_id = validate_request_id(request_id).map_err(AppErrorDto::from)?;
    let (cancel, io_lock) = {
        let state = app.state::<UpdateDownloadState>();
        let cancel = state.acquire(request_id).map_err(AppErrorDto::from)?;
        (cancel, state.io_lock())
    };
    let slot = cancel.clone();

    let result = blocking::run(move || {
        update_service::download_apk(
            &url,
            &sha256_url,
            &version,
            &dir,
            &cancel,
            &io_lock,
            |progress| {
                let _ = on_event.send(progress);
            },
        )
    })
    .await
    .map_err(AppErrorDto::from);

    app.state::<UpdateDownloadState>().release(&slot);
    result.map(|done| {
        done.map(|path| ApkDownloadDto {
            path: path.to_string_lossy().into_owned(),
        })
    })
}

/// Controller：请求取消进行中的下载；带 `request_id` 时只取消对应任务，无任务时静默成功。
#[tauri::command]
pub fn cancel_update_download(
    app: AppHandle,
    request_id: Option<String>,
) -> Result<(), AppErrorDto> {
    let request_id = validate_request_id(request_id).map_err(AppErrorDto::from)?;
    app.state::<UpdateDownloadState>()
        .cancel(request_id.as_deref())
        .map_err(AppErrorDto::from)
}

/// Controller：调起系统安装器；无安装权限时先打开授权设置页并返回 `needs_permission: true`。
#[tauri::command]
pub fn install_update(app: AppHandle, path: String) -> Result<InstallApkDto, AppErrorDto> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| AppError::Io(err.to_string()))?
        .join("updates");
    if !update_service::install_path_allowed(&dir, std::path::Path::new(&path)) {
        return Err(AppError::UpdateInstall("安装路径不合法".into()).into());
    }
    if platform::can_request_installs().map_err(AppErrorDto::from)? {
        platform::install_apk(&path).map_err(AppErrorDto::from)?;
        Ok(InstallApkDto {
            needs_permission: false,
        })
    } else {
        platform::open_install_settings().map_err(AppErrorDto::from)?;
        Ok(InstallApkDto {
            needs_permission: true,
        })
    }
}
