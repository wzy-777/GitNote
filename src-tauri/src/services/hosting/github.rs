//! GitHub REST 适配（原 services/github_api.rs 的实现迁入）。

use serde_json::Value;

use super::http::{self, UA};
use crate::domain::dto::RemoteRepoDto;
use crate::domain::error::AppError;
use crate::domain::hosting::HostingProvider;

const PROVIDER: HostingProvider = HostingProvider::GitHub;
const PAGE_SIZE: usize = 100;
const MAX_PAGES: usize = 10;

/// GET /user：校验 token，200 返回登录名。
pub(super) fn fetch_login(token: &str) -> Result<String, AppError> {
    let mut resp = http::agent()
        .get(&format!("{}/user", PROVIDER.api_base()))
        .header("Authorization", &format!("Bearer {token}"))
        .header("User-Agent", UA)
        .call()
        .map_err(map)?;
    let body: Value = resp.body_mut().read_json().map_err(map)?;
    http::json_str(&body, "login", PROVIDER)
}

/// POST /user/repos：创建仓库，返回其 HTTPS clone URL。
pub(super) fn create_repo(token: &str, name: &str, is_private: bool) -> Result<String, AppError> {
    let mut resp = http::agent()
        .post(&format!("{}/user/repos", PROVIDER.api_base()))
        .header("Authorization", &format!("Bearer {token}"))
        .header("User-Agent", UA)
        .send_json(serde_json::json!({ "name": name, "private": is_private }))
        .map_err(map)?;
    let body: Value = resp.body_mut().read_json().map_err(map)?;
    http::json_str(&body, "clone_url", PROVIDER)
}

/// GET /user/repos：分页读取账号可见仓库（最多 10 页 / 1000 条）。
pub(super) fn fetch_repos(token: &str) -> Result<Vec<RemoteRepoDto>, AppError> {
    let mut repos = Vec::new();
    for page in 1..=MAX_PAGES {
        let body = fetch_page(token, page)?;
        let items = body.as_array().ok_or_else(format_error)?;
        repos.extend(parse_repos(items));
        if items.len() < PAGE_SIZE {
            break;
        }
    }
    Ok(repos)
}

fn fetch_page(token: &str, page: usize) -> Result<Value, AppError> {
    let url = format!(
        "{}/user/repos?per_page={PAGE_SIZE}&page={page}&sort=updated&affiliation=owner,collaborator,organization_member",
        PROVIDER.api_base()
    );
    let mut resp = http::agent()
        .get(&url)
        .header("Authorization", &format!("Bearer {token}"))
        .header("User-Agent", UA)
        .call()
        .map_err(map)?;
    resp.body_mut().read_json().map_err(map)
}

fn parse_repos(items: &[Value]) -> Vec<RemoteRepoDto> {
    items.iter().filter_map(parse_one).collect()
}

fn parse_one(item: &Value) -> Option<RemoteRepoDto> {
    let clone_url = super::non_empty_str(item, "clone_url")?;
    super::repo_from_json(item, PROVIDER, clone_url.to_string())
}

fn format_error() -> AppError {
    AppError::Repo(format!("{} API 响应格式异常", PROVIDER.display_name()))
}

fn map(err: ureq::Error) -> AppError {
    http::map_http(err, PROVIDER)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parse_repos_maps_fields_and_skips_malformed() {
        let body = json!([
            {
                "full_name": "alice/notes",
                "name": "notes",
                "clone_url": "https://github.com/alice/notes.git",
                "description": "笔记",
                "private": true,
                "updated_at": "2026-12-01T00:00:00Z"
            },
            {
                "full_name": "alice/minimal",
                "name": "minimal",
                "clone_url": "https://github.com/alice/minimal.git",
                "description": null,
                "private": false
            },
            { "name": "broken" },
            "not-an-object"
        ]);
        let repos = parse_repos(body.as_array().unwrap());
        assert_eq!(repos.len(), 2);
        assert_eq!(repos[0].provider_id, "github");
        assert_eq!(repos[0].full_name, "alice/notes");
        assert_eq!(repos[0].clone_url, "https://github.com/alice/notes.git");
        assert!(repos[0].is_private);
        assert_eq!(repos[0].description.as_deref(), Some("笔记"));
        assert_eq!(repos[0].updated_at.as_deref(), Some("2026-12-01T00:00:00Z"));
        assert_eq!(repos[1].description, None);
        assert_eq!(repos[1].updated_at, None);
    }
}
