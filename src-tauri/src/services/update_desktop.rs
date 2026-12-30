//! 桌面端更新包断点续传下载（reqwest 异步流式；Service 只负责把安装包落到稳定 `.part` 分片）。
//! 完整性由 Command 侧调用 updater 的 minisign 验签兜底；失败时保留分片供重试 / 重启续传。

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{HeaderMap, ACCEPT, ACCEPT_ENCODING, CONTENT_LENGTH, CONTENT_RANGE, RANGE};

use crate::domain::error::AppError;
use crate::domain::update::UpdateDownloadProgressDto;

use super::update_part::PartWriter;
use super::update_transfer::{
    classify_stream_end, normalize_desktop_asset_url, plan_resume, validate_version, AttemptError,
    ProgressTracker, ResumePlan, StreamEnd,
};

const CONNECT_TIMEOUT_SECS: u64 = 15;
/// 读取响应体的空闲超时：网络卡住时及时失败，下一次尝试从断点续传。
const READ_IDLE_TIMEOUT_SECS: u64 = 60;
/// 单地址内的自动续传次数上限；超过后把错误交给前端切换镜像。
const MAX_ATTEMPTS: u32 = 3;

/// 桌面端分片文件名：按版本稳定命名，与移动端 APK 分片并存于 `updates` 目录。
pub fn desktop_part_file_name(version: &str) -> Result<String, AppError> {
    validate_version(version)?;
    Ok(format!("gitnote-desktop-{version}.part"))
}

/// 删除其它版本残留的桌面端分片，保留当前目标分片以便续传（清理只发生在真正开始下载时）。
pub fn clear_stale_parts(dir: &Path, keep_part_name: &str) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let is_desktop_part = name.starts_with("gitnote-desktop-") && name.ends_with(".part");
        if is_desktop_part && name != keep_part_name {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// 断点续传下载桌面更新包到 `part_path`；地址必须在公开分发仓库白名单内。
pub async fn download_to_part(
    url: &str,
    part_path: &Path,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
    headers: &[(String, String)],
    on_progress: &(impl Fn(UpdateDownloadProgressDto) + Send + Sync),
) -> Result<(), AppError> {
    let url = normalize_desktop_asset_url(url)?;
    download_resumable(&url, part_path, cancel, io_lock, headers, on_progress).await
}

/// 不做地址白名单校验的下载主体（单测用本地 HTTP 服务验证续传行为）。
async fn download_resumable(
    url: &str,
    part_path: &Path,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
    headers: &[(String, String)],
    on_progress: &(impl Fn(UpdateDownloadProgressDto) + Send + Sync),
) -> Result<(), AppError> {
    ensure_crypto_provider();
    let client = reqwest::Client::builder()
        .user_agent("GitNote")
        .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
        .read_timeout(Duration::from_secs(READ_IDLE_TIMEOUT_SECS))
        .build()
        .map_err(|err| AppError::UpdateDownload(format!("初始化下载客户端失败: {err}")))?;
    let mut failures = 0u32;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(canceled_error());
        }
        match download_once(&client, url, part_path, cancel, io_lock, headers, on_progress).await {
            Ok(()) => return Ok(()),
            Err(AttemptError::Cancelled) => return Err(canceled_error()),
            Err(AttemptError::StalePartial) => {
                if !PartWriter::new(part_path, io_lock, cancel).remove()? {
                    return Err(canceled_error());
                }
                failures += 1;
                if failures >= MAX_ATTEMPTS {
                    return Err(AppError::UpdateDownload(
                        "下载分片无法续传，请稍后重试".into(),
                    ));
                }
            }
            Err(AttemptError::Network { error, progressed }) => {
                if !progressed || failures + 1 >= MAX_ATTEMPTS {
                    return Err(error);
                }
                failures += 1;
            }
        }
    }
}

fn canceled_error() -> AppError {
    AppError::UpdateDownload("下载已取消".into())
}

/// reqwest 以 `rustls-no-provider` 编译，需要进程级安装一次 ring provider；
/// 正常流程里更新检查已安装，这里兜底保证直接调用下载器（含单测）也能构建客户端。
fn ensure_crypto_provider() {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
}

fn network_error(err: impl std::fmt::Display) -> AttemptError {
    AttemptError::network(AppError::UpdateDownload(format!("下载更新包失败: {err}")))
}

