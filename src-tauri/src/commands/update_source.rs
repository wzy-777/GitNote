//! 桌面端更新源选择：从公开分发仓库（GitHub / Gitee）按可达性检查更新。
//! 源码仓库可以保持私有，客户端只匿名访问公开分发仓库的 manifest。

use serde::Serialize;
use tauri::Webview;

use crate::domain::error::{AppError, AppErrorDto};

pub const GITHUB_ENDPOINT: &str =
    "https://github.com/wzy-777/GitNote-Releases/releases/latest/download/latest.json";
pub const GITEE_ENDPOINT: &str =
    "https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/raw/latest.json";

#[cfg(desktop)]
use std::time::Duration;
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

/// 返回按顺序尝试的更新源：auto 为 GitHub 优先、失败/超时回退 Gitee。
fn update_sources(source: Option<&str>) -> Result<Vec<UpdateSource>, AppError> {
    match source {
        None | Some("auto") => Ok(vec![UpdateSource::Github, UpdateSource::Gitee]),
        Some("github") => Ok(vec![UpdateSource::Github]),
        Some("gitee") => Ok(vec![UpdateSource::Gitee]),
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

/// Controller：按指定更新源检查桌面端更新；`auto` 先 GitHub 后 Gitee。
#[tauri::command]
pub async fn check_desktop_update(
    webview: Webview,
    source: Option<String>,
) -> Result<Option<DesktopUpdateMetadata>, AppErrorDto> {
    let sources = update_sources(source.as_deref()).map_err(AppErrorDto::from)?;

    #[cfg(desktop)]
    {
        let mut last_error = None;
        for candidate in sources {
            match check_one_source(&webview, candidate).await {
                Ok(result) => return Ok(result),
                Err(err) => last_error = Some(err),
            }
        }
        Err(AppErrorDto::from(last_error.unwrap_or_else(|| {
            AppError::UpdateDownload("没有可用的更新源".into())
        })))
    }

    #[cfg(not(desktop))]
    {
        let _ = (&webview, sources);
        Err(AppErrorDto::from(AppError::UpdateInstall(
            "桌面端更新仅在桌面平台可用".into(),
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_tries_github_before_gitee() {
        assert_eq!(
            update_sources(None).unwrap(),
            vec![UpdateSource::Github, UpdateSource::Gitee]
        );
        assert_eq!(
            update_sources(Some("auto")).unwrap(),
            vec![UpdateSource::Github, UpdateSource::Gitee]
        );
    }

    #[test]
    fn explicit_source_only_uses_that_mirror() {
        assert_eq!(
            update_sources(Some("github")).unwrap(),
            vec![UpdateSource::Github]
        );
        assert_eq!(
            update_sources(Some("gitee")).unwrap(),
            vec![UpdateSource::Gitee]
        );
        assert!(matches!(
            update_sources(Some("unknown")),
            Err(AppError::UpdateDownload(_))
        ));
    }

    #[test]
    fn endpoints_are_public_distribution_repos() {
        assert!(GITHUB_ENDPOINT.starts_with("https://github.com/wzy-777/GitNote-Releases/"));
        assert!(GITEE_ENDPOINT
            .starts_with("https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/"));
    }
}
