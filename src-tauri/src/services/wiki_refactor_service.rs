//! 笔记改名/移动后的全库双链引用改写（Markdown 与富文本 `.gitnote`）。

use std::collections::BTreeSet;
use std::path::Path;

use serde_json::Value;

use crate::domain::error::AppError;
use crate::domain::note::NoteKind;
use crate::repositories::file_storage;
use crate::services::note_content;
use crate::services::wiki_mention_mask::mask_markdown_preserving_links;

/// 重写全库中指向旧名称的双链目标，返回更新处数。保留 #标题、|显示文本与表格转义。
pub fn rewrite_references(
    root: &Path,
    old_names: &[String],
    new_name: &str,
) -> Result<usize, AppError> {
    let new_name = new_name.trim();
    if new_name.is_empty() || new_name.contains(['#', '|', '[', ']', '\n', '\r']) {
        return Err(AppError::InvalidPath("新的双链名称无效".into()));
    }
    let old_set: BTreeSet<String> = old_names
        .iter()
        .map(|name| name.trim().trim_end_matches('\\').trim().to_lowercase())
        .filter(|name| !name.is_empty())
        .collect();
    if old_set.is_empty() {
        return Ok(0);
    }
    let mut total = 0usize;
    for file in file_storage::collect_note_files(root)? {
        let Ok(read) = note_content::read_file(root, &file) else {
            continue;
        };
        let Some(content) = read.text else {
            continue;
        };
        let kind = NoteKind::of_path(&file).unwrap_or(NoteKind::Markdown);
        let (next, count) = match kind {
            NoteKind::Markdown => rewrite_markdown(&content, &old_set, new_name),
            NoteKind::RichText => rewrite_rich_text(&content, &old_set, new_name)?,
        };
        if count == 0 {
            continue;
        }
        let Ok(rel) = file.strip_prefix(root) else {
            continue;
        };
        let rel = crate::domain::path::to_slash(rel);
        note_content::write_text(root, &rel, &next)?;
        total += count;
    }
    Ok(total)
}

fn rewrite_markdown(content: &str, old_set: &BTreeSet<String>, new_name: &str) -> (String, usize) {
    let masked = mask_markdown_preserving_links(content);
    let bytes = content.as_bytes();
    let mut replacements: Vec<(usize, usize, String)> = Vec::new();
    let mut i = 0usize;
    while i + 1 < bytes.len() {
        if masked.get(i) == Some(&b'[')
            && masked.get(i + 1) == Some(&b'[')
            && !is_escaped(bytes, i)
        {
            if let Some(close) = find_close(&masked, i + 2) {
                let raw = &content[i + 2..close];
                if !raw.is_empty() && !raw.contains(['[', ']', '\n', '\r']) {
                    if let Some(rewritten) = rewrite_inner(raw, old_set, new_name) {
                        replacements.push((i, close + 2, rewritten));
                    }
                }
                i = close + 2;
                continue;
            }
        }
        i += 1;
    }
    let count = replacements.len();
    if count == 0 {
        return (content.to_string(), 0);
    }
    let mut out = String::with_capacity(content.len() + count * 8);
    let mut cursor = 0usize;
    for (start, end, replacement) in replacements {
        out.push_str(&content[cursor..start]);
        out.push_str(&replacement);
        cursor = end;
    }
    out.push_str(&content[cursor..]);
    (out, count)
}

fn rewrite_rich_text(
    content: &str,
    old_set: &BTreeSet<String>,
    new_name: &str,
) -> Result<(String, usize), AppError> {
    let Ok(mut value) = serde_json::from_str::<Value>(content) else {
        return Ok((content.to_string(), 0));
    };
    let mut count = 0usize;
    walk_json(&mut value, false, old_set, new_name, &mut count);
    if count == 0 {
        return Ok((content.to_string(), 0));
    }
    let next = serde_json::to_string(&value).map_err(|error| AppError::Io(error.to_string()))?;
    Ok((next, count))
}

