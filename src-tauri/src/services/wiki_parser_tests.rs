use super::*;

#[test]
fn parses_aliases_block_and_inline() {
    let block = "---\ntitle: Demo\naliases:\n  - 项目计划\n  - 'Plan'\n---\n正文";
    assert_eq!(extract_aliases(block), vec!["项目计划", "Plan"]);
    assert_eq!(extract_aliases("---\naliases: [A, \"B\"] # 注释\n---\n"), vec!["A", "B"]);
    assert_eq!(extract_aliases("---\nmetadata:\n  aliases: [x]\n---\n"), Vec::<String>::new());
    assert!(extract_aliases("aliases:\n  - ignored").is_empty());
}

#[test]
fn parses_frontmatter_tags_variants() {
    assert_eq!(extract_frontmatter_tags("---\ntags: [A, \"b\"]\n---\n"), Some(vec!["a".into(), "b".into()]));
    assert_eq!(extract_frontmatter_tags("---\ntags:\n  - 项目\n  - '#Bug'\n---\n"), Some(vec!["项目".into(), "bug".into()]));
    assert_eq!(extract_frontmatter_tags("---\ntags:\n---\n"), Some(vec![]));
    assert_eq!(extract_frontmatter_tags("---\ntags: []\n---\n"), Some(vec![]));
    assert_eq!(extract_frontmatter_tags("---\ntitle: x\n---\n"), None);
    assert_eq!(extract_frontmatter_tags("正文"), None);
}

#[test]
fn parses_frontmatter_tags_scalars_and_quotes() {
    assert_eq!(extract_frontmatter_tags("---\ntags: 工作, 灵感\n---\n"), Some(vec!["工作".into(), "灵感".into()]));
    assert_eq!(extract_frontmatter_tags("---\ntags: [工作] # 常用\n---\n"), Some(vec!["工作".into()]));
    assert_eq!(extract_frontmatter_tags("---\ntags: [\n  工作,\n  灵感\n]\n---\n"), Some(vec!["工作".into(), "灵感".into()]));
    assert_eq!(extract_frontmatter_tags("---\ntags: [2024, true, null, '2024']\n---\n"), Some(vec!["2024".into()]));
    assert_eq!(extract_frontmatter_tags("---\ntags: [\"a,b\", 工作]\n---\n"), Some(vec!["a,b".into(), "工作".into()]));
    assert_eq!(extract_frontmatter_tags("---\nmetadata:\n  tags: [x]\n---\n"), None);
    assert_eq!(extract_frontmatter_tags("---\ndescription: |\n  tags: backlog\n---\n"), None);
    assert_eq!(extract_frontmatter_tags("---\ntags: [\n---\n"), None);
}

#[test]
fn splits_heading_links_and_trims_table_escapes() {
    assert_eq!(split_link_target("笔记#标题|显示"), ("笔记".into(), Some("标题".into())));
    assert_eq!(split_link_target("笔记"), ("笔记".into(), None));
    assert_eq!(split_link_target("笔记\\|显示"), ("笔记".into(), None));
    assert_eq!(split_link_target("笔记#标题\\|显示"), ("笔记".into(), Some("标题".into())));
    assert_eq!(extract_links("[[A#一]] [[A#二]]"), vec!["A"]);
}

#[test]
fn skips_links_in_code_frontmatter_urls_and_markdown_links() {
    let content = "---\ntags: [x]\n---\n正文 [[Real]]\n```\n[[Fenced]]\n```\n`[[Inline]]`\n    [[Indented]]\n[文本](https://example.com/[[Url]]) https://example.com/[[Bare]]\n[[After]]";
    assert_eq!(extract_links(content), vec!["Real", "After"]);
    let contexts = extract_link_contexts(content);
    assert_eq!(contexts.len(), 2);
    assert_eq!(contexts[0].line, 4);
    assert_eq!(contexts[1].target, "After");
    assert!(extract_links("\\[[Escaped]] ![[Embed]]").is_empty());
}

#[test]
fn contexts_include_heading_and_line_and_skip_multiline() {
    let contexts = extract_link_contexts("第一行\n见 [[B#标题|别名]]\n[[C\nD]] [[E]]");
    assert_eq!(contexts.len(), 2);
    assert_eq!(contexts[0].target, "B");
    assert_eq!(contexts[0].heading.as_deref(), Some("标题"));
    assert_eq!(contexts[0].line, 2);
    assert_eq!(contexts[1].target, "E");
    assert_eq!(contexts[1].line, 4);
}

#[test]
fn headings_skip_frontmatter_fences_and_indented_code() {
    let content = "---\ntitle: x\n---\n# 一级\n```\n## 代码\n```\n    ## 缩进代码\n### 三级 *强调*\nSetext 标题\n===";
    let headings = extract_markdown_headings(content);
    let texts: Vec<&str> = headings.iter().map(|h| h.text.as_str()).collect();
    assert_eq!(texts, vec!["一级", "三级 强调", "Setext 标题"]);
    assert_eq!(headings[2].level, 1);
    assert_eq!(nearest_heading(&headings, 12).as_deref(), Some("Setext 标题"));
}

#[test]
fn headings_strip_markdown_and_preserve_inline_hashes() {
    let headings = extract_markdown_headings("## 见 [文档](https://example.com) ##\n### C# 入门");
    assert_eq!(headings[0].text, "见 文档");
    assert_eq!(headings[1].text, "C# 入门");
}
