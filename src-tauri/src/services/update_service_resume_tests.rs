use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use sha2::{Digest, Sha256};

use super::super::update_test_server::{partial_reply, range_offset, Reply, TestServer};
use super::*;

const FILE: &str = "/GitNote.apk";
const SHA_FILE: &str = "/GitNote.apk.sha256";
const VERSION_FILE: &str = "gitnote-0.25.0.apk";

fn sha_for(payload: &[u8]) -> Vec<u8> {
    let digest = Sha256::digest(payload);
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    format!("{hex}  GitNote.apk\n").into_bytes()
}

fn run_download(
    server: &TestServer,
    dir: &Path,
    cancel: &AtomicBool,
    lock: &Mutex<()>,
    on_progress: &impl Fn(UpdateDownloadProgressDto),
) -> Result<Option<PathBuf>, AppError> {
    download_resumable(
        &server.url(FILE),
        &server.url(SHA_FILE),
        VERSION_FILE,
        dir,
        cancel,
        lock,
        on_progress,
    )
}

#[test]
fn resumes_after_connection_drop_within_same_call() {
    let payload = b"0123456789".to_vec();
    let sha = sha_for(&payload);
    let server = TestServer::start({
        let payload = payload.clone();
        move |req| {
            if req.path == SHA_FILE {
                return Reply::full(sha.clone());
            }
            let offset = range_offset(req);
            let body_len = if offset == 0 { 4 } else { payload.len() };
            partial_reply(offset, &payload, body_len)
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());
    let events = Mutex::new(Vec::new());
    let result = run_download(&server, dir.path(), &cancel, &lock, &|progress| {
        events.lock().unwrap().push(progress);
    })
    .unwrap()
    .unwrap();

    assert_eq!(fs::read(&result).unwrap(), payload);
    assert!(!partial_path(dir.path(), VERSION_FILE).exists());
    let apk = server.requests_for(FILE);
    assert_eq!(apk.len(), 2, "断流后应自动续传一次");
    assert_eq!(apk[0].range, None);
    assert_eq!(apk[1].range.as_deref(), Some("bytes=4-"));
    let events = events.into_inner().unwrap();
    assert_eq!(events.last().unwrap().percent, Some(100));
}

#[test]
fn keeps_partial_after_failure_and_resumes_on_next_call() {
    let payload = b"abcdefghijkl".to_vec();
    let sha = sha_for(&payload);
    let healthy = Arc::new(AtomicBool::new(false));
    let server = TestServer::start({
        let payload = payload.clone();
        let healthy = healthy.clone();
        move |req| {
            if req.path == SHA_FILE {
                return Reply::full(sha.clone());
            }
            let offset = range_offset(req);
            let body_len = if healthy.load(Ordering::SeqCst) {
                payload.len()
            } else {
                2
            };
            partial_reply(offset, &payload, body_len)
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let err = run_download(&server, dir.path(), &cancel, &lock, &|_| {}).unwrap_err();
    assert!(matches!(err, AppError::UpdateDownload(_)));
    let part = partial_path(dir.path(), VERSION_FILE);
    assert_eq!(fs::read(&part).unwrap(), b"abcdef", "失败后保留已下载分片");
    assert!(!dir.path().join(VERSION_FILE).exists());
    assert_eq!(server.requests_for(FILE).len(), 3);

    healthy.store(true, Ordering::SeqCst);
    let result = run_download(&server, dir.path(), &cancel, &lock, &|_| {})
        .unwrap()
        .unwrap();
    assert_eq!(fs::read(&result).unwrap(), payload);
    let apk = server.requests_for(FILE);
    assert_eq!(apk.len(), 4);
    assert_eq!(
        apk[3].range.as_deref(),
        Some("bytes=6-"),
        "再次下载从断点继续"
    );
}

#[test]
fn restarts_from_zero_when_server_ignores_range() {
    let payload = b"0123456789".to_vec();
    let sha = sha_for(&payload);
    let served = payload.clone();
    let server = TestServer::start(move |req| {
        if req.path == SHA_FILE {
            return Reply::full(sha.clone());
        }
        Reply::full(served.clone())
    });
    let dir = tempfile::tempdir().unwrap();
    let part = partial_path(dir.path(), VERSION_FILE);
    fs::write(&part, b"XXXXXX").unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let result = run_download(&server, dir.path(), &cancel, &lock, &|_| {})
        .unwrap()
        .unwrap();

    assert_eq!(
        fs::read(&result).unwrap(),
        payload,
        "200 整包响应覆盖旧分片而非追加"
    );
    assert_eq!(
        server.requests_for(FILE)[0].range.as_deref(),
        Some("bytes=6-"),
        "有分片时应先尝试 Range"
    );
}

#[test]
fn checksum_mismatch_retries_from_scratch_then_fails_clean() {
    let payload = b"0123456789".to_vec();
    let wrong = format!("{}  GitNote.apk\n", "0".repeat(64)).into_bytes();
    let server = TestServer::start({
        let payload = payload.clone();
        move |req| {
            if req.path == SHA_FILE {
                return Reply::full(wrong.clone());
            }
            Reply::full(payload.clone())
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let err = run_download(&server, dir.path(), &cancel, &lock, &|_| {}).unwrap_err();

    assert!(matches!(err, AppError::UpdateChecksum(_)));
    let apk = server.requests_for(FILE);
    assert_eq!(apk.len(), 2, "校验失败后从头重下一次");
    assert!(apk.iter().all(|req| req.range.is_none()));
    assert!(!partial_path(dir.path(), VERSION_FILE).exists());
    assert!(!dir.path().join(VERSION_FILE).exists());
}

#[test]
fn unsatisfied_range_deletes_stale_partial_and_restarts_clean() {
    let payload = b"0123456789".to_vec();
    let sha = sha_for(&payload);
    let server = TestServer::start({
        let payload = payload.clone();
        move |req| {
            if req.path == SHA_FILE {
                return Reply::full(sha.clone());
            }
            if req.range.as_deref() == Some("bytes=20-") {
                return Reply {
                    status: 416,
                    content_range: Some("bytes */10".into()),
                    content_length: 9,
                    body: b"range err".to_vec(),
                };
            }
            partial_reply(range_offset(req), &payload, payload.len())
        }
    });
    let dir = tempfile::tempdir().unwrap();
    fs::write(partial_path(dir.path(), VERSION_FILE), vec![b'X'; 20]).unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let result = run_download(&server, dir.path(), &cancel, &lock, &|_| {})
        .unwrap()
        .unwrap();

    assert_eq!(fs::read(&result).unwrap(), payload, "416 错误响应体不得写入安装包");
    let apk = server.requests_for(FILE);
    assert_eq!(apk.len(), 2);
    assert_eq!(apk[0].range.as_deref(), Some("bytes=20-"));
    assert_eq!(apk[1].range, None, "删除不可续传分片后应重新发起完整请求");
}

#[test]
fn retries_after_truncating_restart_drops() {
    let payload = b"0123456789".to_vec();
    let sha = sha_for(&payload);
    let healthy = Arc::new(AtomicBool::new(false));
    let server = TestServer::start({
        let payload = payload.clone();
        let healthy = healthy.clone();
        move |req| {
            if req.path == SHA_FILE {
                return Reply::full(sha.clone());
            }
            if healthy.load(Ordering::SeqCst) {
                partial_reply(range_offset(req), &payload, payload.len())
            } else {
                // 忽略 Range 返回 200 且只写出 3 字节就断开：新尝试比分片原有长度更短
                partial_reply(0, &payload, 3)
            }
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let part = partial_path(dir.path(), VERSION_FILE);
    fs::write(&part, vec![b'X'; 8]).unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let err = run_download(&server, dir.path(), &cancel, &lock, &|_| {}).unwrap_err();
    assert!(matches!(err, AppError::UpdateDownload(_)));
    let apk = server.requests_for(FILE);
    assert_eq!(apk.len(), 3, "200 重启缩短分片也应继续重试到上限");
    assert_eq!(apk[0].range.as_deref(), Some("bytes=8-"));
    assert_eq!(fs::read(&part).unwrap().len(), 3);

    healthy.store(true, Ordering::SeqCst);
    let result = run_download(&server, dir.path(), &cancel, &lock, &|_| {})
        .unwrap()
        .unwrap();
    assert_eq!(fs::read(&result).unwrap(), payload);
}

#[test]
fn pre_cancelled_download_returns_without_network_or_files() {
    let server = TestServer::start(|_| Reply::full(Vec::new()));
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(true);
    let lock = Mutex::new(());

    let result = run_download(&server, dir.path(), &cancel, &lock, &|_| {}).unwrap();

    assert!(result.is_none());
    assert!(server.requests().is_empty(), "已取消任务不得发起网络请求");
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0, "不得创建分片");
}

#[test]
fn server_error_fails_fast_and_keeps_existing_partial() {
    let server = TestServer::start(|_| Reply {
        status: 503,
        content_range: None,
        content_length: 0,
        body: Vec::new(),
    });
    let dir = tempfile::tempdir().unwrap();
    let part = partial_path(dir.path(), VERSION_FILE);
    fs::write(&part, b"keep").unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let err = run_download(&server, dir.path(), &cancel, &lock, &|_| {}).unwrap_err();

    assert!(matches!(err, AppError::UpdateDownload(_)));
    assert_eq!(server.requests_for(FILE).len(), 1, "无进展失败立即返回，交给镜像回退");
    assert_eq!(fs::read(&part).unwrap(), b"keep", "服务端错误不得破坏已有分片");
}

#[test]
fn cancel_keeps_partial_for_later_resume() {
    let payload = b"0123456789".to_vec();
    let served = payload.clone();
    let server = TestServer::start(move |req| {
        if req.path == SHA_FILE {
            return Reply::full(Vec::new());
        }
        Reply::full(served.clone())
    });
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let result = run_download(&server, dir.path(), &cancel, &lock, &|progress| {
        if progress.received_bytes > 0 {
            cancel.store(true, Ordering::SeqCst);
        }
    })
    .unwrap();

    assert!(result.is_none(), "取消不视为错误");
    assert_eq!(
        fs::read(partial_path(dir.path(), VERSION_FILE)).unwrap(),
        payload,
        "取消后保留分片供下次续传"
    );
    assert!(!dir.path().join(VERSION_FILE).exists());
    assert!(server.requests().iter().all(|req| req.path != SHA_FILE));
}
