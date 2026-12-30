use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use super::super::update_test_server::{partial_reply, range_offset, Reply, TestServer};
use super::*;

const FILE: &str = "/GitNote_0.25.0_x64-setup.exe";
const PART_NAME: &str = "gitnote-desktop-0.25.0.part";

#[test]
fn part_file_name_is_version_scoped_and_safe() {
    assert_eq!(desktop_part_file_name("0.25.0").unwrap(), PART_NAME);
    for bad in ["../evil", "1.0/x", "1.0\\x", "1 0", ""] {
        assert!(matches!(
            desktop_part_file_name(bad),
            Err(AppError::UpdateDownload(_))
        ));
    }
}

#[test]
fn clear_stale_parts_keeps_target_and_non_part_files() {
    let dir = tempfile::tempdir().unwrap();
    let keep = dir.path().join(PART_NAME);
    let other_part = dir.path().join("gitnote-desktop-0.24.0.part");
    let mobile_part = dir.path().join("gitnote-0.24.0.apk.part");
    let unrelated = dir.path().join("keep.txt");
    for path in [&keep, &other_part, &mobile_part, &unrelated] {
        fs::write(path, b"x").unwrap();
    }
    clear_stale_parts(dir.path(), PART_NAME);
    assert!(keep.exists());
    assert!(mobile_part.exists(), "不得清理移动端分片");
    assert!(unrelated.exists());
    assert!(!other_part.exists());
}

#[test]
fn rejects_non_official_download_urls_without_network() {
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());
    let part = dir.path().join(PART_NAME);
    let result = tauri::async_runtime::block_on(download_to_part(
        "https://evil.example.com/GitNote.exe",
        &part,
        &cancel,
        &lock,
        &[],
        &|_| {},
    ));
    assert!(matches!(result, Err(AppError::UpdateDownload(_))));
    assert!(!part.exists());
}

#[test]
fn resumes_existing_partial_with_range() {
    let payload = b"0123456789".to_vec();
    let dir = tempfile::tempdir().unwrap();
    let part_path = dir.path().join(PART_NAME);
    fs::write(&part_path, &payload[..5]).unwrap();
    let server = TestServer::start({
        let payload = payload.clone();
        move |req| {
            let offset = range_offset(req);
            partial_reply(offset, &payload, payload.len())
        }
    });
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    tauri::async_runtime::block_on(download_resumable(
        &server.url(FILE),
        &part_path,
        &cancel,
        &lock,
        &[],
        &|_| {},
    ))
    .unwrap();

    assert_eq!(fs::read(&part_path).unwrap(), payload);
    let requests = server.requests_for(FILE);
    assert_eq!(requests.len(), 1);
    assert_eq!(requests[0].range.as_deref(), Some("bytes=5-"));
}

#[test]
fn retries_after_connection_drop_and_resumes() {
    let payload = b"abcdefghijkl".to_vec();
    let server = TestServer::start({
        let payload = payload.clone();
        move |req| {
            let offset = range_offset(req);
            let body_len = if offset == 0 { 4 } else { payload.len() };
            partial_reply(offset, &payload, body_len)
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let part_path = dir.path().join(PART_NAME);
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    tauri::async_runtime::block_on(download_resumable(
        &server.url(FILE),
        &part_path,
        &cancel,
        &lock,
        &[],
        &|_| {},
    ))
    .unwrap();

    assert_eq!(fs::read(&part_path).unwrap(), payload);
    let requests = server.requests_for(FILE);
    assert_eq!(requests.len(), 2);
    assert_eq!(requests[1].range.as_deref(), Some("bytes=4-"));
}

#[test]
fn keeps_partial_after_failure_for_next_attempt() {
    let payload = b"abcdefghijkl".to_vec();
    let healthy = Arc::new(AtomicBool::new(false));
    let server = TestServer::start({
        let payload = payload.clone();
        let healthy = healthy.clone();
        move |req| {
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
    let part_path = dir.path().join(PART_NAME);
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let err = tauri::async_runtime::block_on(download_resumable(
        &server.url(FILE),
        &part_path,
        &cancel,
        &lock,
        &[],
        &|_| {},
    ))
    .unwrap_err();
    assert!(matches!(err, AppError::UpdateDownload(_)));
    assert_eq!(fs::read(&part_path).unwrap(), b"abcdef");

    healthy.store(true, Ordering::SeqCst);
    tauri::async_runtime::block_on(download_resumable(
        &server.url(FILE),
        &part_path,
        &cancel,
        &lock,
        &[],
        &|_| {},
    ))
    .unwrap();
    assert_eq!(fs::read(&part_path).unwrap(), payload);
    let last = server.requests_for(FILE).pop().unwrap();
    assert_eq!(last.range.as_deref(), Some("bytes=6-"));
}

#[test]
fn retries_after_truncating_restart_drops() {
    let payload = b"0123456789".to_vec();
    let served = payload.clone();
    // 忽略 Range 返回 200 且只写出 3 字节就断开：新尝试比分片原有长度更短
    let server = TestServer::start(move |_req| partial_reply(0, &served, 3));
    let dir = tempfile::tempdir().unwrap();
    let part_path = dir.path().join(PART_NAME);
    fs::write(&part_path, vec![b'X'; 8]).unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    let err = tauri::async_runtime::block_on(download_resumable(
        &server.url(FILE),
        &part_path,
        &cancel,
        &lock,
        &[],
        &|_| {},
    ))
    .unwrap_err();

    assert!(matches!(err, AppError::UpdateDownload(_)));
    assert_eq!(server.requests_for(FILE).len(), 3, "200 重启缩短分片也应继续重试");
    assert_eq!(fs::read(&part_path).unwrap().len(), 3);
}

#[test]
fn ignores_range_and_restarts_on_full_response() {
    let payload = b"0123456789".to_vec();
    let served = payload.clone();
    let server = TestServer::start(move |_| Reply::full(served.clone()));
    let dir = tempfile::tempdir().unwrap();
    let part_path = dir.path().join(PART_NAME);
    fs::write(&part_path, b"XXXXXX").unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());

    tauri::async_runtime::block_on(download_resumable(
        &server.url(FILE),
        &part_path,
        &cancel,
        &lock,
        &[],
        &|_| {},
    ))
    .unwrap();

    assert_eq!(fs::read(&part_path).unwrap(), payload);
    assert_eq!(
        server.requests_for(FILE)[0].range.as_deref(),
        Some("bytes=6-")
    );
}
