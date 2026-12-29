import type { SyntaxNode, Tree } from "@lezer/common";
import type { SoftRenderPlan, TextRange } from "../types";
import { createRangeIndex, isActiveRange, type RangeIndex } from "./ranges";
import {
  planBlockquote,
  planFencedCode,
  planHeading,
  planHr,
  planList,
  planSetextHeading,
  planTable,
} from "./blocks";
import { planEscape, planImage, planInlineCode, planLink, planMarkedPair, planTaskMarker } from "./inline";
import { findAutolinks } from "./autolink";
import { findMathRanges } from "./math";
import { planFootnotes } from "./footnotes";
import { detectFrontmatter } from "./frontmatter";

type NodeHandler = (
  node: SyntaxNode,
  doc: string,
  cursor: number,
  plan: SoftRenderPlan,
  selectionTo?: number,
) => void;

const NODE_HANDLERS: Record<string, NodeHandler> = {
  ATXHeading1: planHeading,
  ATXHeading2: planHeading,
  ATXHeading3: planHeading,
  ATXHeading4: planHeading,
  ATXHeading5: planHeading,
  ATXHeading6: planHeading,
  SetextHeading1: planSetextHeading,
  SetextHeading2: planSetextHeading,
  StrongEmphasis: (n, _d, _c, p) => planMarkedPair(n, "EmphasisMark", "cm-sr-strong", p),
  Emphasis: (n, _d, _c, p) => planMarkedPair(n, "EmphasisMark", "cm-sr-em", p),
  Strikethrough: (n, _d, _c, p) => planMarkedPair(n, "StrikethroughMark", "cm-sr-strike", p),
  InlineCode: planInlineCode,
  Escape: planEscape,
  FencedCode: planFencedCode,
  Blockquote: planBlockquote,
  BulletList: (n, d, _c, p) => planList(n, d, p, "bullet"),
  OrderedList: (n, d, _c, p) => planList(n, d, p, "ordered"),
  Image: planImage,
  Link: planLink,
  TaskMarker: planTaskMarker,
  HorizontalRule: planHr,
  Table: planTable,
};

/** 生成 Markdown 软渲染计划：源码保持原样，仅用 decoration/widget 覆盖显示。 */
export function planSoftRender(tree: Tree, doc: string, cursor: number, selectionTo?: number): SoftRenderPlan {
  const plan = createEmptyPlan();
  const frontmatter = detectFrontmatter(doc);
  // to 指向闭合行末尾（不含换行）；激活区间放宽到换行之后，光标停在闭合行行尾时仍保持展开。
  const frontmatterExpanded = frontmatter
    ? isActiveRange(frontmatter.from, frontmatter.to + 1, cursor, selectionTo)
    : false;
  const hiddenRanges: TextRange[] = [
    ...collectNodeRanges(tree, ["FencedCode", "CodeBlock", "InlineCode"]),
    ...(frontmatter ? [{ from: frontmatter.from, to: frontmatter.to }] : []),
  ];
  const linkRanges = collectNodeRanges(tree, ["Link"]);
  planWikiLinks(doc, plan, createRangeIndex(hiddenRanges));
  planMathAndAutolink(doc, cursor, plan, hiddenRanges, linkRanges, selectionTo);
  planFootnotes(doc, plan, {
    protectedRanges: [...hiddenRanges, ...plan.wikiRanges, ...plan.mathRanges],
    imageRanges: collectNodeRanges(tree, ["Image"]),
    escapeRanges: collectNodeRanges(tree, ["Escape"]),
    linkRanges,
    // 光标所在表格保持源码编辑：其中的引用计入编号但不做替换（所见即所得）。
    revealRanges: collectNodeRanges(tree, ["Table"]).filter((table) =>
      isActiveRange(table.from, table.to, cursor, selectionTo),
    ),
  }, cursor, selectionTo);
  const protectedIndex = createRangeIndex([...plan.wikiRanges, ...plan.mathRanges]);
  const avoid = frontmatter ? { from: frontmatter.from, to: frontmatter.to } : null;
  if (frontmatter && frontmatterExpanded) {
    plan.marks.push({ from: frontmatter.from, to: frontmatter.to, cls: "cm-sr-frontmatter" });
  } else if (frontmatter) {
    plan.widgets.push({
      kind: "frontmatter",
      from: frontmatter.from,
      to: frontmatter.to,
      value: frontmatter.summary,
    });
  }
  walk(tree.topNode, doc, cursor, plan, selectionTo, protectedIndex, avoid);
  planBlankLines(doc, plan, hiddenRanges);
  return plan;
}

function createEmptyPlan(): SoftRenderPlan {
  return { marks: [], hides: [], widgets: [], blocks: [], gaps: [], wikiRanges: [], mathRanges: [] };
}

/**
 * 标记章节空行：空行保持完整行高（回车新建的空行要占满一整行），
 * 仅在相邻行/标题处由 CSS 调整块间距，使软渲染与预览的标题节奏保持一致。
 * 代码块内的空行由围栏卡片渲染，不打软渲染空行标记。
 */
function planBlankLines(doc: string, plan: SoftRenderPlan, codeRanges: TextRange[]): void {
  const codeIndex = createRangeIndex(codeRanges);
  let lineStart = 0;
  while (lineStart <= doc.length) {
    const newline = doc.indexOf("\n", lineStart);
    const lineEnd = newline === -1 ? doc.length : newline;
    if (doc.slice(lineStart, lineEnd).trim() === "" && !codeIndex.contains(lineStart, lineEnd)) {
      plan.gaps.push({ pos: lineStart, cls: blankLineClass(doc, lineStart) });
    }
    if (newline === -1) break;
    lineStart = newline + 1;
  }
}

