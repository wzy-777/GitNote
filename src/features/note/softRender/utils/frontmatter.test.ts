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
    expect(note.slice(0, block?.to)).toBe("---\ntags: [工作]\ntitle: Demo\n---\n");
    expect(block?.summary).toContain("title: Demo");
    expect(block?.summary).toContain("tags: [工作]");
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

  it("没有 frontmatter 的普通文档不受影响", () => {
    const plain = "# 标题\n\n正文";
    expect(detectFrontmatter(plain)).toBeNull();
    const plan = planFor(plain, plain.length);
    expect(plan.widgets.some((widget) => widget.kind === "frontmatter")).toBe(false);
    expect(plan.marks.some((mark) => mark.cls === "cm-sr-h1")).toBe(true);
  });
});