fn walk_json(
    node: &mut Value,
    in_code: bool,
    old_set: &BTreeSet<String>,
    new_name: &str,
    count: &mut usize,
) {
    match node {
        Value::Array(items) => {
            for item in items {
                walk_json(item, in_code, old_set, new_name, count);
            }
        }
        Value::Object(map) => {
            let node_type = map.get("type").and_then(Value::as_str).unwrap_or("");
            let in_code = in_code || node_type == "codeBlock";
            if node_type == "text" && !in_code {
                let skipped = has_skipped_mark(map);
                if !skipped {
                    if let Some(text) = map.get("text").and_then(Value::as_str).map(str::to_string) {
                        let (next, hits) = rewrite_text(&text, old_set, new_name);
                        if hits > 0 {
                            map.insert("text".to_string(), Value::String(next.clone()));
                            sync_wikilink_marks(map, &next);
                            *count += hits;
                        }
                    }
                }
            }
            if let Some(content) = map.get_mut("content") {
                walk_json(content, in_code, old_set, new_name, count);
            }
        }
        _ => {}
    }
}

fn has_skipped_mark(map: &serde_json::Map<String, Value>) -> bool {
    map.get("marks").and_then(Value::as_array).is_some_and(|marks| {
        marks.iter().any(|mark| {
            matches!(
                mark.get("type").and_then(Value::as_str),
                Some("code" | "link" | "tag")
            )
        })
    })
}

fn sync_wikilink_marks(map: &mut serde_json::Map<String, Value>, text: &str) {
    let Some(marks) = map.get_mut("marks").and_then(Value::as_array_mut) else {
        return;
    };
    for mark in marks {
        if mark.get("type").and_then(Value::as_str) != Some("wikiLink") {
            continue;
        }
        let Some(open) = text.find("[[") else {
            continue;
        };
        let Some(rel_close) = text[open + 2..].find("]]") else {
            continue;
        };
        let inner = &text[open + 2..open + 2 + rel_close];
        let (target, alias) = wikilink_attrs(inner);
        let attrs = mark
            .as_object_mut()
            .map(|object| {
                object
                    .entry("attrs".to_string())
                    .or_insert_with(|| Value::Object(serde_json::Map::new()))
            });
        if let Some(Value::Object(attrs)) = attrs {
            attrs.insert("target".to_string(), Value::String(target));
            attrs.insert(
                "alias".to_string(),
                alias.map_or(Value::Null, Value::String),
            );
        }
    }
}

/// 与前端 markSync 保持同一口径：target 保留 `#标题`，仅去掉表格转义的反斜杠；
/// alias 为第一个 `|` 之后的可选显示文本。
fn wikilink_attrs(inner: &str) -> (String, Option<String>) {
    let (target_part, alias_part) = match inner.split_once('|') {
        Some((target, alias)) => (target, Some(alias)),
        None => (inner, None),
    };
    let target = target_part.trim().trim_end_matches('\\').trim().to_string();
    let alias = alias_part
        .map(str::trim)
        .map(|value| value.trim_end_matches('\\').trim())
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    (target, alias)
}

fn rewrite_text(text: &str, old_set: &BTreeSet<String>, new_name: &str) -> (String, usize) {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut cursor = 0usize;
    let mut count = 0usize;
    let mut i = 0usize;
    while i + 1 < bytes.len() {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' && !is_escaped(bytes, i) {
            if let Some(close) = find_close(bytes, i + 2) {
                let raw = &text[i + 2..close];
                if !raw.is_empty() && !raw.contains(['[', ']', '\n', '\r']) {
                    if let Some(rewritten) = rewrite_inner(raw, old_set, new_name) {
                        out.push_str(&text[cursor..i]);
                        out.push_str(&rewritten);
                        cursor = close + 2;
                        count += 1;
                        i = close + 2;
                        continue;
                    }
                }
                i = close + 2;
                continue;
            }
        }
        i += 1;
    }
    if count == 0 {
        return (text.to_string(), 0);
    }
    out.push_str(&text[cursor..]);
    (out, count)
}

fn rewrite_inner(raw: &str, old_set: &BTreeSet<String>, new_name: &str) -> Option<String> {
    let pipe = raw.find('|').unwrap_or(raw.len());
    let before_pipe = &raw[..pipe];
    let hash = before_pipe.find('#').unwrap_or(before_pipe.len());
    let note = before_pipe[..hash].trim().trim_end_matches('\\').trim();
    if !old_set.contains(&note.to_lowercase()) {
        return None;
    }
    let mut next = String::with_capacity(new_name.len() + raw.len());
    next.push_str("[[");
    next.push_str(new_name);
    if hash < before_pipe.len() {
        next.push_str(&before_pipe[hash..]);
    } else if before_pipe.ends_with('\\') {
        next.push('\\');
    }
    next.push_str(&raw[pipe..]);
    next.push_str("]]");
    Some(next)
}

