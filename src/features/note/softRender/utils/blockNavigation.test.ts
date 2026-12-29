import { GFM, parser } from "@lezer/markdown";
import { Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { buildSoftBlockEntries, resolveSoftBlockTarget } from "./blockNavigation";
import { planSoftRender } from "./plan";

const md = parser.configure([GFM]);
const fence = "`".repeat(3);

function docOf(text: string): Text {
  return Text.of(text.split("\n"));
}

function planFor(text: string, cursor = 0, selectionTo?: number) {
  return planSoftRender(md.parse(text), text, cursor, selectionTo);
}

function entriesFor(text: string) {
  return buildSoftBlockEntries(docOf(text), planFor(text).widgets);
}

function lineStart(text: string, line: number): number {
  return docOf(text).line(line).from;
}

function resolveFor(text: string, head: number, defaultHead: number, forward: boolean, entries = entriesFor(text)) {
  return resolveSoftBlockTarget(docOf(text), entries, head, defaultHead, forward);
}

const CODE = `before\n\n${fence}js\nconst a = 1;\nconst b = 2;\n${fence}\n\nafter`;
const TABLE = "before\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nafter";
const HR = "before\n\n---\n\nafter";
const FRONTMATTER = "---\ntitle: demo\ntags:\n  - a\n  - b\ncreated: 2026-01-01\n---\n\nafter one\nafter two";
const MERMAID = `before\n\n${fence}mermaid\ngraph TD;\nA-->B;\n${fence}\n\nafter`;
const MATH = "before\n\n$$\ny = x\n$$\n\nafter";

/** 落点必须真的让该块进入展开态（下一次 direction 处理才能逐行移动）。 */
function isExpandedAt(text: string, kind: string, pos: number): boolean {
  const plan = planFor(text, pos);
  if (kind === "math-block") return !plan.widgets.some((widget) => widget.kind === "math" && widget.mode === "block");
  if (kind === "frontmatter") return plan.marks.some((mark) => mark.cls === "cm-sr-frontmatter");
  return !plan.widgets.some((widget) => widget.kind === kind);
}

describe("buildSoftBlockEntries 围栏块", () => {
  it("围栏代码块：向下进入首行正文 caret，向上进入末行正文（闭围栏上一行）", () => {
    const [entry] = entriesFor(CODE);
    expect(entry).toMatchObject({
      kind: "codeblock",
      from: lineStart(CODE, 3),
      to: docOf(CODE).line(6).to,
      firstLine: 3,
      lastLine: 6,
      enterDown: lineStart(CODE, 4),
      enterUp: lineStart(CODE, 5),
    });
    expect(entry && isExpandedAt(CODE, "codeblock", entry.enterDown)).toBe(true);
    expect(entry && isExpandedAt(CODE, "codeblock", entry.enterUp)).toBe(true);
  });

  it("空代码块回退到围栏内部位置，仍能展开", () => {
    const text = `before\n\n${fence}js\n${fence}\n\nafter`;
    const [entry] = entriesFor(text);
    expect(entry?.enterDown).toBeGreaterThan(entry?.from ?? 0);
    expect(entry?.enterDown).toBeLessThan(entry?.to ?? 0);
    expect(entry && isExpandedAt(text, "codeblock", entry.enterDown)).toBe(true);
    expect(entry && isExpandedAt(text, "codeblock", entry.enterUp)).toBe(true);
  });

  it("Mermaid 与代码块同构，携带首行正文 caret", () => {
    const [entry] = entriesFor(MERMAID);
    expect(entry?.kind).toBe("mermaid");
    expect(entry?.enterDown).toBe(lineStart(MERMAID, 4));
    expect(entry?.enterUp).toBe(lineStart(MERMAID, 5));
    expect(entry && isExpandedAt(MERMAID, "mermaid", entry.enterDown)).toBe(true);
    expect(entry && isExpandedAt(MERMAID, "mermaid", entry.enterUp)).toBe(true);
  });
});

describe("buildSoftBlockEntries 块级元素", () => {
  it("表格：首行/末行行首都严格落在 (from, to) 内", () => {
    const [entry] = entriesFor(TABLE);
    expect(entry).toMatchObject({
      kind: "table",
      from: lineStart(TABLE, 3),
      firstLine: 3,
      lastLine: 5,
      enterDown: lineStart(TABLE, 3) + 1,
      enterUp: lineStart(TABLE, 5),
    });
    expect(entry && isExpandedAt(TABLE, "table", entry.enterDown)).toBe(true);
    expect(entry && isExpandedAt(TABLE, "table", entry.enterUp)).toBe(true);
  });

  it("分割线（单行）上下都落到行内位置", () => {
    const [entry] = entriesFor(HR);
    expect(entry).toMatchObject({
      kind: "hr",
      from: lineStart(HR, 3),
      to: docOf(HR).line(3).to,
      enterDown: lineStart(HR, 3) + 1,
      enterUp: lineStart(HR, 3) + 1,
    });
    expect(entry && isExpandedAt(HR, "hr", entry.enterDown)).toBe(true);
  });

  it("frontmatter：末行识别不受 to 含闭合行换行影响", () => {
    const [entry] = entriesFor(FRONTMATTER);
    expect(entry).toMatchObject({
      kind: "frontmatter",
      from: 0,
      firstLine: 1,
      lastLine: 7,
      enterDown: 1,
      enterUp: lineStart(FRONTMATTER, 7),
    });
    expect(entry && isExpandedAt(FRONTMATTER, "frontmatter", entry.enterDown)).toBe(true);
    expect(entry && isExpandedAt(FRONTMATTER, "frontmatter", entry.enterUp)).toBe(true);
  });

  it("块级公式使用闭区间激活位置；行内公式/任务钩子/列表标记不计入", () => {
    // 说明：仅 math-block 使用闭区间，其余块均保证严格落在 (from, to) 内。
    const mathEntries = entriesFor(MATH);
    expect(mathEntries).toHaveLength(1);
    expect(mathEntries[0]).toMatchObject({
      kind: "math-block",
      enterDown: lineStart(MATH, 3),
      enterUp: lineStart(MATH, 5),
    });
    expect(isExpandedAt(MATH, "math-block", mathEntries[0]?.enterDown ?? -1)).toBe(true);
    expect(isExpandedAt(MATH, "math-block", mathEntries[0]?.enterUp ?? -1)).toBe(true);
    expect(entriesFor("行内 $x$ 公式\n\n- [ ] 任务")).toHaveLength(0);
  });
});

describe("buildSoftBlockEntries 排除项", () => {
  it("编辑态代码块（顶栏/滚动条）不产生导航条目", () => {
    const cursor = lineStart(CODE, 4);
    const plan = planFor(CODE, cursor);
    expect(plan.widgets.some((widget) => widget.kind === "codeblock-edit-header")).toBe(true);
    expect(buildSoftBlockEntries(docOf(CODE), plan.widgets)).toHaveLength(0);
  });
});

describe("resolveSoftBlockTarget", () => {
  it("普通逐行移动未跨块时返回 null", () => {
    const entries = entriesFor(CODE);
    // 末行 after → 倒数第二行（空行），默认落点仍在块下方。
    const head = lineStart(CODE, 8);
    const defaultHead = lineStart(CODE, 7);
    expect(resolveFor(CODE, head, defaultHead, false, entries)).toBeNull();
    // 首行 before → 空行，仍在块上方。
    expect(resolveFor(CODE, 0, lineStart(CODE, 2), true, entries)).toBeNull();
  });

  it("从块下方按上：默认跳过整块时落到块内末行；向下对称落到首行", () => {
    const entries = entriesFor(CODE);
    const upHead = lineStart(CODE, 7);
    expect(resolveFor(CODE, upHead, lineStart(CODE, 2), false, entries)).toBe(lineStart(CODE, 5));
    const downHead = lineStart(CODE, 2);
    expect(resolveFor(CODE, downHead, lineStart(CODE, 8), true, entries)).toBe(lineStart(CODE, 4));
  });

  it("默认落点恰在块路径上时同样接管，避免停在折叠边界", () => {
    const entries = entriesFor(HR);
    const hrFrom = lineStart(HR, 3);
    expect(resolveFor(HR, lineStart(HR, 2), hrFrom, true, entries)).toBe(hrFrom + 1);
    expect(resolveFor(HR, lineStart(HR, 4), hrFrom, false, entries)).toBe(hrFrom + 1);
  });

  it("frontmatter：从 after two 逐步上行，先经空行再进入闭合行", () => {
    const entries = entriesFor(FRONTMATTER);
    const afterTwo = lineStart(FRONTMATTER, 10);
    const afterOne = lineStart(FRONTMATTER, 9);
    const blank = lineStart(FRONTMATTER, 8);
    expect(resolveFor(FRONTMATTER, afterTwo, afterOne, false, entries)).toBeNull();
    expect(resolveFor(FRONTMATTER, afterOne, blank, false, entries)).toBeNull();
    expect(resolveFor(FRONTMATTER, blank, 0, false, entries)).toBe(lineStart(FRONTMATTER, 7));
  });

  it("同时跨过多个块时只进入离光标最近的那个", () => {
    const text = `a\n\n${fence}\nx\n${fence}\n\n---\n\nb`;
    const entries = entriesFor(text);
    expect(entries.map((entry) => entry.kind)).toEqual(["codeblock", "hr"]);
    const head = lineStart(text, 9);
    const target = resolveFor(text, head, 0, false, entries);
    expect(target).toBe(entries[1]?.enterUp);
  });

  it("默认目标没有移动或方向不符时不接管", () => {
    const entries = entriesFor(CODE);
    const head = lineStart(CODE, 7);
    expect(resolveFor(CODE, head, head, false, entries)).toBeNull();
    expect(resolveFor(CODE, head, 0, true, entries)).toBeNull();
  });
});

describe("resolveSoftBlockTarget 单行与边界行", () => {
  it("单行 hr 光标停在自身边界时交回默认逻辑，不横向重展开", () => {
    const entries = entriesFor(HR);
    const hr = entries[0];
    if (!hr) throw new Error("hr entry missing");
    const hrTo = docOf(HR).line(3).to;
    expect(resolveFor(HR, hr.from, lineStart(HR, 4), true, entries)).toBeNull();
    expect(resolveFor(HR, hrTo, lineStart(HR, 2), false, entries)).toBeNull();
  });

  it("空围栏代码块光标停在闭围栏行尾时向上进入开围栏行内", () => {
    const text = `para\n\n${fence}js\n${fence}`;
    const entries = entriesFor(text);
    const entry = entries[0];
    if (!entry) throw new Error("empty fenced entry missing");
    const target = resolveFor(text, entry.to, lineStart(text, 2), false, entries);
    expect(target).toBe(lineStart(text, 3) + 1);
    expect(target && isExpandedAt(text, "codeblock", target)).toBe(true);
  });

  it("多行表格在首/末行边界处纵向进入相邻源码行，而不是横向重展开", () => {
    const entries = entriesFor(TABLE);
    const table = entries[0];
    if (!table) throw new Error("table entry missing");
    expect(resolveFor(TABLE, table.from, lineStart(TABLE, 7), true, entries)).toBe(lineStart(TABLE, 4));
    expect(resolveFor(TABLE, table.to, lineStart(TABLE, 2), false, entries)).toBe(lineStart(TABLE, 4));
  });

  it("frontmatter 起点向下进入正文首行，而不是停在首行行内", () => {
    const entries = entriesFor(FRONTMATTER);
    expect(resolveFor(FRONTMATTER, 0, lineStart(FRONTMATTER, 10), true, entries)).toBe(lineStart(FRONTMATTER, 2));
  });

  it("多行代码块光标停在闭合围栏行尾时仍向上进入末行正文", () => {
    const entries = entriesFor(CODE);
    const closingEnd = docOf(CODE).line(6).to;
    expect(resolveFor(CODE, closingEnd, lineStart(CODE, 2), false, entries)).toBe(lineStart(CODE, 5));
  });
});
