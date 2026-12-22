use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap};

use regex::RegexBuilder;
use serde_json::{json, Value};

use crate::domain::error::AppError;
use crate::services::wiki_mention_mask::{mask_inline, mask_markdown};

pub const PER_SOURCE_LIMIT: usize = 100;

#[derive(Debug, Clone)]
pub struct MentionHit {
    pub term: String,
    pub occurrence: usize,
    pub line: usize,
    pub snippet: String,
    pub start: usize,
    pub end: usize,
    /// Some(path) 表示 TipTap JSON 文本节点；None 表示 Markdown 原始字节区间。
    pub node_path: Option<Vec<usize>>,
}

#[allow(dead_code)]
pub fn scan_markdown(content: &str, terms: &[String]) -> Vec<MentionHit> {
    scan_markdown_with_limit(content, terms, PER_SOURCE_LIMIT)
}

pub fn scan_markdown_with_limit(content: &str, terms: &[String], limit: usize) -> Vec<MentionHit> {
    let masked = mask_markdown(content);
    scan_text(content, &masked, terms, None, None, limit)
}

#[allow(dead_code)]
pub fn scan_rich_text(content: &str, terms: &[String]) -> Result<Vec<MentionHit>, AppError> {
    scan_rich_text_with_limit(content, terms, PER_SOURCE_LIMIT)
}

pub fn scan_rich_text_with_limit(
    content: &str,
    terms: &[String],
    limit: usize,
) -> Result<Vec<MentionHit>, AppError> {
    let value: Value = serde_json::from_str(content)
        .map_err(|_| AppError::WikiConflict("富文本内容无法解析".into()))?;
    let mut nodes = Vec::new();
    collect_text_nodes(&value, &mut Vec::new(), false, 0, &mut nodes);
    let mut hits = Vec::new();
    for (path, text, line) in nodes {
        if hits.len() >= limit {
            break;
        }
        let masked = mask_inline(&text);
        let remaining = limit.saturating_sub(hits.len());
        hits.extend(scan_text(&text, &masked, terms, Some(path), Some(line), remaining));
    }
    assign_occurrences(&mut hits);
    hits.truncate(limit);
    Ok(hits)
}

pub fn replace_markdown(content: &str, hits: &[MentionHit], replacement: &str) -> String {
    let mut ranges: Vec<(usize, usize)> = hits
        .iter()
        .filter(|hit| hit.node_path.is_none())
        .map(|hit| (hit.start, hit.end))
        .collect();
    ranges.sort_by(|a, b| b.0.cmp(&a.0));
    let mut out = content.to_string();
    for (start, end) in ranges {
        out.replace_range(start..end, replacement);
    }
    out
}

pub fn replace_rich_text(
    content: &str,
    hits: &[MentionHit],
    replacement: &str,
) -> Result<String, AppError> {
    let (target, alias) = link_parts(replacement);
    let mut value: Value = serde_json::from_str(content)
        .map_err(|_| AppError::WikiConflict("富文本内容无法解析".into()))?;
    let mut grouped: BTreeMap<Vec<usize>, Vec<&MentionHit>> = BTreeMap::new();
    for hit in hits {
        let Some(path) = hit.node_path.as_ref() else {
            continue;
        };
        grouped.entry(path.clone()).or_default().push(hit);
    }
    let mut edits: BTreeMap<Vec<usize>, Vec<(usize, Vec<Value>)>> = BTreeMap::new();
    for (path, mut node_hits) in grouped {
        if path.is_empty() {
            continue;
        }
        node_hits.sort_by_key(|hit| hit.start);
        let Some(node) = node_at(&value, &path) else {
            return Err(AppError::WikiConflict("富文本提及位置已变化".into()));
        };
        let Some(original) = node.get("text").and_then(Value::as_str) else {
            return Err(AppError::WikiConflict("富文本提及位置已变化".into()));
        };
        let marks = node.get("marks").and_then(Value::as_array).cloned().unwrap_or_default();
        let nodes = split_node(original, &marks, &node_hits, replacement, &target, alias.as_deref())?;
        let parent_path = path[..path.len() - 1].to_vec();
        let index = *path.last().unwrap_or(&0);
        edits.entry(parent_path).or_default().push((index, nodes));
    }
    for (parent_path, mut parent_edits) in edits {
        parent_edits.sort_by(|a, b| b.0.cmp(&a.0));
        let Some(parent) = parent_content_mut(&mut value, &parent_path) else {
            return Err(AppError::WikiConflict("富文本提及位置已变化".into()));
        };
        for (index, nodes) in parent_edits {
            if index >= parent.len() {
                return Err(AppError::WikiConflict("富文本提及位置已变化".into()));
            }
            parent.splice(index..index + 1, nodes);
        }
    }
    serde_json::to_string(&value).map_err(|error| AppError::WikiConflict(error.to_string()))
}