/// 发出一次带 Range（已有分片时）的请求，并按响应头决定追加 / 重写 / 直接校验。
async fn download_once(
    client: &reqwest::Client,
    url: &str,
    part_path: &Path,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
    headers: &[(String, String)],
    on_progress: &(impl Fn(UpdateDownloadProgressDto) + Send + Sync),
) -> Result<(), AttemptError> {
    let writer = PartWriter::new(part_path, io_lock, cancel);
    let offset = writer.snapshot_len().map_err(AttemptError::network)?;
    let mut request = client
        .get(url)
        .header(ACCEPT, "application/octet-stream")
        .header(ACCEPT_ENCODING, "identity");
    for (name, value) in headers {
        request = request.header(name.as_str(), value.as_str());
    }
    if offset > 0 {
        request = request.header(RANGE, format!("bytes={offset}-"));
    }
    let response = request.send().await.map_err(network_error)?;
    // 正式运行拒绝被重定向降级到明文 HTTP（单测本地服务为 HTTP）。
    if !cfg!(test) && response.url().scheme() != "https" {
        return Err(AttemptError::network(AppError::UpdateDownload(
            "更新包地址不在允许范围".into(),
        )));
    }
    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }
    let status = response.status().as_u16();
    if !matches!(status, 200 | 206 | 416) {
        return Err(AttemptError::network(AppError::UpdateDownload(format!(
            "更新包下载失败（HTTP {status}）"
        ))));
    }
    let content_range = header_str(response.headers(), CONTENT_RANGE.as_str());
    let content_length =
        header_str(response.headers(), CONTENT_LENGTH.as_str()).and_then(|value| value.parse::<u64>().ok());
    match plan_resume(status, offset, content_range.as_deref(), content_length) {
        ResumePlan::AlreadyComplete => Ok(()),
        ResumePlan::Invalid => Err(AttemptError::StalePartial),
        ResumePlan::Append { total } => {
            stream_body(response, &writer, offset, offset > 0, total, cancel, on_progress).await
        }
        ResumePlan::Restart { total } => {
            stream_body(response, &writer, 0, false, total, cancel, on_progress).await
        }
    }
}

fn header_str(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned)
}

fn open_part(writer: &PartWriter<'_>, append: bool) -> Result<Option<std::fs::File>, AppError> {
    if append {
        writer.open_append()
    } else {
        writer.open_truncate()
    }
}

#[allow(clippy::too_many_arguments)]
async fn stream_body(
    response: reqwest::Response,
    writer: &PartWriter<'_>,
    start_offset: u64,
    append: bool,
    total: Option<u64>,
    cancel: &AtomicBool,
    on_progress: &(impl Fn(UpdateDownloadProgressDto) + Send + Sync),
) -> Result<(), AttemptError> {
    let Some(mut file) = open_part(writer, append).map_err(AttemptError::network)? else {
        return Err(AttemptError::Cancelled);
    };
    let mut stream = response.bytes_stream();
    let mut tracker = ProgressTracker::new(total);
    let mut received = start_offset;
    if let Some(progress) = tracker.observe(received) {
        on_progress(progress);
    }
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::SeqCst) {
            return Err(AttemptError::Cancelled);
        }
        let chunk = chunk.map_err(|err| {
            AttemptError::network_after(
                AppError::UpdateDownload(format!("下载更新包失败: {err}")),
                received > start_offset,
            )
        })?;
        let written = writer.write_chunk(&mut file, &chunk).map_err(|err| {
            AttemptError::network_after(err, received > start_offset)
        })?;
        if !written {
            return Err(AttemptError::Cancelled);
        }
        received += chunk.len() as u64;
        if let Some(progress) = tracker.observe(received) {
            on_progress(progress);
        }
    }
    writer
        .flush(&mut file)
        .map_err(|err| AttemptError::network_after(err, received > start_offset))?;
    finalize_stream(received, start_offset, tracker.total())
}

fn finalize_stream(
    received: u64,
    start_offset: u64,
    total: Option<u64>,
) -> Result<(), AttemptError> {
    match classify_stream_end(received, total) {
        StreamEnd::Complete => Ok(()),
        StreamEnd::Incomplete => Err(AttemptError::network_after(
            AppError::UpdateDownload("下载连接提前结束，已保留进度".into()),
            received > start_offset,
        )),
        StreamEnd::Oversized => Err(AttemptError::StalePartial),
    }
}

#[cfg(test)]
#[path = "update_desktop_tests.rs"]
mod update_desktop_tests;
