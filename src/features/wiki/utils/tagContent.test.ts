import { describe, expect, it } from "vitest";
import {
  appendTagToContent,
  extractTagsFromContent,
  parseTagInput,
  readMarkdownTags,
  removeTagFromContent,
  stripTagTextFromRichText,
  writeMarkdownTags,
} from "./tagContent";

function markdown(tags: string[], body = "正文"): string {
  return `---\ntags: ${JSON.stringify(tags)}\n---\n\n${body}`;
}

function richText(text: string, marks?: Array<{ type: string; attrs?: Record<string, unknown> }>): string {
  return JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text, ...(marks ? { marks } : {}) }] }],
  });
}

describe("parseTagInput", () => {
  it("拆分、去重并归一化标签输入", () => {
    expect(parseTagInput("#工作, 项目 #bug")).toEqual(["工作", "项目", "bug"]);
    expect(parseTagInput("重复 重复")).toEqual(["重复"]);
  });
});

describe("extractTagsFromContent", () => {
  it("Markdown 以 frontmatter tags 为准，忽略正文手打 #tag", () => {
    const content = markdown(["工作"], "正文 #手打");
    expect(extractTagsFromContent(content, "markdown")).toEqual(["工作"]);
  });

  it("没有 frontmatter tags 字段的历史 Markdown 回退正文 #tag", () => {
    expect(extractTagsFromContent("# 标题\n正文 #Tag #中文", "markdown")).toEqual(["tag", "中文"]);
  });

  it("富文本只读取 tag mark，忽略正文手打 #tag", () => {
    const doc = richText("手打 #手打 #窗口", [{ type: "tag", attrs: { tag: "窗口" } }]);
    expect(extractTagsFromContent(doc, "richText")).toEqual(["窗口"]);
  });

  it("富文本解析失败时返回空数组", () => {
    expect(extractTagsFromContent("not json", "richText")).toEqual([]);
  });
});

describe("appendTagToContent", () => {
  it("Markdown 写入 frontmatter tags 且不改正文", () => {
    const next = appendTagToContent("正文", "项目", "markdown");
    expect(readMarkdownTags(next)).toEqual({ tags: ["项目"], canonical: true });
    expect(next).toContain("正文");
  });

  it("Markdown 已有同名标签时不重复写入", () => {
    const content = markdown(["项目"]);
    expect(appendTagToContent(content, "项目", "markdown")).toBe(content);
  });

  it("Markdown 历史行内标签在首次写入时迁移到 frontmatter", () => {
    const next = appendTagToContent("正文 #旧标签", "新标签", "markdown");
    expect(readMarkdownTags(next)).toEqual({ tags: ["旧标签", "新标签"], canonical: true });
    expect(next).toContain("正文 #旧标签");
  });

  it("富文本追加带 tag mark 的标签段落", () => {
    const next = appendTagToContent(JSON.stringify({ type: "doc", content: [] }), "项目", "richText");
    const paragraph = JSON.parse(next).content.at(-1);
    expect(paragraph.content[0].text).toBe("#项目");
    expect(paragraph.content[0].marks).toEqual([{ type: "tag", attrs: { tag: "项目" } }]);
  });

  it("富文本已有同名 mark 时不重复追加", () => {
    const doc = richText("#工作", [{ type: "tag", attrs: { tag: "工作" } }]);
    expect(appendTagToContent(doc, "工作", "richText")).toBe(doc);
  });

  it("空富文本草稿也能写入标签", () => {
    const next = appendTagToContent("", "工作", "richText");
    expect(extractTagsFromContent(next, "richText")).toEqual(["工作"]);
  });

  it("富文本非法内容保持原文，不静默清空", () => {
    expect(appendTagToContent("not-json", "工作", "richText")).toBe("not-json");
  });
});

describe("removeTagFromContent", () => {
  it("Markdown 从 frontmatter 移除标签并保留空 tags 字段", () => {
    const next = removeTagFromContent(markdown(["工作", "项目"]), "工作", "markdown");
    expect(readMarkdownTags(next)).toEqual({ tags: ["项目"], canonical: true });
    expect(next).toContain("tags:");
  });

  it("Markdown 移除最后一个标签后写入 tags: []，正文手打标签不会复活", () => {
    const next = removeTagFromContent(markdown(["工作"], "正文 #手打"), "工作", "markdown");
    expect(readMarkdownTags(next)).toEqual({ tags: [], canonical: true });
  });

  it("Markdown 历史行内标签在移除时迁移剩余标签", () => {
    const next = removeTagFromContent("正文 #a #b", "a", "markdown");
    expect(readMarkdownTags(next)).toEqual({ tags: ["b"], canonical: true });
  });

  it("富文本只移除带 tag mark 的文本，手打标签保持不变", () => {
    const doc = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "手打 #工作" },
            { type: "text", text: "#工作", marks: [{ type: "tag", attrs: { tag: "工作" } }] },
          ],
        },
      ],
    });
    const parsed = JSON.parse(removeTagFromContent(doc, "工作", "richText"));
    expect(parsed.content[0].content).toEqual([{ type: "text", text: "手打 #工作" }]);
  });

  it("富文本移除整段标签后删掉空段落", () => {
    const doc = richText("#工作", [{ type: "tag", attrs: { tag: "工作" } }]);
    expect(JSON.parse(removeTagFromContent(doc, "工作", "richText")).content).toEqual([]);
  });

  it("无匹配标签时保持原文", () => {
    const content = "正文 #other";
    expect(removeTagFromContent(content, "tag", "markdown")).toBe(content);
  });
});

describe("writeMarkdownTags", () => {
  it("空列表也保留 tags 字段，避免回退正文行内标签", () => {
    const next = writeMarkdownTags("正文 #手打", []);
    expect(readMarkdownTags(next)).toEqual({ tags: [], canonical: true });
  });

  it("保留已有 frontmatter 其它字段", () => {
    const next = writeMarkdownTags("---\ntitle: Demo\n---\n\n正文", ["工作"]);
    expect(next).toContain("title: Demo");
    expect(readMarkdownTags(next).tags).toEqual(["工作"]);
  });

  it("重写时保留 frontmatter 中非字符串标签，不静默删除", () => {
    const next = writeMarkdownTags("---\ntags: [2024, work]\n---\n\n正文", ["work", "灵感"]);
    expect(next).toContain("2024");
    expect(readMarkdownTags(next).tags).toEqual(["work", "灵感"]);
  });
});

describe("stripTagTextFromRichText", () => {
  it("移除带 tag mark 的文本并删掉空段落", () => {
    const doc = JSON.stringify({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "正文" }] },
        { type: "paragraph", content: [{ type: "text", text: "#工作", marks: [{ type: "tag", attrs: { tag: "工作" } }] }] },
      ],
    });
    expect(JSON.parse(stripTagTextFromRichText(doc)).content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "正文" }] },
    ]);
  });
});
