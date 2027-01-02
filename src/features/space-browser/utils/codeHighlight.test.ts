import type { Root } from "hast";
import { describe, expect, it } from "vitest";
import { capSource, hastToLines, highlightSource, MAX_LINE_CHARS, MAX_VIEW_CHARS, MAX_VIEW_LINES, normalizeLineEndings, plainLines } from "./codeHighlight";

describe("plainLines", () => {
  it("按换行拆行并保留空行", () => {
    expect(plainLines("")).toEqual([[]]);
    expect(plainLines("a\n\nb\n")).toEqual([[{ text: "a", className: null }], [], [{ text: "b", className: null }], []]);
  });

  it("CRLF / CR 换行统一为 LF，不残留回车", () => {
    expect(plainLines("a\r\nb\rc")).toEqual([[{ text: "a", className: null }], [{ text: "b", className: null }], [{ text: "c", className: null }]]);
    expect(normalizeLineEndings("a\r\nb\rc")).toBe("a\nb\nc");
  });
});

describe("hastToLines", () => {
  it("按换行拆分高亮节点并保留嵌套语义类", () => {
    const root = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "span",
          properties: { className: ["hljs-keyword"] },
          children: [{ type: "text", value: "const" }],
        },
        { type: "text", value: " a = 1\nconst b = " },
        {
          type: "element",
          tagName: "span",
          properties: { className: ["hljs-title", "function_"] },
          children: [{ type: "text", value: "run" }],
        },
        { type: "comment", value: "ignored" },
        { type: "text", value: "()\n" },
      ],
    } as unknown as Root;
    expect(hastToLines(root)).toEqual([
      [
        { text: "const", className: "hljs-keyword" },
        { text: " a = 1", className: null },
      ],
      [
        { text: "const b = ", className: null },
        { text: "run", className: "hljs-title function_" },
        { text: "()", className: null },
      ],
      [],
    ]);
  });

});

describe("hastToLines 字符串 className", () => {
  it("支持字符串 className 与空 class", () => {
    const root = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "span",
          properties: { className: "hljs-string" },
          children: [{ type: "text", value: "'x'" }],
        },
        {
          type: "element",
          tagName: "span",
          properties: {},
          children: [{ type: "text", value: " " }],
        },
      ],
    } as unknown as Root;
    expect(hastToLines(root)).toEqual([
      [
        { text: "'x'", className: "hljs-string" },
        { text: " ", className: null },
      ],
    ]);
  });
});

describe("capSource", () => {
  it("正常大小源码原样返回并统一换行", () => {
    expect(capSource("a\r\nb")).toEqual({ text: "a\nb", truncated: false });
  });

  it("超过行数上限时只保留前 MAX_VIEW_LINES 行并标记截断", () => {
    const source = Array.from({ length: MAX_VIEW_LINES + 1 }, (_, index) => `line ${index + 1}`).join("\n");
    const capped = capSource(source);
    expect(capped.truncated).toBe(true);
    expect(capped.text.split("\n")).toHaveLength(MAX_VIEW_LINES);
    expect(capped.text.endsWith(`line ${MAX_VIEW_LINES}`)).toBe(true);
    expect(capped.text).not.toContain(`line ${MAX_VIEW_LINES + 1}`);
  });

  it("单行超长压缩文件按单行字符上限裁剪并标记截断", () => {
    const capped = capSource("x".repeat(MAX_LINE_CHARS + 100));
    expect(capped.truncated).toBe(true);
    expect(capped.text).toHaveLength(MAX_LINE_CHARS + 1);
    expect(capped.text.endsWith("…")).toBe(true);
  });

  it("多行总字符超过预算时按总字符上限裁剪", () => {
    const line = "y".repeat(MAX_LINE_CHARS);
    const source = Array.from({ length: Math.ceil(MAX_VIEW_CHARS / MAX_LINE_CHARS) + 3 }, () => line).join("\n");
    const capped = capSource(source);
    expect(capped.truncated).toBe(true);
    expect(capped.text.length).toBeLessThanOrEqual(MAX_VIEW_CHARS);
  });
});

describe("highlightSource", () => {
  it("对支持的语言输出带 hljs 语义类的高亮行", async () => {
    const source = "const answer = 42;\nconsole.log(answer);";
    const lines = await highlightSource(source, "typescript");
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.map((token) => token.text).join("")).join("\n")).toBe(source);
    expect(lines[0]?.some((token) => token.className?.includes("hljs-keyword"))).toBe(true);
  });

  it("Markdown 文本同样可高亮", async () => {
    const lines = await highlightSource("# Title\n\n**bold**", "markdown");
    expect(lines).toHaveLength(3);
    expect(lines.flat().some((token) => token.className !== null)).toBe(true);
  });

  it("未指定语言或语言不受支持时回退纯文本", async () => {
    expect(await highlightSource("plain text", null)).toEqual(plainLines("plain text"));
    expect(await highlightSource("plain text", "not-a-language")).toEqual(plainLines("plain text"));
  });
});
