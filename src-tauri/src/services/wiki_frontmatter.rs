//! Markdown frontmatter（YAML）解析与标签/别名归一化。
//! 与前端 yaml 库（yaml 2.x）保持同一口径：只认顶层 title / aliases / tags。

use serde_yaml::{Mapping, Value};

/// frontmatter 解析结果；valid=false 表示 YAML 非法（此时 tags 视为缺失以回退历史正文）。
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct FrontmatterInfo {
    pub title: Option<String>,
    pub aliases: Vec<String>,
    pub tags: Option<Vec<String>>,
    pub valid: bool,
}

/// 顶部 frontmatter 的字节切分信息。
#[derive(Debug)]
pub struct FrontmatterSplit<'a> {
    pub inner: &'a str,
    pub body: &'a str,
    pub closing_start: usize,
    pub body_start: usize,
    pub eol: &'a str,
}

const BOM: &str = "\u{feff}";

/// 拆分顶部 frontmatter：首行（去 BOM / 尾空白）为 `---`，闭合行 trim 后为 `---`。
pub fn split_frontmatter(content: &str) -> Option<FrontmatterSplit<'_>> {
    let bom_len = content.strip_prefix(BOM).map_or(0, |_| BOM.len());
    let rest = &content[bom_len..];
    let first_end = rest.find('\n')?;
    let first_line = &rest[..first_end];
    if first_line.trim_end_matches('\r').trim() != "---" {
        return None;
    }
    let eol = if first_line.ends_with('\r') { "\r\n" } else { "\n" };
    let inner_start = first_end + 1;
    let mut pos = inner_start;
    loop {
        let line_end = rest[pos..].find('\n').map_or(rest.len(), |i| pos + i);
        let line = rest[pos..line_end].trim_end_matches('\r');
        if line.trim() == "---" {
            let closing_start = bom_len + pos;
            let body_start_rel = if line_end < rest.len() { line_end + 1 } else { rest.len() };
            let body_start = bom_len + body_start_rel;
            let raw_inner = &rest[inner_start..pos];
            let inner = raw_inner
                .strip_suffix("\r\n")
                .or_else(|| raw_inner.strip_suffix('\n'))
                .unwrap_or(raw_inner);
            return Some(FrontmatterSplit { inner, body: &content[body_start..], closing_start, body_start, eol });
        }
        if line_end >= rest.len() {
            return None;
        }
        pos = line_end + 1;
    }
}

/// 解析 frontmatter 元数据（一次 YAML 解析同时得到 title / aliases / tags）。
pub fn parse_frontmatter(content: &str) -> FrontmatterInfo {
    let Some(split) = split_frontmatter(content) else {
        return FrontmatterInfo { valid: true, ..Default::default() };
    };
    if split.inner.trim().is_empty() {
        return FrontmatterInfo { valid: true, ..Default::default() };
    }
    let Ok(value) = serde_yaml::from_str::<Value>(split.inner) else {
        return FrontmatterInfo { valid: false, ..Default::default() };
    };
    let map = match value {
        Value::Mapping(map) => map,
        Value::Null => Mapping::new(),
        _ => return FrontmatterInfo { valid: false, ..Default::default() },
    };
    FrontmatterInfo {
        title: extract_title(&map),
        aliases: extract_aliases(&map),
        tags: extract_tags(&map),
        valid: true,
    }
}

fn get<'a>(map: &'a Mapping, key: &str) -> Option<&'a Value> {
    map.get(Value::String(key.to_string()))
}

fn extract_title(map: &Mapping) -> Option<String> {
    let Some(Value::String(value)) = get(map, "title") else {
        return None;
    };
    let title = value.trim();
    (!title.is_empty()).then(|| title.to_string())
}

fn extract_aliases(map: &Mapping) -> Vec<String> {
    let mut aliases = Vec::new();
    match get(map, "aliases") {
        Some(Value::String(value)) => push_alias(&mut aliases, value),
        Some(Value::Sequence(items)) => {
            for item in items {
                if let Value::String(value) = item {
                    push_alias(&mut aliases, value);
                }
            }
        }
        _ => {}
    }
    aliases
}

fn push_alias(out: &mut Vec<String>, raw: &str) {
    let alias = raw.trim();
    if !alias.is_empty() && !out.iter().any(|value| value.eq_ignore_ascii_case(alias)) {
        out.push(alias.to_string());
    }
}

/// 返回 None 表示没有可用的 tags 字段（调用方回退历史正文 `#tag`）。
fn extract_tags(map: &Mapping) -> Option<Vec<String>> {
    let value = get(map, "tags")?;
    let mut tags = Vec::new();
    match value {
        Value::String(scalar) => push_scalar_tags(scalar, &mut tags),
        Value::Sequence(items) => {
            for item in items {
                if let Value::String(value) = item {
                    push_tag(&mut tags, value);
                }
            }
        }
        Value::Null => {}
        _ => {}
    }
    Some(tags)
}

fn push_scalar_tags(scalar: &str, tags: &mut Vec<String>) {
    for part in scalar.split(|ch: char| ch.is_whitespace() || matches!(ch, ',' | '#')) {
        push_tag(tags, part);
    }
}

fn push_tag(out: &mut Vec<String>, raw: &str) {
    let tag = raw.trim().trim_start_matches('#').trim().to_lowercase();
    if !tag.is_empty() && !out.iter().any(|value| value == &tag) {
        out.push(tag);
    }
}