fn link_parts(replacement: &str) -> (String, Option<String>) {
    let inner = replacement
        .trim()
        .strip_prefix("[[")
        .and_then(|rest| rest.strip_suffix("]]"))
        .unwrap_or(replacement);
    let mut parts = inner.splitn(2, '|');
    let target = parts.next().unwrap_or("").trim().to_string();
    let alias = parts.next().map(str::trim).filter(|v| !v.is_empty()).map(str::to_string);
    (target, alias)
}

fn split_node(
    original: &str,
    marks: &[Value],
    hits: &[&MentionHit],
    replacement: &str,
    target: &str,
    alias: Option<&str>,
) -> Result<Vec<Value>, AppError> {
    let mut nodes = Vec::new();
    let mut cursor = 0usize;
    for hit in hits {
        if hit.start < cursor || hit.start >= hit.end || hit.end > original.len() {
            return Err(AppError::WikiConflict("富文本提及位置已变化".into()));
        }
        if original.get(hit.start..hit.end).is_none() {
            return Err(AppError::WikiConflict("富文本提及位置已变化".into()));
        }
        if hit.start > cursor {
            nodes.push(text_node(&original[cursor..hit.start], Some(marks.to_vec())));
        }
        let mut link_marks = filter_content_marks(marks);
        link_marks.push(json!({
            "type": "wikiLink",
            "attrs": { "target": target, "alias": alias }
        }));
        nodes.push(text_node(replacement, Some(link_marks)));
        cursor = hit.end;
    }
    if cursor < original.len() {
        nodes.push(text_node(&original[cursor..], Some(marks.to_vec())));
    }
    Ok(nodes)
}

fn filter_content_marks(marks: &[Value]) -> Vec<Value> {
    marks
        .iter()
        .filter(|mark| {
            !matches!(
                mark.get("type").and_then(Value::as_str),
                Some("code" | "link" | "tag" | "wikiLink")
            )
        })
        .cloned()
        .collect()
}

fn text_node(text: &str, marks: Option<Vec<Value>>) -> Value {
    let mut map = serde_json::Map::new();
    map.insert("type".to_string(), Value::String("text".to_string()));
    map.insert("text".to_string(), Value::String(text.to_string()));
    if let Some(marks) = marks.filter(|marks| !marks.is_empty()) {
        map.insert("marks".to_string(), Value::Array(marks));
    }
    Value::Object(map)
}

fn scan_text(
    original: &str,
    masked: &[u8],
    terms: &[String],
    node_path: Option<Vec<usize>>,
    line_override: Option<usize>,
    limit: usize,
) -> Vec<MentionHit> {
    if limit == 0 {
        return Vec::new();
    }
    let mut candidates: Vec<&String> = terms
        .iter()
        .filter(|term| term.trim().chars().count() >= 2)
        .collect();
    // 正则的 alternation 取首个匹配分支；长词优先，避免“项目计划”被“项目”截断。
    candidates.sort_by_key(|term| Reverse(term.chars().count()));
    let pattern = candidates
        .into_iter()
        .map(|term| regex::escape(term))
        .collect::<Vec<_>>()
        .join("|");
    if pattern.is_empty() {
        return Vec::new();
    }
    let Ok(regex) = RegexBuilder::new(&pattern).case_insensitive(true).build() else {
        return Vec::new();
    };
    let Ok(masked_text) = std::str::from_utf8(masked) else {
        return Vec::new();
    };
    let mut hits = Vec::new();
    for found in regex.find_iter(masked_text) {
        if found.start() >= original.len() || found.end() > original.len() {
            continue;
        }
        if original.get(found.start()..found.end()).is_none() {
            continue;
        }
        let matched = &original[found.start()..found.end()];
        if !boundary_ok(original, found.start(), found.end(), matched) {
            continue;
        }
        let term = terms
            .iter()
            .find(|term| term.to_lowercase() == matched.to_lowercase())
            .cloned()
            .unwrap_or_else(|| matched.to_string());
        let line = line_override.unwrap_or_else(|| line_of(original, found.start()));
        hits.push(MentionHit {
            term,
            occurrence: 0,
            line,
            snippet: snippet_of_line(original, line),
            start: found.start(),
            end: found.end(),
            node_path: node_path.clone(),
        });
        if hits.len() >= limit {
            break;
        }
    }
    assign_occurrences(&mut hits);
    hits
}

