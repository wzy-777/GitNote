//! 富文本（TipTap JSON）的纯文本/标题/标签提取与默认模板。
//! 零业务依赖，供 note/search/wiki 各层复用。

use serde_json::Value;

/// 新建富文本笔记的默认模板：一级标题「未命名」+ 空段落。
pub fn default_template() -> String {
    serde_json::json!({
        "type": "doc",
        "content": [
            {
                "type": "heading",
                "attrs": { "level": 1 },
                "content": [{ "type": "text", "text": "未命名" }],
            },
            { "type": "paragraph" },
        ],
    })
    .to_string()
}

/// 一次 JSON 解析得到的富文本摘要，供 wiki 索引复用。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RichTextSummary {
    pub title: Option<String>,
    pub tags: Vec<String>,
    pub headings: Vec<(String, usize, usize)>,
    pub plain_text: String,
}

/// 一次解析得到标题、标签、标题列表与纯文本。
pub fn summarize(json: &str) -> RichTextSummary {
    let Ok(value) = serde_json::from_str::<Value>(json) else {
        return RichTextSummary::default();
    };
    let mut fallback = None;
    let title = value
        .get("content")
        .and_then(|content| first_heading(content, &mut fallback, 1))
        .or(fallback);
    let mut tags = Vec::new();
    collect_tag_marks(&value, &mut tags);
    let mut headings = Vec::new();
    collect_headings(&value, &mut headings);
    let mut plain_text = String::new();
    collect_plain(&value, &mut plain_text);
    RichTextSummary { title, tags, headings, plain_text }
}

/// 纯文本：文本节点直接拼接，块级节点之间以换行分隔（不在每个文本节点后插换行）。
pub fn plain_text(json: &str) -> String {
    summarize(json).plain_text
}

/// 提取 tag mark 携带的标签（已去重、小写归一化）。
/// 只有编辑页「标签」窗口或 Markdown 转换写入的 mark 会被识别；正文手打 `#tag` 不计入。
pub fn extract_tags(json: &str) -> Vec<String> {
    summarize(json).tags
}

/// 提取首个一级标题文本；无一级标题时回退首个任意标题。
pub fn extract_title(json: &str) -> Option<String> {
    summarize(json).title
}

/// 提取标题节点：返回 (text, level, 标题序号从 1 起)，供双链标题跳转与 AI 引用。
#[allow(dead_code)]
pub fn headings(json: &str) -> Vec<(String, usize, usize)> {
    summarize(json).headings
}

fn collect_tag_marks(node: &Value, tags: &mut Vec<String>) {
    match node {
        Value::Array(items) => items.iter().for_each(|item| collect_tag_marks(item, tags)),
        Value::Object(map) => {
            if map.get("type").and_then(Value::as_str) == Some("text") {
                if let Some(marks) = map.get("marks").and_then(Value::as_array) {
                    for mark in marks {
                        if mark.get("type").and_then(Value::as_str) != Some("tag") {
                            continue;
                        }
                        let Some(tag) = mark
                            .get("attrs")
                            .and_then(|attrs| attrs.get("tag"))
                            .and_then(Value::as_str)
                        else {
                            continue;
                        };
                        let tag = tag.trim().trim_start_matches('#').trim().to_lowercase();
                        if !tag.is_empty() && !tags.iter().any(|value| value == &tag) {
                            tags.push(tag);
                        }
                    }
                }
            }
            if let Some(content) = map.get("content") {
                collect_tag_marks(content, tags);
            }
        }
        _ => {}
    }
}

fn collect_headings(node: &Value, out: &mut Vec<(String, usize, usize)>) {
    match node {
        Value::Array(items) => items.iter().for_each(|item| collect_headings(item, out)),
        Value::Object(map) => {
            if map.get("type").and_then(|t| t.as_str()) == Some("heading") {
                if let Some(text) = heading_text(map.get("content")) {
                    let level = map
                        .get("attrs")
                        .and_then(|a| a.get("level"))
                        .and_then(|l| l.as_u64())
                        .unwrap_or(1) as usize;
                    out.push((text, level, out.len() + 1));
                }
            }
            if let Some(content) = map.get("content") {
                collect_headings(content, out);
            }
        }
        _ => {}
    }
}

