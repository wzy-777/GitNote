import type { Line, Text } from "@codemirror/state";
import type { WidgetRange } from "../types";

/** 会折叠成多行块 widget 的软渲染元素（纵向移动需按源码行进入，不能整块跳过）。 */
export type SoftBlockKind = "codeblock" | "mermaid" | "table" | "hr" | "frontmatter" | "math-block";

export interface SoftBlockEntry {
  kind: SoftBlockKind;
  from: number;
  to: number;
  firstLine: number;
  lastLine: number;
  /** 从块上方按下时进入的源码位置（严格/闭区间激活语义已由 build 保证）。 */
  enterDown: number;
  /** 从块下方按上时进入的源码位置。 */
  enterUp: number;
}

/** 编辑器 StateField 提供给导航 keymap 的最小状态。 */
export interface SoftBlockFieldState {
  blocks: readonly SoftBlockEntry[];
}

const STRICT_BLOCK_KINDS: ReadonlySet<WidgetRange["kind"]> = new Set([
  "codeblock",
  "mermaid",
  "table",
  "hr",
  "frontmatter",
]);

/** 从同一份 plan widget 生成纵向导航条目：排除编辑态代码块顶栏/滚动条与行内公式。 */
export function buildSoftBlockEntries(doc: Text, widgets: readonly WidgetRange[]): SoftBlockEntry[] {
  const entries: SoftBlockEntry[] = [];
  for (const widget of widgets) {
    const kind = blockKindOf(widget);
    if (!kind) continue;
    const entry = toEntry(doc, widget, kind);
    if (entry) entries.push(entry);
  }
  return entries;
}

export function resolveSoftBlockTarget(
  doc: Text,
  entries: readonly SoftBlockEntry[],
  head: number,
  defaultHead: number,
  forward: boolean,
): number | null {
  if (defaultHead === head || entries.length === 0) return null;
  let best: SoftBlockEntry | null = null;
  for (const entry of entries) {
    if (!crosses(entry, head, defaultHead, forward)) continue;
    best = nearest(best, entry, forward);
  }
  if (!best) return null;
  const target = forward ? best.enterDown : best.enterUp;
  if (forward ? target <= head : target >= head) return null;
  return adjustSameLineTarget(doc, best, head, target, forward);
}

/** 目标与光标同行时（如表格首/末行边界）：改落相邻块内行；单行块没有相邻行则交回默认逻辑。 */
function adjustSameLineTarget(
  doc: Text,
  entry: SoftBlockEntry,
  head: number,
  target: number,
  forward: boolean,
): number | null {
  const headLine = doc.lineAt(head).number;
  if (doc.lineAt(target).number !== headLine) return target;
  const adjacent = forward ? headLine + 1 : headLine - 1;
  if (adjacent < entry.firstLine || adjacent > entry.lastLine) return null;
  const adjusted = positionOnLine(doc, adjacent, entry);
  if (forward ? adjusted <= head : adjusted >= head) return null;
  return doc.lineAt(adjusted).number === headLine ? null : adjusted;
}

/** 块内某源码行的激活落点：严格块夹到 (from, to)，块级公式使用闭区间。 */
function positionOnLine(doc: Text, lineNumber: number, entry: SoftBlockEntry): number {
  const lineStart = doc.line(lineNumber).from;
  return entry.kind === "math-block"
    ? clampPos(lineStart, entry.from, entry.to)
    : strictPos(lineStart, entry.from, entry.to);
}

function blockKindOf(widget: WidgetRange): SoftBlockKind | null {
  if (widget.kind === "math") return widget.mode === "block" ? "math-block" : null;
  return STRICT_BLOCK_KINDS.has(widget.kind) ? (widget.kind as SoftBlockKind) : null;
}

function toEntry(doc: Text, widget: WidgetRange, kind: SoftBlockKind): SoftBlockEntry | null {
  if (widget.to <= widget.from) return null;
  const first = doc.lineAt(widget.from);
  const last = lastLineOf(doc, widget.from, widget.to);
  const base = { kind, from: widget.from, to: widget.to, firstLine: first.number, lastLine: last.number };
  if (kind === "codeblock" || kind === "mermaid") {
    return { ...base, ...fencedPositions(doc, widget, first, last) };
  }
  if (kind === "table") {
    return {
      ...base,
      enterDown: strictPos(doc.line(first.number).from, widget.from, widget.to),
      enterUp: strictPos(doc.line(last.number).from, widget.from, widget.to),
    };
  }
  if (kind === "hr") {
    const pos = strictPos(widget.from, widget.from, widget.to);
    return { ...base, enterDown: pos, enterUp: pos };
  }
  if (kind === "frontmatter") {
    return {
      ...base,
      enterDown: strictPos(first.from, widget.from, widget.to),
      enterUp: strictPos(last.from, widget.from, widget.to),
    };
  }
  return {
    ...base,
    enterDown: clampPos(first.from, widget.from, widget.to),
    enterUp: clampPos(last.from, widget.from, widget.to),
  };
}

/** 围栏代码块/Mermaid：向下落到首行正文（caret），向上落到末行正文（闭围栏上一行）。 */
function fencedPositions(
  doc: Text,
  widget: WidgetRange,
  first: Line,
  last: Line,
): Pick<SoftBlockEntry, "enterDown" | "enterUp"> {
  const caret = widget.caret;
  const hasCaret = caret !== undefined && caret > widget.from && caret < widget.to;
  const contentStart = first.number < last.number ? doc.line(first.number + 1).from : widget.from;
  const enterDown = strictPos(hasCaret ? caret : contentStart, widget.from, widget.to);
  const lastContent = last.number - 1 > first.number ? doc.line(last.number - 1).from : enterDown;
  return { enterDown, enterUp: strictPos(lastContent, widget.from, widget.to) };
}

/** 按块范围取最后一行（兼容块尾含换行的范围，如历史版本 frontmatter）。 */
function lastLineOf(doc: Text, from: number, to: number): Line {
  let pos = Math.max(from, to - 1);
  if (pos > from && doc.sliceString(pos, to) === "\n") pos -= 1;
  return doc.lineAt(pos);
}

/** 严格激活区间 (from, to)：光标必须落在其中，元素才会展开而不是继续保持折叠 widget。 */
function strictPos(pos: number, from: number, to: number): number {
  const low = from + 1;
  const high = Math.max(low, to - 1);
  return Math.min(Math.max(pos, low), high);
}

/** 闭区间激活（块级公式）：from <= pos <= to 即可展开。 */
function clampPos(pos: number, from: number, to: number): number {
  return Math.min(Math.max(pos, from), to);
}

function crosses(entry: SoftBlockEntry, head: number, defaultHead: number, forward: boolean): boolean {
  if (forward) return head <= entry.from && defaultHead >= entry.from && defaultHead > head;
  return head >= entry.to && defaultHead <= entry.to && defaultHead < head;
}

function nearest(current: SoftBlockEntry | null, candidate: SoftBlockEntry, forward: boolean): SoftBlockEntry {
  if (!current) return candidate;
  if (forward) {
    return candidate.firstLine < current.firstLine ||
      (candidate.firstLine === current.firstLine && candidate.from < current.from)
      ? candidate
      : current;
  }
  return candidate.lastLine > current.lastLine ||
    (candidate.lastLine === current.lastLine && candidate.to > current.to)
    ? candidate
    : current;
}
