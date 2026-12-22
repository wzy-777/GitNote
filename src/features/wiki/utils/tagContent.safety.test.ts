import { describe, expect, it } from "vitest";
import { readMarkdownTags, stripTagTextFromRichText, writeMarkdownTags } from "./tagContent";
import { addMarkdownAlias, parseMarkdownAliases } from "./aliases";

describe("frontmatter 保留式编辑", () => {
  it("写入 tags 保留注释与其它字段", () => {
    const source = "---\n# 顶部注释\ntitle: Demo\ntags: [old]\n---\n\n正文";
    const next = writeMarkdownTags(source, ["工作", "灵感"]);
    expect(next).toContain("# 顶部注释");
    expect(next).toContain("title: Demo");
    expect(readMarkdownTags(next).tags).toEqual(["工作", "灵感"]);
  });

  it("非法 YAML 时标签/别名写入保持原文不变", () => {
    const broken = "---\ntitle: [未闭合\ntags: [a]\n---\n正文";
    expect(writeMarkdownTags(broken, ["工作"])).toBe(broken);
    expect(addMarkdownAlias(broken, "计划")).toBe(broken);
  });

  it("写入别名保留注释", () => {
    const source = "---\n# 注释\ntitle: Demo\n---\n\n正文";
    const next = addMarkdownAlias(source, "计划");
    expect(next).toContain("# 注释");
    expect(parseMarkdownAliases(next)).toEqual(["计划"]);
  });

  it("富文本导出剥离 tag mark 时只移除标签文本，不删除同节点其它正文", () => {
    const doc = JSON.stringify({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [
          { type: "text", text: "#工作", marks: [{ type: "tag", attrs: { tag: "工作" } }] },
        ],
      }],
    });
    expect(JSON.parse(stripTagTextFromRichText(doc)).content).toEqual([]);
    const mixed = JSON.stringify({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{ type: "text", text: "#工作 正 文", marks: [{ type: "tag", attrs: { tag: "工作" } }] }],
      }],
    });
    const parsed = JSON.parse(stripTagTextFromRichText(mixed)) as { content: Array<{ content: Array<{ text: string; marks?: unknown }> }> };
    expect(parsed.content[0]?.content[0]?.text).toContain("正 文");
    expect(parsed.content[0]?.content[0]?.marks).toBeUndefined();
  });
});
