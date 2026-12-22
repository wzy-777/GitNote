use std::path::Path;

use crate::domain::error::AppError;
use crate::domain::note::{extract_title, NoteKind};
use crate::domain::rich_text;
use crate::domain::search::{SearchFilters, SearchResult};
use crate::repositories::file_storage;
use crate::services::note_content;
use crate::services::wiki_frontmatter;
use crate::services::{wiki_parser, wiki_service};

const MAX_RESULTS: usize = 30;
const MAX_QUERY_CHARS: usize = 100;
const SNIPPET_MAX_CHARS: usize = 80;

/// 用例：全文搜索笔记（保持旧签名；无结构化过滤）。
pub fn search_notes(repo_path: &Path, query: &str) -> Result<Vec<SearchResult>, AppError> {
    search_notes_filtered(repo_path, query, &SearchFilters::default())
}

/// 用例：全文搜索（支持 `tag:xxx` 语法与类型/目录/标签过滤；先过滤再截断）。
pub fn search_notes_filtered(
    repo_path: &Path,
    query: &str,
    filters: &SearchFilters,
) -> Result<Vec<SearchResult>, AppError> {
    let trimmed = query.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_QUERY_CHARS {
        return Ok(Vec::new());
    }
    let parsed = parse_query(trimmed);
    let mut tag_filters = parsed.tags;
    for tag in &filters.tags {
        let normalized = normalize_tag(tag);
        if !normalized.is_empty() && !tag_filters.contains(&normalized) {
            tag_filters.push(normalized);
        }
    }
    let text_query = parsed.text;
    let kind_filter = parse_kind(filters.kind.as_deref());
    let directory = normalize_directory(filters.directory.as_deref());
    let mut results = Vec::new();
    for file in file_storage::collect_note_files(repo_path)? {
        let Ok(read) = note_content::read_file(repo_path, &file) else {
            continue;
        };
        let Some(content) = read.text else {
            continue;
        };
        let Ok(rel) = file.strip_prefix(repo_path) else {
            continue;
        };
        let path = crate::domain::path::to_slash(rel);
        let kind = NoteKind::of_path(&file).unwrap_or(NoteKind::Markdown);
        if kind_filter.is_some_and(|expected| expected != kind) {
            continue;
        }
        if !directory.is_empty() && !in_directory(&path, &directory) {
            continue;
        }
        let tags = note_tags(kind, &content);
        if !tag_filters.iter().all(|tag| tags.iter().any(|note_tag| tag_matches(note_tag, tag))) {
            continue;
        }
        let fallback = file
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let title = match kind {
            NoteKind::Markdown => extract_title(&content, &fallback),
            NoteKind::RichText => rich_text::extract_title(&content).unwrap_or(fallback),
        };
        let matched = if text_query.is_empty() {
            Some((title.clone(), 1))
        } else {
            match kind {
                NoteKind::Markdown => {
                    let (body, offset) = wiki_frontmatter::body_and_line_offset(&content);
                    match_body(&path, &title, body, offset, &text_query)
                }
                NoteKind::RichText => {
                    let body = rich_text::plain_text(&content);
                    match_body(&path, &title, &body, 0, &text_query)
                }
            }
        };
        let Some((snippet, line)) = matched else {
            continue;
        };
        results.push(SearchResult {
            path,
            title,
            snippet,
            line,
            updated_at: file_storage::mtime_secs(&file),
            tags,
        });
    }
    sort_by_title_then_path(&mut results, &text_query);
    results.truncate(MAX_RESULTS);
    Ok(results)
}

struct ParsedQuery {
    text: String,
    tags: Vec<String>,
}

fn parse_query(query: &str) -> ParsedQuery {
    let mut words = Vec::new();
    let mut tags = Vec::new();
    for token in query.split_whitespace() {
        if let Some(value) = token.strip_prefix("tag:").or_else(|| token.get(..4).filter(|p| p.eq_ignore_ascii_case("tag:")).map(|_| &token[4..])) {
            let tag = normalize_tag(value);
            if !tag.is_empty() && !tags.contains(&tag) {
                tags.push(tag);
            }
        } else {
            words.push(token);
        }
    }
    ParsedQuery { text: words.join(" "), tags }
}

