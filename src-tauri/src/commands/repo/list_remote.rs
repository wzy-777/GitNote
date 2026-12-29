use tauri::AppHandle;

use crate::commands::blocking;
use crate::domain::dto::RemoteRepoDto;
use crate::domain::error::AppErrorDto;
use crate::services::{auth_service, hosting};

/// Controller：读取指定托管平台账号下可添加的仓库列表（只读，不克隆）。
/// 凭证取自对应平台保存的令牌；认证类失败补上平台 id，前端据此引导登录。
#[tauri::command]
pub async fn list_remote_repos(
    app: AppHandle,
    provider: String,
) -> Result<Vec<RemoteRepoDto>, AppErrorDto> {
    let provider = auth_service::parse_provider(&provider).map_err(AppErrorDto::from)?;
    let cred = auth_service::credential_for_provider(&app, provider)
        .map_err(|err| AppErrorDto::from(err).with_auth_provider(provider.id()))?;
    blocking::run(move || hosting::list_repos(provider, &cred.token))
        .await
        .map_err(|err| AppErrorDto::from(err).with_auth_provider(provider.id()))
}