fn boundary_ok(text: &str, start: usize, end: usize, matched: &str) -> bool {
    if matched.is_ascii() {
        let before = text[..start].chars().next_back();
        let after = text[end..].chars().next();
        return !before.is_some_and(is_word) && !after.is_some_and(is_word);
    }
    true
}

/// 仅 ASCII 字母数字与下划线构成“词内字符”；中文邻接（AI助手、Rust语言）不阻断词边界。
fn is_word(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

fn assign_occurrences(hits: &mut [MentionHit]) {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for hit in hits {
        let count = counts.entry(hit.term.to_lowercase()).or_insert(0);
        hit.occurrence = *count;
        *count += 1;
    }
}

fn line_of(text: &str, byte: usize) -> usize {
    1 + text[..byte].bytes().filter(|b| *b == b'\n').count()
}

fn snippet_of_line(text: &str, line: usize) -> String {
    let raw = text.lines().nth(line.saturating_sub(1)).unwrap_or("").trim();
    let clipped: String = raw.chars().take(119).collect();
    if raw.chars().count() > 119 {
        format!("{clipped}…")
    } else {
        clipped
    }
}

fn node_at<'a>(value: &'a Value, path: &[usize]) -> Option<&'a Value> {
    let mut current = value;
    for index in path {
        current = current.get("content")?.as_array()?.get(*index)?;
    }
    Some(current)
}

fn parent_content_mut<'a>(value: &'a mut Value, parent_path: &[usize]) -> Option<&'a mut Vec<Value>> {
    let mut current = value;
    for index in parent_path {
        current = current.get_mut("content")?.as_array_mut()?.get_mut(*index)?;
    }
    current.get_mut("content")?.as_array_mut()
}

fn collect_text_nodes(
    node: &Value,
    path: &mut Vec<usize>,
    in_code: bool,
    current_line: usize,
    out: &mut Vec<(Vec<usize>, String, usize)>,
) {
    match node {
        Value::Array(items) => {
            for (index, child) in items.iter().enumerate() {
                path.push(index);
                collect_text_nodes(child, path, in_code, current_line, out);
                path.pop();
            }
        }
        Value::Object(map) => {
            let node_type = map.get("type").and_then(Value::as_str).unwrap_or("");
            let in_code = in_code || node_type == "codeBlock";
            let line = if is_block_node(node_type) { current_line + 1 } else { current_line };
            if node_type == "text" && !in_code && !has_excluded_mark(map) {
                if let Some(text) = map.get("text").and_then(Value::as_str) {
                    out.push((path.clone(), text.to_string(), line.max(1)));
                }
            }
            if let Some(content) = map.get("content").and_then(Value::as_array) {
                for (index, child) in content.iter().enumerate() {
                    path.push(index);
                    collect_text_nodes(child, path, in_code, line, out);
                    path.pop();
                }
            }
        }
        _ => {}
    }
}

fn is_block_node(node_type: &str) -> bool {
    matches!(
        node_type,
        "paragraph" | "heading" | "codeBlock" | "listItem" | "blockquote" | "tableRow"
    )
}

fn has_excluded_mark(map: &serde_json::Map<String, Value>) -> bool {
    map.get("marks")
        .and_then(Value::as_array)
        .is_some_and(|marks| {
            marks.iter().any(|mark| {
                matches!(
                    mark.get("type").and_then(Value::as_str),
                    Some("code" | "link" | "tag" | "wikiLink")
                )
            })
        })
}

#[cfg(test)]
#[path = "wiki_mention_parser_tests.rs"]
mod tests;
