import { describe, expect, it } from "vitest";
import { readMarkdownTags } from "@/features/wiki/utils/tagContent";
import { markdownToRichTextJson, richTextJsonToMarkdown } from "./markdownConversion";

interface JsonNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>;
  content?: JsonNode[];
}

function parse(content: string): JsonNode {
  return JSON.parse(markdownToRichTextJson(content)) as JsonNode;
}

function textsOf(node: JsonNode | undefined): string[] {
  if (!node) return [];
  return [
    ...(node.type === "text" && node.text ? [node.text] : []),
    ...(node.content ?? []).flatMap(textsOf),
  ];
}

describe("markdownToRichTextJson", () => {
  it("把标题与段落转为 TipTap JSON", () => {
    const doc = parse("# 标题\n\n正文段落");
    expect(doc.type).toBe("doc");
    expect(doc.content?.[0]?.type).toBe("heading");
    expect(doc.content?.[0]?.attrs?.level).toBe(1);
    expect(doc.content?.[1]?.type).toBe("paragraph");
  });

  it("解析无序列表", () => {
    const doc = parse("- 甲\n- 乙");
    expect(doc.content?.[0]?.type).toBe("bulletList");
    expect(doc.content?.[0]?.content).toHaveLength(2);
  });

  it("空内容仍返回合法 doc", () => {
    const doc = parse("");
    expect(doc.type).toBe("doc");
  });

  it("frontmatter 只提供标签，不会作为正文渲染", () => {
    const doc = parse("---\ntags: [工作]\n---\n\n# 标题\n\n正文");
    expect(textsOf(doc)).not.toContain("tags: [工作]");
    expect(textsOf(doc)).toContain("#工作");
  });
});

describe("richTextJsonToMarkdown", () => {
  it("把 TipTap JSON 序列化为 Markdown", () => {
    const markdown = richTextJsonToMarkdown(markdownToRichTextJson("# 标题\n\n正文段落"));

    expect(markdown).toContain("# 标题");
    expect(markdown).toContain("正文段落");
  });

  it("非法 JSON 兜底为空文档", () => {
    expect(richTextJsonToMarkdown("not-json").trim()).toBe("");
  });

  it("双链与标签 md → JSON → md 完整往返，无 span 噪音", () => {
    const source = "见 [[项目计划]] 与 [[A|别名]]，以及 #bug 和 #项目/子页";
    const roundTripped = richTextJsonToMarkdown(markdownToRichTextJson(source));

    expect(roundTripped).toContain("[[项目计划]]");
    expect(roundTripped).toContain("[[A|别名]]");
    expect(readMarkdownTags(roundTripped).tags).toEqual(["bug", "项目/子页"]);
    // 历史正文里的 #tag 会迁入 frontmatter 标签，正文不再保留第二份文本。
    expect(roundTripped.match(/#bug/g)).toBeNull();
    expect(roundTripped.match(/#项目\/子页/g)).toBeNull();
    expect(roundTripped).not.toContain("data-wiki-target");
    expect(roundTripped).not.toContain("data-tag");
    expect(roundTripped).not.toContain("<span");
  });

  it("标签往返幂等：正文不累积重复的 #tag", () => {
    const first = richTextJsonToMarkdown(markdownToRichTextJson("---\ntags: [bug]\n---\n\n# 标题\n\n正文"));
    const secondJson = markdownToRichTextJson(first);
    const second = richTextJsonToMarkdown(secondJson);
    const thirdJson = markdownToRichTextJson(second);

    expect(textsOf(JSON.parse(secondJson) as JsonNode).filter((text) => text === "#bug")).toHaveLength(1);
    expect(textsOf(JSON.parse(thirdJson) as JsonNode).filter((text) => text === "#bug")).toHaveLength(1);
    expect(second).toContain("tags:");
  });
});

describe("字符样式与 Markdown 的边界", () => {
  it("导出 Markdown 时颜色 / 字号 / 字体标记被剥离，不残留 HTML", () => {
    const json = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "重点句",
              marks: [
                { type: "fgStyle", attrs: { value: "danger" } },
                { type: "sizeStyle", attrs: { value: "lg" } },
                { type: "fontStyle", attrs: { value: "mono" } },
              ],
            },
          ],
        },
      ],
    });
    const markdown = richTextJsonToMarkdown(json);

    expect(markdown).toContain("重点句");
    // tiptap-markdown 对没有 markdown spec 的 mark 会回退成输出原始 HTML，必须显式声明为无标记
    expect(markdown).not.toMatch(/<span/);
    expect(markdown).not.toMatch(/class="rt-/);
    expect(markdown).not.toMatch(/style=/);
  });

  it("非法档位不影响导出（回退为纯文本）", () => {
    const json = JSON.stringify({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "正文", marks: [{ type: "fgStyle", attrs: { value: "purple" } }] }] }],
    });
    const markdown = richTextJsonToMarkdown(json);
    expect(markdown).toContain("正文");
    expect(markdown).not.toMatch(/rt-fg-/);
  });
});
