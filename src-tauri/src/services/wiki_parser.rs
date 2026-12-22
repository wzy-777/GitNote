use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;

use crate::domain::wiki::{WikiHeading, WikiLinkContext};
use crate::services::wiki_frontmatter;
use crate::services::wiki_mention_mask::mask_markdown_preserving_links;

pub use wiki_frontmatter::{extract_aliases_from as extract_aliases, extract_frontmatter_tags_from as extract_frontmatter_tags};

const MAX_CONTEXTS_PER_TARGET: usize = 20;

static INLINE_LINK_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"!?\[([^\]]*)\]\([^)]*\)").expect("heading link regex"));

/// 拆分 `目标#标题`：先按第一个 `|` 去显示文本，再按第一个 `#` 拆标题（标题本身可含 #）。
/// 表格中书写的 `[[note\|display]]` / `[[note#heading\|display]]` 结尾反斜杠会被去掉。
pub fn split_link_target(raw: &str) -> (String, Option<String>) {
    let target = raw.split('|').next().unwrap_or("").trim();
    match target.split_once('#') {
        Some((note, heading)) => (
            note.trim().trim_end_matches('\\').trim().to_string(),
            {
                let heading = heading.trim().trim_end_matches('\\').trim();
                (!heading.is_empty()).then(|| heading.to_string())
            },
        ),
        None => (target.trim_end_matches('\\').trim().to_string(), None),
    }
}

struct LinkHit {
    target: String,
    heading: Option<String>,
    line: usize,
    snippet: String,
}

fn scan_links(content: &str) -> Vec<LinkHit> {
    let masked = mask_markdown_preserving_links(content);
    let mut hits = Vec::new();
    let mut offset = 0usize;
    for (line_index, line) in content.split_inclusive('\n').enumerate() {
        let line_end = offset + line.len();
        if line_end > masked.len() {
            break;
        }
        let masked_line = &masked[offset..line_end];
        let mut i = 0usize;
        while i + 1 < masked_line.len() {
            if masked_line[i] == b'['
                && masked_line[i + 1] == b'['
                && !is_escaped(masked_line, i)
                && !(i > 0 && masked_line[i - 1] == b'!')
            {
                if let Some(close) = find_close(masked_line, i + 2) {
                    let raw = &line[i + 2..close];
                    if !raw.is_empty() && !raw.contains(['[', ']', '\n', '\r']) {
                        let (target, heading) = split_link_target(raw);
                        if !target.is_empty() {
                            hits.push(LinkHit {
                                target,
                                heading,
                                line: line_index + 1,
                                snippet: shorten_context(line),
                            });
                        }
                    }
                    i = close + 2;
                    continue;
                }
            }
            i += 1;
        }
        offset = line_end;
    }
    hits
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

fn shorten_context(line: &str) -> String {
    const MAX: usize = 120;
    let trimmed = line.trim();
    if trimmed.chars().count() <= MAX {
        return trimmed.to_string();
    }
    let clipped: String = trimmed.chars().take(MAX - 1).collect();
    format!("{clipped}…")
}

pub fn extract_links(content: &str) -> Vec<String> {
    let mut links = Vec::new();
    let mut seen = HashSet::new();
    for hit in scan_links(content) {
        if seen.insert(hit.target.clone()) {
            links.push(hit.target);
        }
    }
    links
}

pub fn extract_link_contexts(content: &str) -> Vec<WikiLinkContext> {
    let mut contexts = Vec::new();
    let mut counts: HashMap<String, usize> = HashMap::new();
    for hit in scan_links(content) {
        let count = counts.entry(hit.target.clone()).or_insert(0);
        if *count >= MAX_CONTEXTS_PER_TARGET {
            continue;
        }
        *count += 1;
        contexts.push(WikiLinkContext {
            target: hit.target,
            heading: hit.heading,
            line: hit.line,
            snippet: hit.snippet,
        });
    }
    contexts
}

/// Markdown 标题：跳过 frontmatter、围栏代码、缩进代码；支持 ATX 与 Setext 标题。
pub fn extract_markdown_headings(content: &str) -> Vec<WikiHeading> {
    let mut headings = Vec::new();
    let frontmatter_lines = wiki_frontmatter::split_frontmatter(content)
        .map(|split| content[..split.body_start].lines().count())
        .unwrap_or(0);
    let mut fence: Option<(u8, usize)> = None;
    let mut paragraph: Option<(usize, String)> = None;
    for (index, raw) in content.lines().enumerate() {
        if index < frontmatter_lines {
            continue;
        }
        let line = raw.trim_end();
        let trimmed_start = line.trim_start();
        if let Some(marker) = heading_fence_marker(trimmed_start) {
            match fence {
                Some((ch, len)) if ch == marker.0 && marker.1 >= len => fence = None,
                None => fence = Some(marker),
                _ => {}
            }
            paragraph = None;
            continue;
        }
        if fence.is_some() || is_indented_code(line) {
            paragraph = None;
            continue;
        }
        if line.trim().is_empty() {
            paragraph = None;
            continue;
        }
        if let Some((level, text)) = parse_atx_heading(line) {
            headings.push(WikiHeading { text, level, line: index + 1 });
            paragraph = None;
            continue;
        }
        if let Some((level, _)) = parse_setext_underline(line) {
            if let Some((para_line, para_text)) = paragraph.take() {
                let cleaned = strip_inline_markdown(&para_text);
                if !cleaned.is_empty() {
                    headings.push(WikiHeading { text: cleaned, level, line: para_line });
                }
            }
            continue;
        }
        if is_paragraph_candidate(trimmed_start) {
            paragraph = Some((index + 1, line.trim().to_string()));
        } else {
            paragraph = None;
        }
    }
    headings
}

fn heading_fence_marker(trimmed_start: &str) -> Option<(u8, usize)> {
    let first = *trimmed_start.as_bytes().first()?;
    if first != b'`' && first != b'~' {
        return None;
    }
    let run = trimmed_start.bytes().take_while(|b| *b == first).count();
    (run >= 3).then_some((first, run))
}

fn is_indented_code(line: &str) -> bool {
    line.starts_with("    ") || line.starts_with('\t')
}

fn parse_atx_heading(line: &str) -> Option<(usize, String)> {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() > 3 {
        return None;
    }
    let level = trimmed.chars().take_while(|c| *c == '#').count();
    if !(1..=6).contains(&level) {
        return None;
    }
    let rest = &trimmed[level..];
    if !(rest.starts_with(' ') || rest.starts_with('\t')) {
        return None;
    }
    let text = strip_closing_hashes(rest.trim());
    let cleaned = strip_inline_markdown(&text);
    (!cleaned.is_empty()).then_some((level, cleaned))
}

fn parse_setext_underline(line: &str) -> Option<(usize, String)> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.chars().all(|c| c == '=') {
        return Some((1, String::new()));
    }
    if trimmed.chars().all(|c| c == '-') {
        return Some((2, String::new()));
    }
    None
}

