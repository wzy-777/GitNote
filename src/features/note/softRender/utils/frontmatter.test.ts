import { GFM, parser } from "@lezer/markdown";
import { describe, expect, it } from "vitest";
import { detectFrontmatter } from "./frontmatter";
import { planSoftRender } from "./plan";

const md = parser.configure([GFM]);

function planFor(text: string, cursor: number) {
  return planSoftRender(md.parse(text), text, cursor);
}

describe("软渲染 frontmatter 折叠", () => {
  const note = "---\ntags: [工作]\ntitle: Demo\n---\n\n# 未命名\n";

  it("识别 frontmatter 范围并生成属性摘要", () => {
    const block = detectFrontmatter(note);
    expect(block).not.toBeNull();
    expect(block?.from).toBe(0);
    expect(note.slice(0, block?.to)).toBe("---\ntags: [工作]\ntitle: Demo\n---");
    expect(block?.summary).toContain("title: Demo");
    expect(block?.summary).toContain("tags: [工作]");
  });

  it("范围不含闭合行换行：紧随的源码空行保持独立并且仍标记为空行", () => {
    const block = detectFrontmatter(note);
    expect(note[block?.to ?? 0]).toBe("\n");
    const blankLineStart = (block?.to ?? 0) + 1;
    const plan = planFor(note, note.length);
    expect(plan.gaps.some((gap) => gap.pos === blankLineStart && gap.cls.startsWith("cm-sr-blank"))).toBe(true);
  });

  it("光标停在闭合行行尾仍保持展开，越过换行进入下一行后折叠", () => {
    const block = detectFrontmatter(note);
    const closingEnd = block?.to ?? 0;
    expect(planFor(note, closingEnd).widgets.some((widget) => widget.kind === "frontmatter")).toBe(false);
    expect(planFor(note, closingEnd + 1).widgets.some((widget) => widget.kind === "frontmatter")).toBe(true);
  });

  it("光标在外部时折叠为 frontmatter widget，不渲染 YAML 为标题/分割线", () => {
    const plan = planFor(note, note.length);
    expect(plan.widgets.some((widget) => widget.kind === "frontmatter")).toBe(true);
    expect(plan.marks.some((mark) => mark.cls === "cm-sr-h2")).toBe(false);
    expect(plan.widgets.some((widget) => widget.kind === "hr")).toBe(false);
    expect(plan.marks.some((mark) => mark.cls === "cm-sr-h1")).toBe(true);
  });

  it("光标进入 frontmatter 时展开源码并标记为 frontmatter", () => {
    const plan = planFor(note, 6);
    expect(plan.widgets.some((widget) => widget.kind === "frontmatter")).toBe(false);
    expect(plan.marks.some((mark) => mark.cls === "cm-sr-frontmatter")).toBe(true);
    expect(plan.marks.some((mark) => mark.cls === "cm-sr-h2")).toBe(false);
  });

  it("块状列表 tags 也能在摘要中展示真实标签值", () => {
    const block = "---\ntitle: Demo\ntags:\n  - work\n  - 读书\naliases:\n  - 别名\n---\n\n正文";
    const summary = detectFrontmatter(block)?.summary ?? "";
    expect(summary).toContain("title: Demo");
    expect(summary).toContain("tags: [work, 读书]");
    expect(summary).toContain("aliases: [别名]");
    expect(summary).not.toContain("…");
  });

  it("空 tags 显示 []，没有值时才显示省略号", () => {
    expect(detectFrontmatter("---\ntags: []\n---\n正文")?.summary).toBe("tags: []");
    expect(detectFrontmatter("---\ntitle:\n---\n正文")?.summary).toBe("title: …");
  });

  it("非法 YAML 回退逐行摘要", () => {
    const summary = detectFrontmatter("---\ntitle: [未闭合\ntags: [工作]\n---\n正文")?.summary ?? "";
    expect(summary).toContain("tags: [工作]");
  });

  it("没有 frontmatter 的普通文档不受影响", () => {
    const plain = "# 标题\n\n正文";
    expect(detectFrontmatter(plain)).toBeNull();
    const plan = planFor(plain, plain.length);
    expect(plan.widgets.some((widget) => widget.kind === "frontmatter")).toBe(false);
    expect(plan.marks.some((mark) => mark.cls === "cm-sr-h1")).toBe(true);
  });
});