fn collect_inline_text(node: &Value, out: &mut String) {
    match node {
        Value::Array(items) => items.iter().for_each(|item| collect_inline_text(item, out)),
        Value::Object(map) => {
            if map.get("type").and_then(|t| t.as_str()) == Some("text") {
                if let Some(text) = map.get("text").and_then(|t| t.as_str()) {
                    out.push_str(text);
                }
                return;
            }
            if let Some(content) = map.get("content") {
                collect_inline_text(content, out);
            }
        }
        _ => {}
    }
}

fn collect_plain(node: &Value, out: &mut String) {
    match node {
        Value::Array(items) => items.iter().for_each(|item| collect_plain(item, out)),
        Value::Object(map) => {
            let node_type = map.get("type").and_then(|t| t.as_str()).unwrap_or("");
            if node_type == "text" {
                if let Some(text) = map.get("text").and_then(|t| t.as_str()) {
                    out.push_str(text);
                }
                return;
            }
            if let Some(content) = map.get("content") {
                collect_plain(content, out);
            }
            if is_block_node(node_type) && !out.is_empty() && !out.ends_with('\n') {
                out.push('\n');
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

fn first_heading(node: &Value, fallback: &mut Option<String>, target_level: u64) -> Option<String> {
    match node {
        Value::Array(items) => {
            for item in items {
                if let Some(found) = first_heading(item, fallback, target_level) {
                    return Some(found);
                }
            }
            None
        }
        Value::Object(map) => {
            if map.get("type").and_then(|t| t.as_str()) == Some("heading") {
                let level = map
                    .get("attrs")
                    .and_then(|a| a.get("level"))
                    .and_then(|l| l.as_u64())
                    .unwrap_or(1);
                let text = heading_text(map.get("content"));
                if fallback.is_none() {
                    *fallback = text.clone();
                }
                if level == target_level {
                    return text;
                }
            }
            if let Some(content) = map.get("content") {
                if let Some(found) = first_heading(content, fallback, target_level) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn heading_text(content: Option<&Value>) -> Option<String> {
    let mut out = String::new();
    if let Some(node) = content {
        collect_inline_text(node, &mut out);
    }
    let trimmed = out.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_text_collects_text_nodes_without_breaking_inline_runs() {
        let json = r#"{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"标题"}]},{"type":"paragraph","content":[{"type":"text","text":"正文 A"},{"type":"text","text":"正文 B","marks":[{"type":"bold"}]}]}]}"#;
        let text = plain_text(json);
        assert!(text.contains("标题"));
        assert!(text.contains("正文 A正文 B"));
        assert_eq!(text, "标题\n正文 A正文 B\n");
    }

    #[test]
    fn plain_text_returns_empty_for_invalid_json() {
        assert_eq!(plain_text("not json"), "");
    }

    #[test]
    fn extract_tags_reads_only_tag_marks() {
        let json = r##"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"正文 #手打"},{"type":"text","text":"#工作","marks":[{"type":"tag","attrs":{"tag":"工作"}}]},{"type":"text","text":"#灵感","marks":[{"type":"tag","attrs":{"tag":"#灵感"}}]},{"type":"text","text":"#ignored","marks":[{"type":"bold"}]}]}]}"##;
        assert_eq!(extract_tags(json), vec!["工作", "灵感"]);
        assert!(extract_tags("not json").is_empty());
    }

    #[test]
    fn styled_heading_joins_text_nodes_without_newline() {
        let json = r#"{"type":"doc","content":[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"项目 "},{"type":"text","text":"计划","marks":[{"type":"bold"}]}]}]}"#;
        let summary = summarize(json);
        assert_eq!(summary.title.as_deref(), Some("项目 计划"));
        assert_eq!(summary.headings[0].0, "项目 计划");
        assert_eq!(summary.plain_text, "项目 计划\n");
    }

    #[test]
    fn extract_title_prefers_level_one_heading() {
        let json = r#"{"type":"doc","content":[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"二级"}]},{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"一级"}]}]}"#;
        assert_eq!(extract_title(json).as_deref(), Some("一级"));
    }

    #[test]
    fn extract_title_falls_back_to_first_heading() {
        let json = r#"{"type":"doc","content":[{"type":"paragraph"},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"三级"}]}]}"#;
        assert_eq!(extract_title(json).as_deref(), Some("三级"));
    }

    #[test]
    fn extract_title_none_without_heading() {
        let json = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"正文"}]}]}"#;
        assert_eq!(extract_title(json), None);
    }

    #[test]
    fn templates_are_valid_doc_json() {
        let value: Value = serde_json::from_str(&default_template()).unwrap();
        assert_eq!(value["type"], "doc");
    }
}