fn is_paragraph_candidate(trimmed_start: &str) -> bool {
    if trimmed_start.starts_with('>')
        || trimmed_start.starts_with('|')
        || trimmed_start.starts_with("```")
        || trimmed_start.starts_with("~~~")
    {
        return false;
    }
    let bytes = trimmed_start.as_bytes();
    if matches!(bytes.first(), Some(b'-' | b'*' | b'+')) && bytes.get(1) == Some(&b' ') {
        return false;
    }
    let digit_len = bytes.iter().take_while(|b| b.is_ascii_digit()).count();
    if digit_len > 0 && matches!(bytes.get(digit_len), Some(b'.' | b')')) {
        return false;
    }
    true
}

/// 闭合标题的 `#` 必须与前文以空白分隔；因此 `C#` 这类标题不会被误删。
fn strip_closing_hashes(text: &str) -> String {
    let trimmed = text.trim_end();
    let without = trimmed.trim_end_matches('#');
    if without.len() < trimmed.len() && without.ends_with(char::is_whitespace) {
        without.trim_end().to_string()
    } else {
        trimmed.to_string()
    }
}

/// 去掉标题中的行内 Markdown，保留链接/图片的可见文字。
fn strip_inline_markdown(text: &str) -> String {
    INLINE_LINK_RE
        .replace_all(text, "$1")
        .replace(['`', '*', '_', '~', '[', ']'], "")
        .trim()
        .to_string()
}

pub fn nearest_heading(headings: &[WikiHeading], line: u32) -> Option<String> {
    headings
        .iter()
        .filter(|heading| heading.line <= line as usize)
        .last()
        .map(|heading| heading.text.clone())
}

#[cfg(test)]
#[path = "wiki_parser_tests.rs"]
mod tests;
