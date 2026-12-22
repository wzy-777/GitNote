use super::*;

#[test]
fn markdown_skips_code_links_and_existing_wikilinks() {
    let text =
        "项目计划\n`项目计划`\n```\n项目计划\n```\n[项目计划](https://x)\n[[项目计划]]\n项目计划";
    let hits = scan_markdown(text, &["项目计划".into()]);
    assert_eq!(hits.len(), 2);
    assert_eq!(hits[0].line, 1);
    assert_eq!(hits[1].line, 8);
}

#[test]
fn replacements_apply_from_end_and_rich_text_nodes() {
    let hits = scan_markdown("A 项目计划 B 项目计划", &["项目计划".into()]);
    let replaced = replace_markdown("A 项目计划 B 项目计划", &hits, "[[P]]");
    assert_eq!(replaced, "A [[P]] B [[P]]");

    let json = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"项目计划"}]},{"type":"codeBlock","content":[{"type":"text","text":"项目计划"}]}]}"#;
    let hits = scan_rich_text(json, &["项目计划".into()]).unwrap();
    assert_eq!(hits.len(), 1);
    let replaced = replace_rich_text(json, &hits, "[[P]]").unwrap();
    assert!(replaced.contains("[[P]]"));
    assert!(replaced.contains("codeBlock"));
}

#[test]
fn rich_text_replaces_multiple_hits_in_one_node_from_the_end() {
    let json = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"项目计划与项目计划"}]}]}"#;
    let hits = scan_rich_text(json, &["项目计划".into()]).unwrap();
    assert_eq!(hits.len(), 2);
    let replaced = replace_rich_text(json, &hits, "[[P]]").unwrap();
    let value: Value = serde_json::from_str(&replaced).unwrap();
    let nodes = value["content"][0]["content"].as_array().unwrap();
    let texts: Vec<&str> = nodes.iter().map(|node| node["text"].as_str().unwrap()).collect();
    assert_eq!(texts, vec!["[[P]]", "与", "[[P]]"]);
}

#[test]
fn terms_use_longest_match_and_word_boundaries() {
    let hits = scan_markdown(
        "Project Plan 与 Planner",
        &["Plan".into(), "Project Plan".into()],
    );
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].term, "Project Plan");
    assert_eq!(hits[0].start, 0);
    assert_eq!(hits[0].end, "Project Plan".len());

    let hits = scan_markdown("Plan 与 Planner", &["Plan".into()]);
    assert_eq!(hits.len(), 1);
}

#[test]
fn fence_marker_lines_are_not_scanned() {
    let hits = scan_markdown("```rust\nlet rust = true;\n```\nrust", &["rust".into()]);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].line, 4);
}

#[test]
fn rich_text_skips_code_link_and_tag_marks() {
    let json = r##"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"项目计划"},{"type":"text","text":"项目计划","marks":[{"type":"code"}]},{"type":"text","text":"项目计划","marks":[{"type":"link","attrs":{"href":"https://x"}}]},{"type":"text","text":"项目计划","marks":[{"type":"tag","attrs":{"tag":"x"}}]}]}]}"##;
    let hits = scan_rich_text(json, &["项目计划".into()]).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].start, 0);
}

#[test]
fn ascii_terms_allow_cjk_neighbors_but_not_latin_word_chars() {
    let hits = scan_markdown("AI助手 与 Rust语言 与 OpenAI 与 Rustacean", &["AI".into(), "Rust".into()]);
    let terms: Vec<&str> = hits.iter().map(|hit| hit.term.as_str()).collect();
    assert_eq!(terms, vec!["AI", "Rust"]);
    assert_eq!(hits[0].line, 1);
}

#[test]
fn rich_text_replacement_adds_wikilink_mark_and_preserves_other_marks() {
    let json = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"看 项目计划 吧","marks":[{"type":"bold"}]}]}]}"#;
    let hits = scan_rich_text(json, &["项目计划".into()]).unwrap();
    let replaced = replace_rich_text(json, &hits, "[[项目|计划]]").unwrap();
    let value: Value = serde_json::from_str(&replaced).unwrap();
    let nodes = value["content"][0]["content"].as_array().unwrap();
    assert_eq!(nodes.len(), 3);
    assert_eq!(nodes[0]["text"], "看 ");
    assert_eq!(nodes[1]["text"], "[[项目|计划]]");
    let marks = nodes[1]["marks"].as_array().unwrap();
    assert!(marks.iter().any(|mark| mark["type"] == "bold"));
    let wiki = marks.iter().find(|mark| mark["type"] == "wikiLink").unwrap();
    assert_eq!(wiki["attrs"]["target"], "项目");
    assert_eq!(wiki["attrs"]["alias"], "计划");
    assert_eq!(nodes[2]["text"], " 吧");
}
