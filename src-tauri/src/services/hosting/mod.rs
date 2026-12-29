//! 托管平台 REST 客户端：用于凭证校验、建仓与读取账号仓库列表，
//! 数据同步走纯 Git 协议（见 docs/ARCHITECTURE.md §1）。
//!
//! 新增平台 = 在同层增加一个适配文件，并在下面三个入口注册；
//! HTTP 细节与错误映射统一走 `http`，避免各平台各写一套。

mod gitee;
mod github;
mod http;

use serde_json::Value;

use crate::domain::dto::RemoteRepoDto;
use crate::domain::error::AppError;
use crate::domain::hosting::HostingProvider;

/// 校验令牌并返回账号名。
pub fn fetch_login(provider: HostingProvider, token: &str) -> Result<String, AppError> {
    match provider {
        HostingProvider::GitHub => github::fetch_login(token),
        HostingProvider::Gitee => gitee::fetch_login(token),
    }
}

/// 应用内建仓，返回 HTTPS clone URL。
pub fn create_repo(
    provider: HostingProvider,
    token: &str,
    name: &str,
    is_private: bool,
) -> Result<String, AppError> {
    match provider {
        HostingProvider::GitHub => github::create_repo(token, name, is_private),
        HostingProvider::Gitee => gitee::create_repo(token, name, is_private),
    }
}

/// 读取当前账号下可访问的仓库列表（分页由各平台适配处理）。
pub fn list_repos(
    provider: HostingProvider,
    token: &str,
) -> Result<Vec<RemoteRepoDto>, AppError> {
    match provider {
        HostingProvider::GitHub => github::fetch_repos(token),
        HostingProvider::Gitee => gitee::fetch_repos(token),
    }
}

/// 共享解析：把平台仓库 JSON 条目与已推导的克隆地址拼成 DTO。
/// 缺少可识别身份（short name / full_name）的异常条目返回 None，由调用方跳过。
pub(super) fn repo_from_json(
    item: &Value,
    provider: HostingProvider,
    clone_url: String,
) -> Option<RemoteRepoDto> {
    let full_name = non_empty_str(item, "full_name");
    let name = non_empty_str(item, "name")
        .or_else(|| full_name.and_then(|full| full.rsplit('/').next()))
        .filter(|value| !value.is_empty())?;
    let full_name = full_name.unwrap_or(name);
    Some(RemoteRepoDto {
        provider_id: provider.id(),
        full_name: full_name.to_string(),
        name: name.to_string(),
        clone_url,
        description: non_empty_str(item, "description").map(str::to_string),
        is_private: item
            .get("private")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        updated_at: non_empty_str(item, "updated_at").map(str::to_string),
    })
}

pub(super) fn non_empty_str<'a>(item: &'a Value, key: &str) -> Option<&'a str> {
    item.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn repo_from_json_falls_back_to_full_name_when_name_missing() {
        let item = json!({ "full_name": "alice/notes", "private": false });
        let repo = repo_from_json(&item, HostingProvider::GitHub, "https://x/y.git".into())
            .expect("full_name 足够构造仓库条目");
        assert_eq!(repo.name, "notes");
        assert_eq!(repo.full_name, "alice/notes");
        assert_eq!(repo.provider_id, "github");
    }

    #[test]
    fn repo_from_json_requires_identity() {
        let item = json!({ "description": "no name" });
        assert!(repo_from_json(&item, HostingProvider::Gitee, "https://x/y.git".into()).is_none());
    }
}
