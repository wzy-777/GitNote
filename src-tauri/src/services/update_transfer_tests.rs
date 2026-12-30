use super::*;

fn apk_download_url_allowed(url: &str) -> bool {
    normalize_apk_url(url).is_ok()
}

fn sha256_url_allowed(url: &str) -> bool {
    normalize_sha256_url(url).is_ok()
}

fn desktop_asset_url_allowed(url: &str) -> bool {
    normalize_desktop_asset_url(url).is_ok()
}

const APK_URL: &str =
    "https://github.com/wzy-777/GitNote-Releases/releases/download/v0.26.2/GitNote-v0.26.2-android-arm64.apk";
const GITEE_APK_URL: &str =
    "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/v0.26.2/GitNote-v0.26.2-android-arm64.apk";
const GITEE_ATTACH_API_URL: &str =
    "https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/releases/42/attach_files/7/download";
const DESKTOP_EXE_URL: &str =
    "https://github.com/wzy-777/GitNote-Releases/releases/download/v0.26.2/GitNote_0.26.2_x64-setup.exe";

#[test]
fn allows_only_official_release_apk_urls() {
    assert!(apk_download_url_allowed(APK_URL));
    assert!(apk_download_url_allowed(GITEE_APK_URL));
    assert!(apk_download_url_allowed(GITEE_ATTACH_API_URL));
    assert!(apk_download_url_allowed(
        "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/attach_files/7/download"
    ));
    assert!(apk_download_url_allowed(
        "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/v0.26.2/file.apk?token=x"
    ));
    assert!(!apk_download_url_allowed(
        "https://evil.example.com/GitNote-v0.26.2-android-arm64.apk"
    ));
    assert!(!apk_download_url_allowed(
        "https://github.com/wzy-777/GitNote/releases/download/v0.26.2/GitNote-v0.26.2-android-arm64.apk"
    ));
    assert!(!apk_download_url_allowed(
        "https://github.com/wzy-777/GitNote-Releases/releases/download/v0.26.2/GitNote.exe"
    ));
    assert!(!apk_download_url_allowed(
        "http://github.com/wzy-777/GitNote-Releases/releases/download/v0.26.2/x.apk"
    ));
    assert!(!apk_download_url_allowed(
        "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/other/x.apk"
    ));
}

#[test]
fn allows_only_official_sha256_urls() {
    assert!(sha256_url_allowed(&format!("{APK_URL}.sha256")));
    assert!(sha256_url_allowed(&format!("{GITEE_APK_URL}.sha256")));
    assert!(!sha256_url_allowed(APK_URL));
    assert!(!sha256_url_allowed(
        "https://github.com/other/repo/releases/download/v1/x.apk.sha256"
    ));
}

#[test]
fn desktop_assets_allow_official_paths_only() {
    assert!(desktop_asset_url_allowed(DESKTOP_EXE_URL));
    assert!(desktop_asset_url_allowed(
        "https://github.com/wzy-777/GitNote-Releases/releases/download/v0.26.2/GitNote_aarch64.app.tar.gz"
    ));
    assert!(desktop_asset_url_allowed(
        "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/v0.26.2/GitNote_0.26.2_amd64.AppImage"
    ));
    assert!(desktop_asset_url_allowed(GITEE_ATTACH_API_URL));
    assert!(!desktop_asset_url_allowed(
        "https://github.com/wzy-777/GitNote-Releases/releases/download/"
    ));
    assert!(!desktop_asset_url_allowed(
        "https://evil.example.com/GitNote_0.26.2_x64-setup.exe"
    ));
    assert!(!desktop_asset_url_allowed(
        "http://github.com/wzy-777/GitNote-Releases/releases/download/v1/x.exe"
    ));
}

#[test]
fn rejects_traversal_and_ambiguous_urls() {
    let traversal = "https://github.com/wzy-777/GitNote-Releases/releases/download/../../../../attacker/repo/releases/download/v1/evil.apk";
    assert!(!apk_download_url_allowed(traversal));
    assert!(!sha256_url_allowed(&format!("{traversal}.sha256")));
    assert!(!desktop_asset_url_allowed(&traversal.replace(".apk", ".exe")));
    assert!(!apk_download_url_allowed(
        "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/../../../attacker/x.apk"
    ));
    let ambiguous = [
        "https://github.com/wzy-777/GitNote-Releases/releases/download/%2e%2e/%2e%2e/evil.apk",
        "https://github.com/wzy-777/GitNote-Releases/releases/download/a%2fb/evil.apk",
        "https://github.com/wzy-777/GitNote-Releases/releases/download/a%5cb/evil.apk",
        "https://github.com/wzy-777/GitNote-Releases/releases/download/a\\..\\evil.apk",
        "https://github.com/wzy-777/GitNote-Releases/releases/download//evil.apk",
        "https://evil@github.com/wzy-777/GitNote-Releases/releases/download/v1/evil.apk",
        "https://github.com:8443/wzy-777/GitNote-Releases/releases/download/v1/evil.apk",
    ];
    for raw in ambiguous {
        assert!(!apk_download_url_allowed(raw), "应拒绝: {raw}");
    }
    assert_eq!(
        normalize_apk_url(&format!("{APK_URL}#frag")).unwrap(),
        APK_URL,
        "规范化结果去除 fragment 并保持官方地址"
    );
}

