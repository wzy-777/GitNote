//! 桌面端更新源选择：从公开分发仓库（GitHub / Gitee）按可达性与响应速度检查更新。
//! 源码仓库可以保持私有，客户端只匿名访问公开分发仓库的 manifest。

use serde::Serialize;
use tauri::Webview;

use crate::domain::error::{AppError, AppErrorDto};

pub const GITHUB_ENDPOINT: &str =
    "https://github.com/wzy-777/GitNote-Releases/releases/latest/download/latest.json";
// Gitee API v5 的 `raw/latest.json` 端点匿名访问返回 401（登录失效），
// 改用 web raw 端点（302 到 Gitee CDN，匿名可读），读取分发仓库 master 根目录的 latest.json。
pub const GITEE_ENDPOINT: &str =
    "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/raw/master/latest.json";

#[cfg(desktop)]
use std::time::Duration;
#[cfg(desktop)]
use futures_util::future::{select, Either};
#[cfg(desktop)]
use tauri::Manager;
#[cfg(desktop)]
use tauri_plugin_updater::UpdaterExt;

#[cfg(desktop)]
const CHECK_TIMEOUT_SECS: u64 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UpdateSource {
    Github,
    Gitee,
}

impl UpdateSource {
    fn name(self) -> &'static str {
        match self {
            Self::Github => "github",
            Self::Gitee => "gitee",
        }
    }

    fn endpoint(self) -> &'static str {
        match self {
            Self::Github => GITHUB_ENDPOINT,
            Self::Gitee => GITEE_ENDPOINT,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RequestedSource {
    /// 并发请求两个镜像，采用最先响应且成功的那个；失败时回退另一个。
    Auto,
    Only(UpdateSource),
}

fn parse_requested_source(source: Option<&str>) -> Result<RequestedSource, AppError> {
    match source {
        None | Some("auto") => Ok(RequestedSource::Auto),
        Some("github") => Ok(RequestedSource::Only(UpdateSource::Github)),
        Some("gitee") => Ok(RequestedSource::Only(UpdateSource::Gitee)),
        Some(other) => Err(AppError::UpdateDownload(format!("未知更新源: {other}"))),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopUpdateMetadata {
    rid: tauri::ResourceId,
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
    raw_json: serde_json::Value,
    source: String,
}

#[cfg(desktop)]
async fn check_one_source(
    webview: &Webview,
    source: UpdateSource,
) -> Result<Option<DesktopUpdateMetadata>, AppError> {
    let endpoint = source
        .endpoint()
        .parse::<tauri::Url>()
        .map_err(|err| AppError::UpdateDownload(format!("更新源地址无效: {err}")))?;
    let updater = webview
        .updater_builder()
        .timeout(Duration::from_secs(CHECK_TIMEOUT_SECS))
        .endpoints(vec![endpoint])
        .map_err(|err| AppError::UpdateDownload(format!("更新源配置无效: {err}")))?
        .build()
        .map_err(|err| AppError::UpdateDownload(format!("初始化更新检查失败: {err}")))?;

    let update = updater
        .check()
        .await
        .map_err(|err| AppError::UpdateDownload(format!("检查更新失败: {err}")))?;
    let Some(mut update) = update else {
        return Ok(None);
    };
    // 5 秒超时只约束 manifest 检查；下载安装包仍走插件默认超时，避免大文件传输中途被掐断。
    update.timeout = None;

    let date = match update.date {
        Some(date) => Some(
            date.format(&time::format_description::well_known::Rfc3339)
                .map_err(|err| AppError::UpdateDownload(format!("更新日期格式无效: {err}")))?,
        ),
        None => None,
    };
    let metadata = DesktopUpdateMetadata {
        rid: 0,
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        date,
        body: update.body.clone(),
        raw_json: update.raw_json.clone(),
        source: source.name().into(),
    };
    let rid = webview.resources_table().add(update);
    Ok(Some(DesktopUpdateMetadata { rid, ..metadata }))
}

/// 并发检查 GitHub 与 Gitee，最先成功返回的镜像胜出（国内通常命中 Gitee、海外命中 GitHub）；
/// 先完成的镜像失败时继续等待另一个镜像的结果。
#[cfg(desktop)]
async fn check_auto_source(webview: &Webview) -> Result<Option<DesktopUpdateMetadata>, AppError> {
    let mut github = std::pin::pin!(check_one_source(webview, UpdateSource::Github));
    let mut gitee = std::pin::pin!(check_one_source(webview, UpdateSource::Gitee));
    let (result, pending) = match select(github.as_mut(), gitee.as_mut()).await {
        Either::Left((result, pending)) => (result, pending),
        Either::Right((result, pending)) => (result, pending),
    };
    match result {
        Ok(update) => Ok(update),
        Err(first_error) => pending.await.map_err(|_| first_error),
    }
}

/// Controller：按指定更新源检查桌面端更新；`auto` 并发探测 GitHub / Gitee 并用最快响应者。
/// 不在检查命令里清理分片：镜像回退探测（可能返回无更新或旧版本）不能删掉待续传目标的分片。
#[tauri::command]
pub async fn check_desktop_update(
    webview: Webview,
    source: Option<String>,
) -> Result<Option<DesktopUpdateMetadata>, AppErrorDto> {
    let requested = parse_requested_source(source.as_deref()).map_err(AppErrorDto::from)?;

    #[cfg(desktop)]
    {
        match requested {
            RequestedSource::Auto => check_auto_source(&webview).await,
            RequestedSource::Only(only) => check_one_source(&webview, only).await,
        }
        .map_err(AppErrorDto::from)
    }

    #[cfg(not(desktop))]
    {
        let _ = (&webview, requested);
        Err(AppErrorDto::from(AppError::UpdateInstall(
            "桌面端更新仅在桌面平台可用".into(),
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_requests_concurrent_probe() {
        assert_eq!(parse_requested_source(None).unwrap(), RequestedSource::Auto);
        assert_eq!(
            parse_requested_source(Some("auto")).unwrap(),
            RequestedSource::Auto
        );
    }

    #[test]
    fn explicit_source_only_uses_that_mirror() {
        assert_eq!(
            parse_requested_source(Some("github")).unwrap(),
            RequestedSource::Only(UpdateSource::Github)
        );
        assert_eq!(
            parse_requested_source(Some("gitee")).unwrap(),
            RequestedSource::Only(UpdateSource::Gitee)
        );
        assert!(matches!(
            parse_requested_source(Some("unknown")),
            Err(AppError::UpdateDownload(_))
        ));
    }

    #[test]
    fn endpoints_are_public_distribution_repos() {
        assert!(GITHUB_ENDPOINT.starts_with("https://github.com/wzy-777/GitNote-Releases/"));
        assert_eq!(
            GITEE_ENDPOINT,
            "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/raw/master/latest.json"
        );
        // Gitee API v5 raw 端点匿名访问返回 401，不能作为桌面端清单地址。
        assert!(!GITEE_ENDPOINT.contains("/api/v5/"));
    }
}
