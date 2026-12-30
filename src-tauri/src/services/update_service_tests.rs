use super::*;

#[test]
fn parses_standard_sha256_file() {
    let hash = "a".repeat(64);
    assert_eq!(
        parse_sha256_file(&format!("{hash}  GitNote-v0.26.2-android-arm64.apk\n")),
        Some(hash.clone())
    );
    assert_eq!(parse_sha256_file(&hash.to_uppercase()), Some(hash));
    assert_eq!(parse_sha256_file("not-a-hash  file.apk"), None);
    assert_eq!(parse_sha256_file(""), None);
}

#[test]
fn sha256_hex_matches_known_digest() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("sample.bin");
    fs::write(&file, b"gitnote").unwrap();
    assert_eq!(
        sha256_hex(&file).unwrap(),
        "c7fd63aae0054b05e3870a2d7527360ba02ab7aa4c7c9b4a64a4eacfdf3275ce"
    );
}

#[test]
fn install_path_requires_updates_dir_and_apk_name() {
    let dir = Path::new("/cache/updates");
    assert!(install_path_allowed(dir, &dir.join("gitnote-0.27.0.apk")));
    assert!(!install_path_allowed(dir, &dir.join("evil.apk")));
    assert!(!install_path_allowed(
        dir,
        &dir.join("gitnote-0.27.0.apk.part")
    ));
    assert!(!install_path_allowed(
        dir,
        Path::new("/etc/gitnote-0.27.0.apk")
    ));
    assert!(!install_path_allowed(
        dir,
        &dir.join("sub").join("gitnote-0.27.0.apk")
    ));
}

#[test]
fn apk_file_name_accepts_semver_like_versions() {
    assert_eq!(apk_file_name("0.27.0").unwrap(), "gitnote-0.27.0.apk");
    assert_eq!(
        apk_file_name("1.0-beta.2").unwrap(),
        "gitnote-1.0-beta.2.apk"
    );
}

/// 版本号拼路径前必须拒绝路径分隔符与空白等字符，防穿越出 updates 目录。
#[test]
fn apk_file_name_rejects_path_injection() {
    for bad in ["../evil", "1.0/x", "1.0\\x", "1 0", "1.0;rm", ""] {
        assert!(
            matches!(apk_file_name(bad), Err(AppError::UpdateDownload(_))),
            "非法版本号应被拒绝: {bad:?}"
        );
    }
}

#[test]
fn clear_stale_files_keeps_current_version_part_for_resume() {
    let dir = tempfile::tempdir().unwrap();
    let keep = dir.path().join("keep.txt");
    let stale_apk = dir.path().join("gitnote-0.26.0.apk");
    let target_apk = dir.path().join("gitnote-0.27.0.apk");
    let stale_part = dir.path().join("gitnote-0.26.0.apk.part");
    let target_part = dir.path().join("gitnote-0.27.0.apk.part");
    for path in [&keep, &stale_apk, &target_apk, &stale_part, &target_part] {
        fs::write(path, b"x").unwrap();
    }

    clear_stale_files(dir.path(), "gitnote-0.27.0.apk");

    assert!(keep.exists());
    assert!(target_part.exists(), "目标版本的待续传分片必须保留");
    assert!(!stale_apk.exists(), "历史安装包应被清理");
    assert!(!target_apk.exists(), "旧安装包应在重新下载前清理");
    assert!(!stale_part.exists(), "其它版本的残留分片应被清理");
}

#[test]
fn public_download_validates_urls_before_touching_disk() {
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let lock = Mutex::new(());
    let result = download_apk(
        "https://evil.example.com/GitNote.apk",
        "https://evil.example.com/GitNote.apk.sha256",
        "0.27.0",
        dir.path(),
        &cancel,
        &lock,
        |_| {},
    );
    assert!(matches!(result, Err(AppError::UpdateDownload(_))));
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
}