fn normalize_tag(raw: &str) -> String {
    raw.trim().trim_start_matches('#').trim().to_lowercase()
}

fn tag_matches(note_tag: &str, filter: &str) -> bool {
    note_tag == filter || note_tag.starts_with(&format!("{filter}/"))
}

fn parse_kind(raw: Option<&str>) -> Option<NoteKind> {
    match raw?.trim().to_lowercase().as_str() {
        "markdown" | "md" => Some(NoteKind::Markdown),
        "richtext" | "rich_text" | "gitnote" => Some(NoteKind::RichText),
        _ => None,
    }
}

fn normalize_directory(raw: Option<&str>) -> String {
    raw.unwrap_or("")
        .trim()
        .replace('\\', "/")
        .trim_matches('/')
        .to_string()
}

fn in_directory(path: &str, directory: &str) -> bool {
    path == directory || path.strip_prefix(directory).is_some_and(|rest| rest.starts_with('/'))
}

fn note_tags(kind: NoteKind, content: &str) -> Vec<String> {
    match kind {
        NoteKind::Markdown => wiki_parser::extract_frontmatter_tags(content)
            .unwrap_or_else(|| wiki_service::extract_tags(content)),
        NoteKind::RichText => rich_text::extract_tags(content),
    }
}

fn match_body(
    path: &str,
    title: &str,
    body: &str,
    offset_lines: usize,
    query: &str,
) -> Option<(String, u32)> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return None;
    }
    let hay = body.to_lowercase();
    if let Some(pos) = hay.find(&needle) {
        let body_line = 1 + hay[..pos].bytes().filter(|b| *b == b'\n').count() as u32;
        let line = body_line + offset_lines as u32;
        let snippet = line_snippet(body, body_line)?;
        return Some((snippet, line));
    }
    if path.to_lowercase().contains(&needle) || title.to_lowercase().contains(&needle) {
        return Some((title.to_string(), 1));
    }
    None
}

/// 纯函数：在标题、路径与正文中查找首个命中（忽略大小写）。
#[allow(dead_code)]
pub fn match_note(path: &str, title: &str, content: &str, query: &str) -> Option<SearchResult> {
    let (snippet, line) = match_body(path, title, content, 0, query)?;
    Some(SearchResult {
        path: path.to_string(),
        title: title.to_string(),
        snippet,
        line,
        updated_at: 0,
        tags: Vec::new(),
    })
}

/// 提取指定行（1 起）的原文片段，并限制长度。
fn line_snippet(content: &str, line: u32) -> Option<String> {
    let text = content.lines().nth((line - 1) as usize)?.trim();
    if text.chars().count() <= SNIPPET_MAX_CHARS {
        return Some(text.to_string());
    }
    let truncated: String = text.chars().take(SNIPPET_MAX_CHARS - 1).collect();
    Some(format!("{truncated}…"))
}

