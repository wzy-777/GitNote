//! 移动端更新包下载与校验（ureq 阻塞式；由 Command 在后台线程中调用）。
//! 支持断点续传：未完成分片按版本保留，重试 / 重启 / 切换镜像后以 HTTP Range 续传；
//! 落盘前仍必须过 SHA-256 校验，校验失败会删除分片并从头重下一次。

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use sha2::{Digest, Sha256};

use crate::domain::error::AppError;
use crate::domain::update::UpdateDownloadProgressDto;

use super::update_apk_transport::{agent, download_once};
use super::update_part::{partial_path, PartWriter};
use super::update_transfer::{
    normalize_apk_url, normalize_sha256_url, validate_version, AttemptError, AttemptOutcome,
};

const CHUNK_SIZE: usize = 64 * 1024;
/// 同一地址内的自动续传次数上限；超过后把错误交给上层（前端会切换镜像）。
const MAX_ATTEMPTS: u32 = 3;
const RETRY_DELAY: Duration = Duration::from_millis(300);

/// 安装路径防穿越：仅允许 updates 目录内由本应用下载的 APK 文件。
pub fn install_path_allowed(dir: &Path, path: &Path) -> bool {
    path.parent() == Some(dir)
        && path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with("gitnote-") && name.ends_with(".apk"))
}

/// 由版本号拼 APK 文件名；version 只许 `[0-9A-Za-z.-]`，防止注入路径分隔符穿越出 updates 目录。
pub fn apk_file_name(version: &str) -> Result<String, AppError> {
    validate_version(version)?;
    Ok(format!("gitnote-{version}.apk"))
}

/// 解析 sha256 校验文件：取首个空白分隔的 64 位十六进制串（小写）。
pub fn parse_sha256_file(content: &str) -> Option<String> {
    let token = content.split_whitespace().next()?;
    let valid = token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit());
    valid.then(|| token.to_ascii_lowercase())
}

/// 流式计算文件 SHA-256（十六进制小写）。
pub fn sha256_hex(path: &Path) -> Result<String, AppError> {
    let mut file =
        fs::File::open(path).map_err(|err| AppError::io_context("读取更新包失败", path, err))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; CHUNK_SIZE];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|err| AppError::io_context("读取更新包失败", path, err))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(to_hex(&hasher.finalize()))
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// 下载 APK 并校验 SHA-256，返回最终文件路径；`cancel` 置位时返回 `Ok(None)`。
/// 未完成分片按版本保留（含取消 / 网络中断），下次重试从断点续传；成功前不覆盖旧文件。
pub fn download_apk(
    url: &str,
    sha256_url: &str,
    version: &str,
    dir: &Path,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
    on_progress: impl Fn(UpdateDownloadProgressDto),
) -> Result<Option<PathBuf>, AppError> {
    if cancel.load(Ordering::SeqCst) {
        return Ok(None);
    }
    let url = normalize_apk_url(url)?;
    let sha256_url = normalize_sha256_url(sha256_url)?;
    let file_name = apk_file_name(version)?;
    download_resumable(&url, &sha256_url, &file_name, dir, cancel, io_lock, &on_progress)
}

/// 可重试的下载主体：续传下载到稳定 `.part` 后校验 SHA-256；
/// 校验不通过说明分片可能损坏或远端已变化，删除后从头重下一次。
fn download_resumable(
    url: &str,
    sha256_url: &str,
    file_name: &str,
    dir: &Path,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
    on_progress: &impl Fn(UpdateDownloadProgressDto),
) -> Result<Option<PathBuf>, AppError> {
    if cancel.load(Ordering::SeqCst) {
        return Ok(None);
    }
    fs::create_dir_all(dir).map_err(|err| AppError::io_context("创建更新目录失败", dir, err))?;
    clear_stale_files(dir, file_name);
    let part_path = partial_path(dir, file_name);
    let final_path = dir.join(file_name);
    let writer = PartWriter::new(&part_path, io_lock, cancel);
    let mut restarted = false;
    loop {
        match fetch_part(url, &part_path, cancel, io_lock, on_progress)? {
            AttemptOutcome::Cancelled => return Ok(None),
            AttemptOutcome::Complete => {}
        }
        if cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let expected = fetch_expected_sha256(sha256_url)?;
        if cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let actual = sha256_hex(&part_path)?;
        if actual == expected {
            if !writer.rename_to(&final_path)? {
                return Ok(None);
            }
            return Ok(Some(final_path));
        }
        // 已取消的旧任务不得删除新任务正在续传的共享分片
        if !writer.remove()? {
            return Ok(None);
        }
        if restarted {
            return Err(AppError::UpdateChecksum(format!(
                "期望 {expected}，实际 {actual}"
            )));
        }
        restarted = true;
    }
}