#[test]
fn validates_version_before_building_file_names() {
    assert!(validate_version("0.27.0").is_ok());
    assert!(validate_version("1.0-beta.2").is_ok());
    for bad in ["../evil", "1.0/x", "1.0\\x", "1 0", "1.0;rm", ""] {
        assert!(
            matches!(validate_version(bad), Err(AppError::UpdateDownload(_))),
            "非法版本号应被拒绝: {bad:?}"
        );
    }
}

#[test]
fn parses_content_range_forms() {
    assert_eq!(
        parse_content_range("bytes 100-199/1000"),
        Some(ContentRange {
            start: 100,
            end: 199,
            total: Some(1000)
        })
    );
    assert_eq!(
        parse_content_range("Bytes 0-0/*"),
        Some(ContentRange {
            start: 0,
            end: 0,
            total: None
        })
    );
    assert_eq!(parse_content_range("bytes 5-4/10"), None, "结束小于起点非法");
    assert_eq!(parse_content_range("bytes 0-10/10"), None, "结束越界非法");
    assert_eq!(parse_content_range("bytes */10"), None, "416 格式不属于 ContentRange");
    assert_eq!(parse_content_range("items 0-1/2"), None);
    assert_eq!(parse_content_range(""), None);
}

#[test]
fn parses_unsatisfied_range_total() {
    assert_eq!(parse_unsatisfied_total("bytes */1000"), Some(1000));
    assert_eq!(parse_unsatisfied_total("bytes */0"), None);
    assert_eq!(parse_unsatisfied_total("bytes 0-1/1000"), None);
    assert_eq!(parse_unsatisfied_total("bad"), None);
}

#[test]
fn plans_resume_by_status_and_range() {
    assert_eq!(
        plan_resume(206, 100, Some("bytes 100-199/1000"), Some(100)),
        ResumePlan::Append { total: Some(1000) }
    );
    assert_eq!(
        plan_resume(206, 100, Some("bytes 100-199/*"), Some(100)),
        ResumePlan::Append { total: Some(200) }
    );
    assert_eq!(
        plan_resume(206, 100, Some("bytes 0-99/1000"), Some(900)),
        ResumePlan::Invalid,
        "起点对不上不能追加"
    );
    assert_eq!(
        plan_resume(206, 100, None, Some(900)),
        ResumePlan::Invalid
    );
    assert_eq!(
        plan_resume(200, 100, None, Some(1000)),
        ResumePlan::Restart { total: Some(1000) },
        "服务端忽略 Range 时从头覆盖"
    );
    assert_eq!(
        plan_resume(416, 1000, Some("bytes */1000"), None),
        ResumePlan::AlreadyComplete
    );
    assert_eq!(
        plan_resume(416, 900, Some("bytes */1000"), None),
        ResumePlan::Invalid,
        "416 对不上时只能删分片重新请求，不能把错误响应体当安装包写入"
    );
    assert_eq!(
        plan_resume(416, 900, None, None),
        ResumePlan::Invalid
    );
    assert_eq!(
        plan_resume(500, 100, None, None),
        ResumePlan::Invalid
    );
}

#[test]
fn classifies_stream_end_by_total() {
    assert_eq!(classify_stream_end(10, Some(10)), StreamEnd::Complete);
    assert_eq!(classify_stream_end(10, None), StreamEnd::Complete);
    assert_eq!(classify_stream_end(9, Some(10)), StreamEnd::Incomplete);
    assert_eq!(classify_stream_end(11, Some(10)), StreamEnd::Oversized);
}

#[test]
fn throttles_progress_reports() {
    assert_eq!(percent_of(0, 100), Some(0));
    assert_eq!(percent_of(50, 100), Some(50));
    assert_eq!(percent_of(150, 100), Some(100));
    assert_eq!(percent_of(10, 0), None);

    let mut tracker = ProgressTracker::new(Some(1000));
    let first = tracker.observe(100).unwrap();
    assert_eq!((first.received_bytes, first.percent), (100, Some(10)));
    assert!(tracker.observe(104).is_none(), "同百分比不重复上报");
    let next = tracker.observe(200).unwrap();
    assert_eq!((next.received_bytes, next.percent), (200, Some(20)));

    let mut unknown = ProgressTracker::new(None);
    assert!(unknown.observe(0).is_some());
    assert!(unknown.observe(1024).is_none());
    assert!(unknown.observe(UNKNOWN_TOTAL_REPORT_STEP).is_some());
    assert_eq!(unknown.total(), None);
}
