//! Gitee（码云）REST 适配：凭证校验与应用内建仓。
//!
//! 与 GitHub 的实测差异：鉴权头是 `Authorization: token <token>`（GitHub 用 `Bearer`），
//! 且仓库对象没有固定的 `clone_url` 字段，因此建仓响应需兼容 `clone_url` / `html_url` /
//! `full_name` 推导 HTTPS 克隆地址。

use serde_json::Value;

use super::http::{self, UA};
use crate::domain::dto::RemoteRepoDto;
use crate::domain::error::AppError;
use crate::domain::hosting::HostingProvider;

const PROVIDER: HostingProvider = HostingProvider::Gitee;
const PAGE_SIZE: usize = 100;
const MAX_PAGES: usize = 10;

/// GET /user：校验 token，200 返回登录名。
pub(super) fn fetch_login(token: &str) -> Result<String, AppError> {
    let mut resp = http::agent()
        .get(&format!("{}/user", PROVIDER.api_base()))
        .header("Authorization", &format!("token {token}"))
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
        .header("Authorization", &format!("token {token}"))
        .header("User-Agent", UA)
        .send_json(serde_json::json!({ "name": name, "private": is_private }))
        .map_err(map)?;
    let body: Value = resp.body_mut().read_json().map_err(map)?;
    clone_url(&body)
}

/// 从建仓响应推导 HTTPS 克隆地址：优先 `clone_url`，否则由 `html_url` 或 `full_name` 拼接。
fn clone_url(body: &Value) -> Result<String, AppError> {
    if let Some(url) = non_empty_str(body, "clone_url") {
        return Ok(url.to_string());
    }
    if let Some(html_url) = non_empty_str(body, "html_url") {
        return Ok(ensure_git_suffix(html_url));
    }
    if let Some(full_name) = non_empty_str(body, "full_name") {
        return Ok(ensure_git_suffix(&format!(
            "https://gitee.com/{}",
            full_name.trim_matches('/')
        )));
    }
    Err(AppError::Repo(format!(
        "{} API 响应缺少仓库地址字段",
        PROVIDER.display_name()
    )))
}

fn non_empty_str<'a>(body: &'a Value, key: &str) -> Option<&'a str> {
    body.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn ensure_git_suffix(url: &str) -> String {
    let trimmed = url.trim_end_matches('/');
    if trimmed.ends_with(".git") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.git")
    }
}

/// GET /user/repos：分页读取账号下的仓库（最多 10 页 / 1000 条）。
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
        "{}/user/repos?per_page={PAGE_SIZE}&page={page}",
        PROVIDER.api_base()
    );
    let mut resp = http::agent()
        .get(&url)
        .header("Authorization", &format!("token {token}"))
        .header("User-Agent", UA)
        .call()
        .map_err(map)?;
    resp.body_mut().read_json().map_err(map)
}

fn parse_repos(items: &[Value]) -> Vec<RemoteRepoDto> {
    items
        .iter()
        .filter_map(|item| {
            let url = clone_url(item).ok()?;
            super::repo_from_json(item, PROVIDER, url)
        })
        .collect()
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
    fn clone_url_prefers_explicit_clone_url() {
        let body = json!({
            "clone_url": "https://gitee.com/u/notes.git",
            "html_url": "https://gitee.com/u/notes",
            "full_name": "u/notes"
        });
        assert_eq!(clone_url(&body).unwrap(), "https://gitee.com/u/notes.git");
    }

    #[test]
    fn clone_url_falls_back_to_html_url() {
        let body = json!({ "html_url": "https://gitee.com/u/notes/" });
        assert_eq!(clone_url(&body).unwrap(), "https://gitee.com/u/notes.git");

        let with_suffix = json!({ "html_url": "https://gitee.com/u/notes.git" });
        assert_eq!(
            clone_url(&with_suffix).unwrap(),
            "https://gitee.com/u/notes.git"
        );
    }

    #[test]
    fn clone_url_falls_back_to_full_name() {
        let body = json!({ "full_name": "u/notes" });
        assert_eq!(clone_url(&body).unwrap(), "https://gitee.com/u/notes.git");
    }

    #[test]
    fn clone_url_reports_missing_fields() {
        let err = clone_url(&json!({})).unwrap_err();
        assert!(err.to_string().contains("Gitee"));
        assert!(err.to_string().contains("仓库地址"));
    }

    #[test]
    fn parse_repos_derives_clone_url_and_skips_malformed() {
        let body = json!([
            {
                "full_name": "u/notes",
                "name": "notes",
                "html_url": "https://gitee.com/u/notes",
                "description": "笔记",
                "private": true
            },
            {
                "full_name": "u/plain",
                "name": "plain",
                "clone_url": "https://gitee.com/u/plain.git"
            },
            { "name": "missing-url" }
        ]);
        let repos = parse_repos(body.as_array().unwrap());
        assert_eq!(repos.len(), 2);
        assert_eq!(repos[0].provider_id, "gitee");
        assert_eq!(repos[0].clone_url, "https://gitee.com/u/notes.git");
        assert!(repos[0].is_private);
        assert_eq!(repos[0].description.as_deref(), Some("笔记"));
        assert_eq!(repos[1].full_name, "u/plain");
        assert!(!repos[1].is_private);
    }
}