/// 确保 Markdown 有顶层 `tags` 字段：已有则不动；合法 frontmatter 缺字段则插入 `tags: []`；
/// 没有 frontmatter 则在开头补；非法/未闭合 frontmatter 保持原样避免破坏用户文件。
pub fn ensure_empty_tags_frontmatter(content: &str) -> String {
    let has_bom = content.starts_with(BOM);
    let bom_len = if has_bom { BOM.len() } else { 0 };
    let rest = &content[bom_len..];
    if let Some(split) = split_frontmatter(content) {
        let info = parse_frontmatter(content);
        if !info.valid || info.tags.is_some() {
            return content.to_string();
        }
        let mut out = String::with_capacity(content.len() + 16);
        out.push_str(&content[..split.closing_start]);
        if !out.ends_with('\n') {
            out.push_str(split.eol);
        }
        out.push_str("tags: []");
        out.push_str(split.eol);
        out.push_str(&content[split.closing_start..]);
        return out;
    }
    if rest.starts_with("---\n") || rest.starts_with("---\r\n") || rest.trim_end() == "---" {
        return content.to_string();
    }
    let eol = if content.contains("\r\n") { "\r\n" } else { "\n" };
    let mut out = String::with_capacity(content.len() + 24);
    if has_bom {
        out.push_str(BOM);
    }
    out.push_str("---");
    out.push_str(eol);
    out.push_str("tags: []");
    out.push_str(eol);
    out.push_str("---");
    out.push_str(eol);
    out.push_str(eol);
    out.push_str(rest);
    out
}

/// 剥离 frontmatter，返回正文与正文首行之前的行数（用于搜索结果行号偏移）。
pub fn body_and_line_offset(content: &str) -> (&str, usize) {
    match split_frontmatter(content) {
        Some(split) => {
            let offset = content[..split.body_start].lines().count();
            (split.body, offset)
        }
        None => (content, 0),
    }
}

/// 规范化标签：去空白/前导 #、小写、去重（供其它服务复用）。
#[allow(dead_code)]
pub fn normalize_tags<I, S>(values: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut tags = Vec::new();
    for value in values {
        push_tag(&mut tags, value.as_ref());
    }
    tags
}

/// 公开给 wiki_parser 的既有 API。
pub fn extract_aliases_from(content: &str) -> Vec<String> {
    parse_frontmatter(content).aliases
}

pub fn extract_frontmatter_tags_from(content: &str) -> Option<Vec<String>> {
    parse_frontmatter(content).tags
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tags_aliases_title_and_comments() {
        let content = "---\ntitle: '项目计划'\ntags: [\"a,b\", 工作] # 常用\naliases: [计划, Plan, plan]\n---\n正文";
        let info = parse_frontmatter(content);
        assert!(info.valid);
        assert_eq!(info.title.as_deref(), Some("项目计划"));
        assert_eq!(info.tags, Some(vec!["a,b".to_string(), "工作".to_string()]));
        assert_eq!(info.aliases, vec!["计划".to_string(), "Plan".to_string()]);
    }

    #[test]
    fn nested_and_block_scalar_keys_are_ignored() {
        let content = "---\nmetadata:\n  tags: [x]\n  aliases: [y]\ndescription: |\n  tags: backlog\n---\n";
        let info = parse_frontmatter(content);
        assert!(info.valid);
        assert_eq!(info.tags, None);
        assert!(info.aliases.is_empty());
    }

    #[test]
    fn block_list_tags_scalar_and_nulls() {
        let block = "---\ntags:\n  - 项目\n  - '#Bug'\n---\n";
        assert_eq!(parse_frontmatter(block).tags, Some(vec!["项目".to_string(), "bug".to_string()]));
        let scalar = "---\ntags: 2024, work\n---\n";
        assert_eq!(parse_frontmatter(scalar).tags, Some(vec!["2024".to_string(), "work".to_string()]));
        let null = "---\ntags: null\n---\n";
        assert_eq!(parse_frontmatter(null).tags, Some(Vec::new()));
        let absent = "---\ntitle: x\n---\n";
        assert_eq!(parse_frontmatter(absent).tags, None);
    }

    #[test]
    fn invalid_yaml_marks_invalid_and_does_not_break_ensure() {
        let broken = "---\ntags: [\n---\nbody";
        let info = parse_frontmatter(broken);
        assert!(!info.valid);
        assert_eq!(info.tags, None);
        assert_eq!(ensure_empty_tags_frontmatter(broken), broken);
    }

    #[test]
    fn ensure_adds_empty_tags_preserving_other_lines_and_eol() {
        let with_fm = "---\r\ntitle: x\r\n---\r\nbody";
        assert_eq!(
            ensure_empty_tags_frontmatter(with_fm),
            "---\r\ntitle: x\r\ntags: []\r\n---\r\nbody"
        );
        let existing = "---\ntags: [a]\n---\n";
        assert_eq!(ensure_empty_tags_frontmatter(existing), existing);
        let plain = "正文";
        assert_eq!(ensure_empty_tags_frontmatter(plain), "---\ntags: []\n---\n\n正文");
        let bom = "\u{feff}正文";
        assert_eq!(
            ensure_empty_tags_frontmatter(bom),
            "\u{feff}---\ntags: []\n---\n\n正文"
        );
        let unclosed = "---\ntitle: x";
        assert_eq!(ensure_empty_tags_frontmatter(unclosed), unclosed);
    }

    #[test]
    fn split_handles_bom_crlf_and_body_offset() {
        let content = "\u{feff}---\r\ntitle: x\r\n---\r\n正文\n第二行";
        let (body, offset) = body_and_line_offset(content);
        assert_eq!(body, "正文\n第二行");
        assert_eq!(offset, 3);
    }
}
