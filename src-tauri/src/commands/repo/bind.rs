use std::fs;

use tauri::AppHandle;

use crate::commands::blocking;
use crate::config;
use crate::domain::dto::RepoPathDto;
use crate::domain::error::{AppError, AppErrorDto};
use crate::domain::hosting;
use crate::repositories::git2_backend::Git2Backend;
use crate::services::{auth_service, repo_service};

/// Controller：绑定远端仓库（剥离内嵌凭证 → 探测 → clone 到唯一目录 → 写入注册表）。
/// `activate` 缺省为 true（设为活动仓库）；显式 false 时只注册，用于设置页多选批量添加，
/// 避免连续添加时抢占当前活动仓库（首个仓库仍由注册表自动激活）。
/// 平台由仓库地址推断，凭证取对应平台保存的令牌。
#[tauri::command]
pub async fn bind_repo(
    app: AppHandle,
    repo_url: String,
    activate: Option<bool>,
) -> Result<RepoPathDto, AppErrorDto> {
    let repo_url = repo_service::strip_userinfo(&repo_url);
    // 平台先算一次：既用于取凭证，也用于把认证类失败标上平台，让前端能直接引导登录。
    let provider = hosting::provider_for_url(Some(&repo_url));
    let cred = auth_service::credential_for_provider(&app, provider)
        .map_err(|err| AppErrorDto::from(err).with_auth_provider(provider.id()))?;
    let notes = config::notes_dir(&app)?;
    fs::create_dir_all(&notes)
        .map_err(AppError::from)
        .map_err(AppErrorDto::from)?;
    let name = repo_service::derive_name(&repo_url);
    let dest = repo_service::unique_clone_dir(&notes, &name)?;
    let backend = Git2Backend;
    let url = repo_url.clone();
    let repo_path = blocking::run(move || repo_service::bind_repo(&backend, &url, &dest, &cred))
        .await
        .map_err(|err| AppErrorDto::from(err).with_auth_provider(provider.id()))?;
    let id = config::repos::register(&app, &name, &repo_path, Some(repo_url))?;
    if activate.unwrap_or(true) {
        config::repos::switch_to(&app, &id)?;
    }
    Ok(RepoPathDto { repo_path })
}
