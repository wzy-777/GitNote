//! 移动端 APK 的单次 HTTP 请求与流式写盘（ureq 阻塞式）。
//! 只负责「发起一次带 Range 的请求 → 按响应头追加 / 重写 / 判定已完整」，重试与校验在上层。

use std::fs::File;
use std::io::Read;
use std::time::Duration;

use crate::domain::error::AppError;
use crate::domain::update::UpdateDownloadProgressDto;

use super::update_part::PartWriter;
use super::update_transfer::{
    classify_stream_end, plan_resume, AttemptError, AttemptOutcome, ProgressTracker, ResumePlan,
    StreamEnd,
};

const CHUNK_SIZE: usize = 64 * 1024;
/// 连接超时：镜像不可达时尽快失败，前端才能切换到另一镜像重试。
const CONNECT_TIMEOUT_SECS: u64 = 15;
/// 请求发送阶段超时（ureq 会把它作为响应头最晚到达时间）；不会泄漏到响应体读取阶段。
const REQUEST_TIMEOUT_SECS: u64 = 30;
/// 读取响应体的空闲超时：网络卡住时及时失败，下一次尝试从断点续传。
const BODY_IDLE_TIMEOUT_SECS: u64 = 60;

/// 移动端下载专用 agent。
///
/// 不设置 `timeout_recv_response` / `timeout_global`：ureq 3 在它们到期后会把响应体读取的
/// 每次等待压到 1 秒，慢网下的正常停顿也会被误判超时；这里改用 SendRequest 截止时间约束
/// 响应头等待（ureq 只把 SendRequest 带入 RecvResponse 阶段，不进入 RecvBody 阶段），
/// 响应体只用每次读取都会刷新的空闲超时。
pub(super) fn agent() -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .http_status_as_error(false)
        // 单测用本地 HTTP 服务验证续传；正式运行只允许 HTTPS（含重定向）。
        .https_only(!cfg!(test))
        // 禁止透明 gzip 解压：Range 偏移必须对应落盘的原始字节。
        .accept_encoding("identity")
        // DNS 解析也必须有界：没有 resolve 截止时间时 ureq 会走阻塞解析，连接超时覆盖不到它。
        .timeout_resolve(Some(Duration::from_secs(CONNECT_TIMEOUT_SECS)))
        .timeout_connect(Some(Duration::from_secs(CONNECT_TIMEOUT_SECS)))
        .timeout_send_request(Some(Duration::from_secs(REQUEST_TIMEOUT_SECS)))
        .timeout_recv_body(Some(Duration::from_secs(BODY_IDLE_TIMEOUT_SECS)))
        .build();
    ureq::Agent::new_with_config(config)
}

/// 发出一次带 Range（已有分片时）的下载请求，并按响应头选择续传方式。
pub(super) fn download_once(
    url: &str,
    writer: &PartWriter<'_>,
    on_progress: &impl Fn(UpdateDownloadProgressDto),
) -> Result<AttemptOutcome, AttemptError> {
    if writer.is_cancelled() {
        return Ok(AttemptOutcome::Cancelled);
    }
    let offset = writer.snapshot_len().map_err(AttemptError::network)?;
    let mut request = agent().get(url).header("User-Agent", "GitNote");
    if offset > 0 {
        request = request.header("Range", format!("bytes={offset}-"));
    }
    let response = request
        .call()
        .map_err(|err| AttemptError::network(AppError::UpdateDownload(err.to_string())))?;
    if writer.is_cancelled() {
        return Ok(AttemptOutcome::Cancelled);
    }
    let status = response.status().as_u16();
    if !matches!(status, 200 | 206 | 416) {
        return Err(AttemptError::network(AppError::UpdateDownload(format!(
            "更新包下载失败（HTTP {status}）"
        ))));
    }
    let content_range = header_value(&response, "content-range");
    let content_length =
        header_value(&response, "content-length").and_then(|value| value.parse::<u64>().ok());
    match plan_resume(status, offset, content_range.as_deref(), content_length) {
        ResumePlan::AlreadyComplete => Ok(AttemptOutcome::Complete),
        ResumePlan::Invalid => Err(AttemptError::StalePartial),
        ResumePlan::Append { total } => {
            stream_body(response, writer, offset, offset > 0, total, on_progress)
        }
        ResumePlan::Restart { total } => {
            stream_body(response, writer, 0, false, total, on_progress)
        }
    }
}

fn header_value(response: &ureq::http::Response<ureq::Body>, name: &str) -> Option<String> {
    response
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned)
}

fn open_part(writer: &PartWriter<'_>, append: bool) -> Result<Option<File>, AppError> {
    if append {
        writer.open_append()
    } else {
        writer.open_truncate()
    }
}

fn stream_body(
    response: ureq::http::Response<ureq::Body>,
    writer: &PartWriter<'_>,
    start_offset: u64,
    append: bool,
    total: Option<u64>,
    on_progress: &impl Fn(UpdateDownloadProgressDto),
) -> Result<AttemptOutcome, AttemptError> {
    let Some(mut file) = open_part(writer, append).map_err(AttemptError::network)? else {
        return Ok(AttemptOutcome::Cancelled);
    };
    let mut reader = response.into_body().into_reader();
    let mut tracker = ProgressTracker::new(total);
    let mut received = start_offset;
    if let Some(progress) = tracker.observe(received) {
        on_progress(progress);
    }
    let mut buffer = [0u8; CHUNK_SIZE];
    loop {
        if writer.is_cancelled() {
            return Ok(AttemptOutcome::Cancelled);
        }
        let read = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(err) => {
                return Err(AttemptError::network_after(
                    AppError::UpdateDownload(err.to_string()),
                    received > start_offset,
                ))
            }
        };
        let written = writer
            .write_chunk(&mut file, &buffer[..read])
            .map_err(|err| {
                AttemptError::network_after(err, received > start_offset)
            })?;
        if !written {
            return Ok(AttemptOutcome::Cancelled);
        }
        received += read as u64;
        if let Some(progress) = tracker.observe(received) {
            on_progress(progress);
        }
    }
    writer.flush(&mut file).map_err(|err| {
        AttemptError::network_after(err, received > start_offset)
    })?;
    finalize_stream(received, start_offset, tracker.total())
}

/// 流结束后的完整性检查：已知总大小时提前 EOF 视为网络错误（保留分片可续传）。
pub(super) fn finalize_stream(
    received: u64,
    start_offset: u64,
    total: Option<u64>,
) -> Result<AttemptOutcome, AttemptError> {
    match classify_stream_end(received, total) {
        StreamEnd::Complete => Ok(AttemptOutcome::Complete),
        StreamEnd::Incomplete => Err(AttemptError::network_after(
            AppError::UpdateDownload("下载连接提前结束，已保留进度".into()),
            received > start_offset,
        )),
        StreamEnd::Oversized => Err(AttemptError::StalePartial),
    }
}