/** 空行后面紧跟 ATX 标题时用标题间距（1.2em），否则用正文块间距（0.6em），与预览一致。 */
function blankLineClass(doc: string, from: number): string {
  const contentStart = nextNonBlankLineStart(doc, from);
  if (contentStart < 0) return "cm-sr-blank";
  const newline = doc.indexOf("\n", contentStart);
  const content = doc.slice(contentStart, newline === -1 ? doc.length : newline);
  return /^#{1,6}\s/.test(content) ? "cm-sr-blank-heading" : "cm-sr-blank";
}

function nextNonBlankLineStart(doc: string, from: number): number {
  let start = from;
  while (start <= doc.length) {
    const newline = doc.indexOf("\n", start);
    const end = newline === -1 ? doc.length : newline;
    if (doc.slice(start, end).trim() !== "") return start;
    if (newline === -1) return -1;
    start = newline + 1;
  }
  return -1;
}

const WIKI_LINK_RE = /\[\[([^\]\n|]+)(?:\|([^\]\n]+?))?\]\]/g;

/** 收集指定类型语法节点的完整范围；命中后不再深入子节点（子范围已被覆盖）。 */
function collectNodeRanges(tree: Tree, nodeNames: readonly string[]): TextRange[] {
  const wanted = new Set(nodeNames);
  const ranges: TextRange[] = [];
  function collect(node: SyntaxNode): void {
    if (wanted.has(node.name)) {
      ranges.push({ from: node.from, to: node.to });
      return;
    }
    for (let child = node.firstChild; child; child = child.nextSibling) collect(child);
  }
  collect(tree.topNode);
  return ranges;
}

function planWikiLinks(doc: string, plan: SoftRenderPlan, codeIndex: RangeIndex): void {
  for (const match of doc.matchAll(WIKI_LINK_RE)) {
    const from = match.index ?? 0;
    const to = from + match[0].length;
    if (codeIndex.contains(from, to)) continue;
    addWikiLink(plan, from, match[0].length, match[1] ?? "", match[2]);
  }
}

function addWikiLink(
  plan: SoftRenderPlan,
  from: number,
  length: number,
  rawTarget: string,
  alias: string | undefined,
): void {
  const to = from + length;
  const target = rawTarget.trim();
  const aliasStart = alias === undefined ? -1 : from + 2 + rawTarget.length + 1;
  const labelFrom = alias === undefined ? from + 2 : aliasStart;
  const labelTo = to - 2;
  if (!target || labelFrom >= labelTo) return;
  plan.hides.push({ from, to: from + 2, reveal: false });
  if (alias !== undefined) plan.hides.push({ from: from + 2, to: aliasStart, reveal: false });
  plan.hides.push({ from: to - 2, to, reveal: false });
  plan.marks.push({
    from: labelFrom,
    to: labelTo,
    cls: "cm-sr-wikilink",
    attrs: { "data-sr-target": target },
  });
  plan.wikiRanges.push({ from, to });
}

function planMathAndAutolink(
  doc: string,
  cursor: number,
  plan: SoftRenderPlan,
  codeRanges: TextRange[],
  linkRanges: TextRange[],
  selectionTo?: number,
): void {
  const baseIndex = createRangeIndex([...codeRanges, ...linkRanges, ...plan.wikiRanges]);
  const mathRanges = findMathRanges(doc, baseIndex);
  for (const range of mathRanges) {
    plan.mathRanges.push({ from: range.from, to: range.to });
    if (activeMathRange(range.from, range.to, cursor, selectionTo)) continue;
    plan.widgets.push({
      kind: "math",
      from: range.from,
      to: range.to,
      value: range.source,
      mode: range.mode,
    });
  }
  const autolinkIndex = createRangeIndex([...codeRanges, ...linkRanges, ...plan.wikiRanges, ...plan.mathRanges]);
  for (const link of findAutolinks(doc, autolinkIndex)) {
    plan.marks.push({
      from: link.from,
      to: link.to,
      cls: "cm-sr-autolink",
      attrs: { "data-sr-href": link.href },
    });
  }
}

function activeMathRange(from: number, to: number, cursor: number, selectionTo?: number): boolean {
  if (selectionTo === undefined) return cursor >= from && cursor <= to;
  const start = Math.min(cursor, selectionTo);
  const end = Math.max(cursor, selectionTo);
  return start <= to && end >= from;
}

function walk(
  node: SyntaxNode,
  doc: string,
  cursor: number,
  plan: SoftRenderPlan,
  selectionTo: number | undefined,
  protectedIndex: RangeIndex,
  avoid: TextRange | null = null,
): void {
  if (protectedIndex.contains(node.from, node.to)) return;
  if (avoid && node.from >= avoid.from && node.to <= avoid.to) return;
  const overlapsAvoid = Boolean(avoid && node.from < avoid.to && node.to > avoid.from);
  const handler = NODE_HANDLERS[node.name];
  if (handler && !overlapsAvoid) handler(node, doc, cursor, plan, selectionTo);
  for (let child = node.firstChild; child; child = child.nextSibling) {
    walk(child, doc, cursor, plan, selectionTo, protectedIndex, avoid);
  }
}
