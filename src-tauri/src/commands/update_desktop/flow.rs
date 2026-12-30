//! 桌面端更新安装编排：取 Update 资源 → 断点续传下载 → minisign 验签 → 安装。
//! 与 Command 入口分离，保持 `commands/update_desktop.rs` 只做参数转发与平台门禁。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Webview};

use crate::commands::blocking;
use crate::commands::update::UpdateDownloadState;
use crate::domain::error::AppError;
use crate::domain::update::UpdateDownloadProgressDto;
use crate::services::update_part::{partial_len, PartWriter};
use crate::services::update_desktop::{clear_stale_parts, desktop_part_file_name, download_to_part};

pub(super) async fn install(
    webview: Webview,
    app: AppHandle,
    rid: tauri::ResourceId,
    on_event: Channel<UpdateDownloadProgressDto>,
) -> Result<(), AppError> {
    use tauri_plugin_updater::Update;

    let update = {
        let table = webview.resources_table();
        let resource = table
            .get::<Update>(rid)
            .map_err(|err| AppError::UpdateDownload(format!("更新任务已失效: {err}")))?;
        (*resource).clone()
    };
    if update.download_url.scheme() != "https" {
        return Err(AppError::UpdateDownload("更新包地址不在允许范围".into()));
    }
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|err| AppError::Io(err.to_string()))?
        .join("updates");
    std::fs::create_dir_all(&dir)
        .map_err(|err| AppError::io_context("创建更新目录失败", &dir, err))?;
    let part_name = desktop_part_file_name(&update.version)?;
    // 先抢占下载槽位再做缓存清理：并发重入被拒时不得删掉正在下载任务的分片。
    let (cancel, io_lock) = {
        let state = app.state::<UpdateDownloadState>();
        (state.acquire_slot()?, state.io_lock())
    };
    clear_stale_parts(&dir, &part_name);
    let part_path = dir.join(part_name);

    let slot = cancel.clone();
    let headers = collect_headers(&update);
    let url = update.download_url.to_string();
    let result =
        download_verify_install(&update, &url, &part_path, &cancel, &io_lock, &headers, &on_event)
            .await;
    app.state::<UpdateDownloadState>().release_slot(&slot);
    result
}

/// 复制 updater 自带请求头（与插件默认下载行为保持一致）。
fn collect_headers(update: &tauri_plugin_updater::Update) -> Vec<(String, String)> {
    update
        .headers
        .iter()
        .filter_map(|(name, value)| {
            value
                .to_str()
                .ok()
                .map(|value| (name.as_str().to_owned(), value.to_owned()))
        })
        .collect()
}

enum PreparedUpdate {
    Verified(Vec<u8>),
    InvalidSignature(String),
}

async fn download_verify_install(
    update: &tauri_plugin_updater::Update,
    url: &str,
    part_path: &std::path::Path,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
    headers: &[(String, String)],
    on_event: &Channel<UpdateDownloadProgressDto>,
) -> Result<(), AppError> {
    let on_progress = |progress: UpdateDownloadProgressDto| {
        let _ = on_event.send(progress);
    };
    let mut retried = false;
    loop {
        // 上次安装失败保留的完整分片：先本地验签，通过则免联网重下（也避免 Gitee 200 截断它）。
        if partial_len(part_path) > 0 {
            if let PreparedUpdate::Verified(bytes) = prepare_update(update, part_path).await? {
                if cancel.load(Ordering::SeqCst) {
                    return Err(AppError::UpdateDownload("下载已取消".into()));
                }
                return finish_install(update, part_path, bytes, cancel, io_lock).await;
            }
        }
        download_to_part(url, part_path, cancel, io_lock, headers, &on_progress).await?;
        if cancel.load(Ordering::SeqCst) {
            return Err(AppError::UpdateDownload("下载已取消".into()));
        }
        match prepare_update(update, part_path).await? {
            PreparedUpdate::Verified(bytes) => {
                return finish_install(update, part_path, bytes, cancel, io_lock).await;
            }
            PreparedUpdate::InvalidSignature(reason) => {
                if !PartWriter::new(part_path, io_lock, cancel).remove()? {
                    return Err(AppError::UpdateDownload("下载已取消".into()));
                }
                if retried {
                    return Err(AppError::UpdateSignature(format!(
                        "更新包签名校验失败: {reason}"
                    )));
                }
                retried = true;
            }
        }
    }
}

/// 安装已验签的更新包；安装成功后才删除分片。Windows 上成功安装会直接退出进程
/// （分片残留到下次下载新版本时清理），失败（如取消 UAC）保留分片供重试免重下。
async fn finish_install(
    update: &tauri_plugin_updater::Update,
    part_path: &std::path::Path,
    bytes: Vec<u8>,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
) -> Result<(), AppError> {
    let result = install_update_bytes(update.clone(), bytes).await;
    if result.is_ok() {
        let _ = PartWriter::new(part_path, io_lock, cancel).remove();
    }
    result
}

/// 在后台线程读取整包并调用 updater 验签；验签失败时返回原因（调用方删除分片并重下一次）。
async fn prepare_update(
    update: &tauri_plugin_updater::Update,
    part_path: &std::path::Path,
) -> Result<PreparedUpdate, AppError> {
    let update = update.clone();
    let path = part_path.to_path_buf();
    blocking::run(move || {
        let bytes = std::fs::read(&path)
            .map_err(|err| AppError::io_context("读取更新包失败", &path, err))?;
        Ok(match update.verify(&bytes) {
            Ok(()) => PreparedUpdate::Verified(bytes),
            Err(err) => PreparedUpdate::InvalidSignature(err.to_string()),
        })
    })
    .await
}

async fn install_update_bytes(
    update: tauri_plugin_updater::Update,
    bytes: Vec<u8>,
) -> Result<(), AppError> {
    blocking::run(move || {
        update
            .install(&bytes)
            .map_err(|err| AppError::UpdateInstall(format!("安装更新失败: {err}")))
    })
    .await
}
