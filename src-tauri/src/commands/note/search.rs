use tauri::AppHandle;

use crate::commands::blocking;
use crate::config;
use crate::domain::error::AppErrorDto;
use crate::domain::search::{SearchFilters, SearchResult};
use crate::services::search_service;

/// Controller：全文搜索笔记（标题 + 正文，忽略大小写；支持 tag: 语法与类型/目录/标签过滤）。
#[tauri::command]
pub async fn search_notes(
    app: AppHandle,
    query: String,
    kind: Option<String>,
    directory: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<Vec<SearchResult>, AppErrorDto> {
    let root = config::require_repo_path(&app)?;
    let filters = SearchFilters {
        kind,
        directory,
        tags: tags.unwrap_or_default(),
    };
    blocking::run(move || search_service::search_notes_filtered(&root, &query, &filters))
        .await
        .map_err(AppErrorDto::from)
}
