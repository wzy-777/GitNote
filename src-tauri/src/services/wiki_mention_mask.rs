//! 可匹配区域掩码：frontmatter、代码、链接与 URL 不参与双链/提及识别。
//! 输出字节长度与输入完全一致，掩码字节替换为空格（保留换行），便于后续按原偏移切片。

use std::sync::LazyLock;

use regex::Regex;

static LINK_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"!?\[[^\]]*\]\([^)]*\)").expect("link regex"));
static REF_LINK_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"!?\[[^\]]*\]\[[^\]]*\]").expect("ref link regex"));
static URL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"https?://[^\s<>"'`]+"#).expect("url regex"));
static AUTOLINK_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"<[a-zA-Z][a-zA-Z0-9+.-]*:[^>\s]+>").expect("autolink regex"));

/// 掩码 Markdown 中不可匹配区域（含已有 `[[双链]]`，用于未链接提及扫描）。
pub fn mask_markdown(content: &str) -> Vec<u8> {
    mask_markdown_inner(content, true)
}

/// 同 [`mask_markdown`]，但保留 `[[双链]]` 原文（用于链接/上下文提取）。
pub fn mask_markdown_preserving_links(content: &str) -> Vec<u8> {
    mask_markdown_inner(content, false)
}

/// 单行文本掩码：行内代码、Markdown 链接、URL、已有双链。
#[allow(dead_code)]
pub fn mask_inline(text: &str) -> Vec<u8> {
    let mut out = text.as_bytes().to_vec();
    mask_inline_range(&mut out, 0, text, true);
    out
}

fn mask_markdown_inner(content: &str, mask_wiki: bool) -> Vec<u8> {
    let mut out = content.as_bytes().to_vec();
    let mut in_frontmatter = false;
    let mut frontmatter_opened = false;
    let mut fence: Option<(u8, usize)> = None;
    let mut offset = 0usize;
    for (index, line) in content.split_inclusive('\n').enumerate() {
        let line_start = offset;
        let line_end = offset + line.len();
        let trimmed = line.trim();
        let opening = trimmed.trim_start_matches('\u{feff}').trim() == "---";
        let opens_frontmatter = index == 0 && opening;
        let marker = fence_marker(line.trim_start());
        let mask_line = in_frontmatter
            || opens_frontmatter
            || fence.is_some()
            || marker.is_some()
            || line.starts_with("    ")
            || line.starts_with('\t')
            || is_reference_definition(line.trim_start());
        if mask_line {
            mask_bytes(&mut out, line_start, line_end);
        } else {
            mask_inline_range(&mut out, line_start, line, mask_wiki);
        }
        if opens_frontmatter {
            in_frontmatter = true;
            frontmatter_opened = true;
        } else if in_frontmatter && frontmatter_opened && index > 0 && trimmed == "---" {
            in_frontmatter = false;
        } else if !in_frontmatter {
            update_fence(&mut fence, marker);
        }
        offset = line_end;
    }
    out
}

fn fence_marker(trimmed_start: &str) -> Option<(u8, usize)> {
    let first = *trimmed_start.as_bytes().first()?;
    if first != b'`' && first != b'~' {
        return None;
    }
    let run = trimmed_start.bytes().take_while(|b| *b == first).count();
    (run >= 3).then_some((first, run))
}

fn update_fence(fence: &mut Option<(u8, usize)>, marker: Option<(u8, usize)>) {
    match (*fence, marker) {
        (None, Some(marker)) => *fence = Some(marker),
        (Some((ch, len)), Some((ch2, len2))) if ch == ch2 && len2 >= len => *fence = None,
        _ => {}
    }
}

fn is_reference_definition(trimmed_start: &str) -> bool {
    trimmed_start.starts_with('[') && trimmed_start.contains("]:")
}

fn mask_inline_range(out: &mut [u8], base: usize, line: &str, mask_wiki: bool) {
    let bytes = line.as_bytes();
    let mut ranges = Vec::new();
    collect_code_ranges(bytes, &mut ranges);
    let wiki = collect_wiki_ranges(bytes);
    if mask_wiki {
        ranges.extend(wiki.iter().copied());
    }
    for regex in [&*LINK_RE, &*REF_LINK_RE, &*URL_RE, &*AUTOLINK_RE] {
        for found in regex.find_iter(line) {
            let start = found.start();
            let end = found.end();
            if start >= end || overlaps(&ranges, start, end) {
                continue;
            }
            if !mask_wiki && wiki.iter().any(|(ws, we)| start >= *ws && end <= *we) {
                continue;
            }
            ranges.push((start, end));
        }
    }
    for (start, end) in ranges {
        mask_bytes(out, base + start, base + end);
    }
}

fn overlaps(ranges: &[(usize, usize)], start: usize, end: usize) -> bool {
    ranges.iter().any(|(from, to)| start < *to && end > *from)
}

fn collect_code_ranges(bytes: &[u8], ranges: &mut Vec<(usize, usize)>) {
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] != b'`' {
            i += 1;
            continue;
        }
        let run = bytes[i..].iter().take_while(|b| **b == b'`').count();
        let mut j = i + run;
        let mut closed = None;
        while j < bytes.len() {
            if bytes[j] == b'`' {
                let close_run = bytes[j..].iter().take_while(|b| **b == b'`').count();
                if close_run == run {
                    closed = Some(j + close_run);
                    break;
                }
                j += close_run;
            } else {
                j += 1;
            }
        }
        match closed {
            Some(end) => {
                ranges.push((i, end));
                i = end;
            }
            None => i += run,
        }
    }
}

fn collect_wiki_ranges(bytes: &[u8]) -> Vec<(usize, usize)> {
    let mut ranges = Vec::new();
    let mut i = 0;
    while i + 1 < bytes.len() {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' {
            if let Some(rel_end) = find_pair(bytes, i + 2) {
                let end = rel_end + 2;
                ranges.push((i, end));
                i = end;
                continue;
            }
        }
        i += 1;
    }
    ranges
}

fn find_pair(bytes: &[u8], from: usize) -> Option<usize> {
    let mut j = from;
    while j + 1 < bytes.len() {
        if bytes[j] == b']' && bytes[j + 1] == b']' {
            return Some(j);
        }
        if bytes[j] == b'\n' || bytes[j] == b'\r' {
            return None;
        }
        j += 1;
    }
    None
}

fn mask_bytes(out: &mut [u8], start: usize, end: usize) {
    let end = end.min(out.len());
    for byte in out.iter_mut().take(end).skip(start) {
        if *byte != b'\n' && *byte != b'\r' {
            *byte = b' ';
        }
    }
}