/// 标题命中的结果排在正文命中之前；同组按路径字母序。
fn sort_by_title_then_path(results: &mut [SearchResult], query: &str) {
    let needle = query.trim().to_lowercase();
    results.sort_by(|a, b| {
        let a_hit = a.title.to_lowercase().contains(&needle);
        let b_hit = b.title.to_lowercase().contains(&needle);
        b_hit.cmp(&a_hit).then_with(|| a.path.cmp(&b.path))
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn setup() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn match_finds_content_case_insensitive() {
        let r = match_note("a.md", "标题", "Body about RustLang.\nSecond line.", "rustlang").unwrap();
        assert_eq!(r.path, "a.md");
        assert_eq!(r.line, 1);
        assert!(r.snippet.contains("RustLang"));
    }

    #[test]
    fn match_reports_line_number() {
        let r = match_note("a.md", "t", "line one\nline two rust\nline three", "rust").unwrap();
        assert_eq!(r.line, 2);
        assert_eq!(r.snippet, "line two rust");
    }

    #[test]
    fn no_match_or_empty_query_returns_none() {
        assert!(match_note("a.md", "t", "body", "absent").is_none());
        assert!(match_note("a.md", "t", "body", "   ").is_none());
    }

    #[test]
    fn match_matches_filename_and_path() {
        let by_name = match_note("daily/新项目初次开发模板.md", "角色设定", "body", "新项目").unwrap();
        assert_eq!(by_name.path, "daily/新项目初次开发模板.md");
        assert_eq!(by_name.line, 1);
        assert_eq!(by_name.snippet, "角色设定");
        let by_dir = match_note("AI/notes.md", "标题", "body", "ai").unwrap();
        assert_eq!(by_dir.path, "AI/notes.md");
    }

    #[test]
    fn snippet_truncates_long_lines() {
        let long = format!("prefix {}", "x".repeat(200));
        let r = match_note("a.md", "t", &long, "prefix").unwrap();
        assert!(r.snippet.chars().count() <= SNIPPET_MAX_CHARS);
        assert!(r.snippet.starts_with("prefix "));
    }

    #[test]
    fn search_sorts_title_matches_first_and_skips_frontmatter_body_hits() {
        let tmp = setup();
        let root = tmp.path();
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join("sub/body.md"), "notes about Rust here").unwrap();
        fs::write(root.join("alpha.md"), "---\ntitle: Rust Guide\n---\ncontent").unwrap();
        fs::write(root.join(".git/hidden.md"), "hidden rust file").unwrap();

        let results = search_notes(root, "rust").unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["alpha.md", "sub/body.md"]);
        assert_eq!(results[0].line, 1);
    }

    #[test]
    fn frontmatter_is_not_matched_as_body_and_line_offset_is_applied() {
        let tmp = setup();
        let root = tmp.path();
        fs::write(root.join("a.md"), "---\ntags: [工作]\nsecretmeta: needle\n---\nfirst\nsecond needle").unwrap();
        let results = search_notes(root, "needle").unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].line, 6);
        assert_eq!(results[0].snippet, "second needle");
        let tag_hits = search_notes(root, "secretmeta").unwrap();
        assert!(tag_hits.is_empty());
    }

    #[test]
    fn search_rejects_empty_and_overlong_query() {
        let tmp = setup();
        let root = tmp.path();
        assert!(search_notes(root, "  ").unwrap().is_empty());
        let long = "a".repeat(MAX_QUERY_CHARS + 1);
        assert!(search_notes(root, &long).unwrap().is_empty());
    }

    #[test]
    fn search_reports_updated_at() {
        let tmp = setup();
        let root = tmp.path();
        fs::write(root.join("x.md"), "unique token abc").unwrap();
        let results = search_notes(root, "abc").unwrap();
        assert!(results[0].updated_at > 0);
    }

    #[test]
    fn search_finds_rich_text_plain_text() {
        let tmp = setup();
        let root = tmp.path();
        fs::write(
            root.join("r.gitnote"),
            r#"{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"富文本标题"}]},{"type":"paragraph","content":[{"type":"text","text":"关于 RustLang 的富文本"}]}]}"#,
        )
        .unwrap();
        let results = search_notes(root, "rustlang").unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "r.gitnote");
        assert!(results[0].snippet.contains("RustLang"));
    }

    #[test]
    fn tag_query_and_filters_apply_before_truncation() {
        let tmp = setup();
        let root = tmp.path();
        for index in 0..35 {
            fs::write(root.join(format!("n{index:02}.md")), format!("---\ntags: [工作]\n---\ncommon body {index}")).unwrap();
        }
        fs::write(root.join("other.md"), "---\ntags: [学习]\n---\ncommon body other").unwrap();
        let results = search_notes(root, "common tag:工作").unwrap();
        assert_eq!(results.len(), MAX_RESULTS);
        assert!(results.iter().all(|r| r.tags.iter().any(|tag| tag == "工作")));
        assert!(results.iter().all(|r| r.path != "other.md"));
        let nested = search_notes_filtered(root, "common", &SearchFilters { kind: Some("richText".into()), ..Default::default() }).unwrap();
        assert!(nested.is_empty());
        let only_tag = search_notes(root, "tag:学习").unwrap();
        assert_eq!(only_tag.len(), 1);
        assert_eq!(only_tag[0].path, "other.md");
        let dir = search_notes_filtered(root, "common", &SearchFilters { directory: Some("sub/".into()), ..Default::default() }).unwrap();
        assert!(dir.is_empty());
    }
}