fn is_escaped(bytes: &[u8], index: usize) -> bool {
    let mut count = 0usize;
    let mut i = index;
    while i > 0 && bytes[i - 1] == b'\\' {
        count += 1;
        i -= 1;
    }
    count % 2 == 1
}

fn find_close(bytes: &[u8], from: usize) -> Option<usize> {
    let mut i = from;
    while i + 1 < bytes.len() {
        if bytes[i] == b']' && bytes[i + 1] == b']' {
            return Some(i);
        }
        if bytes[i] == b'\n' || bytes[i] == b'\r' {
            return None;
        }
        i += 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn rewrites_markdown_links_and_skips_code() {
        let content = "见 [[旧名]]、[[旧名#标题|显示]]、[[旧名\\|表格显示]]\n```\n[[旧名]]\n```\n`[[旧名]]`\n[[无关]]";
        let old: BTreeSet<String> = ["旧名".to_string()].into_iter().collect();
        let (next, count) = rewrite_markdown(content, &old, "新名");
        assert_eq!(count, 3);
        assert!(next.contains("[[新名]]"));
        assert!(next.contains("[[新名#标题|显示]]"));
        assert!(next.contains("[[新名\\|表格显示]]"));
        assert!(next.contains("```\n[[旧名]]\n```"));
        assert!(next.contains("[[无关]]"));
    }

    #[test]
    fn rewrites_rich_text_and_updates_wikilink_attrs() {
        let json = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"看 [[旧名|显示]]","marks":[{"type":"wikiLink","attrs":{"target":"旧名","alias":"显示"}}]}]},{"type":"codeBlock","content":[{"type":"text","text":"[[旧名]]"}]}]}"#;
        let old: BTreeSet<String> = ["旧名".to_string()].into_iter().collect();
        let (next, count) = rewrite_rich_text(json, &old, "新名").unwrap();
        assert_eq!(count, 1);
        let value: Value = serde_json::from_str(&next).unwrap();
        let text_node = &value["content"][0]["content"][0];
        assert_eq!(text_node["text"], "看 [[新名|显示]]");
        assert_eq!(text_node["marks"][0]["attrs"]["target"], "新名");
        assert_eq!(value["content"][1]["content"][0]["text"], "[[旧名]]");
    }

    #[test]
    fn rich_text_sync_preserves_heading_alias_and_table_escape() {
        let json = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"[[旧名#标题\\|显示]]","marks":[{"type":"wikiLink","attrs":{"target":"旧名#标题","alias":"显示"}}]}]}]}"#;
        let old: BTreeSet<String> = ["旧名".to_string()].into_iter().collect();
        let (next, count) = rewrite_rich_text(json, &old, "新名").unwrap();
        assert_eq!(count, 1);
        let value: Value = serde_json::from_str(&next).unwrap();
        let node = &value["content"][0]["content"][0];
        assert_eq!(node["text"], "[[新名#标题\\|显示]]");
        assert_eq!(node["marks"][0]["attrs"]["target"], "新名#标题");
        assert_eq!(node["marks"][0]["attrs"]["alias"], "显示");
    }

    #[test]
    fn rewrite_references_updates_matching_files_only() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::write(root.join("a.md"), "[[Old]] and [[Other]]").unwrap();
        fs::write(root.join("b.md"), "nothing").unwrap();
        let count = rewrite_references(root, &["Old".into(), "old".into()], "New").unwrap();
        assert_eq!(count, 1);
        assert_eq!(fs::read_to_string(root.join("a.md")).unwrap(), "[[New]] and [[Other]]");
        assert_eq!(fs::read_to_string(root.join("b.md")).unwrap(), "nothing");
        assert!(rewrite_references(root, &["Old".into()], "bad|name").is_err());
        assert_eq!(rewrite_references(root, &[], "New").unwrap(), 0);
    }
}