/// 分块下载到稳定分片，支持同一地址内自动续传。
/// 失败时保留已有分片供下次 / 另一镜像续传；本次尝试没有新增任何字节时立刻返回错误（交给镜像回退）。
fn fetch_part(
    url: &str,
    part_path: &Path,
    cancel: &AtomicBool,
    io_lock: &Mutex<()>,
    on_progress: &impl Fn(UpdateDownloadProgressDto),
) -> Result<AttemptOutcome, AppError> {
    let writer = PartWriter::new(part_path, io_lock, cancel);
    let mut failures = 0u32;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Ok(AttemptOutcome::Cancelled);
        }
        match download_once(url, &writer, on_progress) {
            Ok(outcome) => return Ok(outcome),
            Err(AttemptError::Cancelled) => return Ok(AttemptOutcome::Cancelled),
            Err(AttemptError::StalePartial) => {
                if !writer.remove()? {
                    return Ok(AttemptOutcome::Cancelled);
                }
                failures += 1;
                if failures >= MAX_ATTEMPTS {
                    return Err(AppError::UpdateDownload("下载分片无法续传，请稍后重试".into()));
                }
            }
            Err(AttemptError::Network { error, progressed }) => {
                if cancel.load(Ordering::SeqCst) {
                    return Ok(AttemptOutcome::Cancelled);
                }
                if !progressed || failures + 1 >= MAX_ATTEMPTS {
                    return Err(error);
                }
                failures += 1;
                if wait_or_cancel(cancel, RETRY_DELAY) {
                    return Ok(AttemptOutcome::Cancelled);
                }
            }
        }
    }
}

/// 取消可打断的等待；返回 `true` 表示等待期间被取消。
fn wait_or_cancel(cancel: &AtomicBool, total: Duration) -> bool {
    let step = Duration::from_millis(50);
    let mut waited = Duration::ZERO;
    while waited < total {
        if cancel.load(Ordering::SeqCst) {
            return true;
        }
        let remaining = total - waited;
        let sleep = step.min(remaining);
        std::thread::sleep(sleep);
        waited += sleep;
    }
    cancel.load(Ordering::SeqCst)
}

/// 下载前的目录清理：删除历史安装包与其它版本的残留分片，保留目标版本待续传的 `.part`。
fn clear_stale_files(dir: &Path, keep_file_name: &str) {
    let keep_part = format!("{keep_file_name}.part");
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let is_stale_part = name.ends_with(".part") && name != keep_part;
        if name.ends_with(".apk") || is_stale_part {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// 拉取并解析校验和文件（体积小，直接读入内存）。
fn fetch_expected_sha256(sha256_url: &str) -> Result<String, AppError> {
    let mut response = agent()
        .get(sha256_url)
        .header("User-Agent", "GitNote")
        .call()
        .map_err(|err| AppError::UpdateDownload(format!("获取校验和失败: {err}")))?;
    if !response.status().is_success() {
        return Err(AppError::UpdateDownload(format!(
            "获取校验和失败: HTTP {}",
            response.status().as_u16()
        )));
    }
    let content = response
        .body_mut()
        .read_to_string()
        .map_err(|err| AppError::UpdateDownload(format!("读取校验和失败: {err}")))?;
    parse_sha256_file(&content).ok_or_else(|| AppError::UpdateChecksum("校验和文件格式无效".into()))
}

#[cfg(test)]
#[path = "update_service_tests.rs"]
mod update_service_tests;

#[cfg(test)]
#[path = "update_service_resume_tests.rs"]
mod update_service_resume_tests;
