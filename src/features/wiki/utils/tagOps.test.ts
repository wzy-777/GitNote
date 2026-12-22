import { describe, expect, it } from "vitest";
import { readMarkdownTags } from "./tagContent";
import { deleteTagInContent, renameTagInContent } from "./tagOps";

describe("tagOps 标签治理", () => {
  it("Markdown frontmatter 重命名/合并/删除", () => {
    const content = "---\ntags: [工作, 项目]\n---\n\n正文";
    const renamed = renameTagInContent(content, "markdown", "工作", "任务");
    expect(readMarkdownTags(renamed).tags).toEqual(["任务", "项目"]);
    const merged = renameTagInContent(content, "markdown", "项目", "工作");
    expect(readMarkdownTags(merged).tags).toEqual(["工作"]);
    const deleted = deleteTagInContent(content, "markdown", "工作");
    expect(readMarkdownTags(deleted).tags).toEqual(["项目"]);
  });

  it("Markdown 历史正文行内标签原位重命名/删除", () => {
    const content = "正文 #旧标签 与 #其他";
    const renamed = renameTagInContent(content, "markdown", "旧标签", "新标签");
    expect(renamed).toContain("#新标签");
    expect(renamed).not.toContain("#旧标签");
    const deleted = deleteTagInContent(content, "markdown", "旧标签");
    expect(deleted).not.toContain("#旧标签");
    expect(deleted).toContain("#其他");
  });

  it("富文本 tag mark 属性与可见文本同步更新/删除", () => {
    const doc = JSON.stringify({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "#工作", marks: [{ type: "tag", attrs: { tag: "工作" } }] }] }],
    });
    const renamed = JSON.parse(renameTagInContent(doc, "richText", "工作", "任务")) as { content: Array<{ content: Array<{ text: string; marks: Array<{ attrs: { tag: string } }> }> }> };
    const textNode = renamed.content[0]?.content[0];
    expect(textNode?.text).toBe("#任务");
    expect(textNode?.marks[0]?.attrs.tag).toBe("任务");
    const deleted = JSON.parse(deleteTagInContent(renamed ? JSON.stringify(renamed) : doc, "richText", "任务")) as { content: unknown[] };
    expect(deleted.content).toEqual([]);
  });
});
