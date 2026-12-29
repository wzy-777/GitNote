import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, Range } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import type { HideRange, SoftRenderOptions, WidgetRange } from "./types";
import { buildSoftBlockEntries, type SoftBlockFieldState } from "./utils/blockNavigation";
import { planSoftRender } from "./utils/plan";
import { footnoteNumbering } from "./utils/footnotes";
import { resolveImageSrc } from "./utils/image";
import {
  BulletWidget,
  CheckboxWidget,
  FootnoteDefWidget,
  FootnoteRefWidget,
  CodeBlockWidget,
  CodeBlockEditHeaderWidget,
  CodeBlockEditScrollbarWidget,
  FrontmatterWidget,
  HrWidget,
  ImageWidget,
  MathWidget,
  MermaidWidget,
  NumberWidget,
  TableWidget,
} from "./widgets";

export interface SoftRenderState extends SoftBlockFieldState {
  decorations: DecorationSet;
  /** 重测版本号：>&gt;0 时在首行挂一个不可见属性，属性变化驱动 CodeMirror 重读真实行高。 */
  tick: number;
}

/**
 * 从文档生成软渲染状态：同一份 plan 同时产出 decoration 与块导航条目，
 * 保证「哪些块当前处于折叠态」与纵向导航判断完全一致。
 */
export function buildSoftRenderState(state: EditorState, options: SoftRenderOptions, tick = 0): SoftRenderState {
  const doc = state.doc.toString();
  const selection = state.selection.main;
  const cursor = selection.head;
  const selectionTo = selection.empty ? undefined : selection.anchor;
  const tree = ensureSyntaxTree(state, doc.length, 100) ?? syntaxTree(state);
  const plan = planSoftRender(tree, doc, cursor, selectionTo);
  const footnotes = footnoteNumbering(doc, plan.widgets);
  const ranges: Range<Decoration>[] = [
    ...plan.marks.map((mark) => Decoration.mark({ class: mark.cls, ...(mark.attrs ? { attributes: mark.attrs } : {}) }).range(mark.from, mark.to)),
    ...plan.gaps.map((gap) => Decoration.line({ class: gap.cls }).range(gap.pos, gap.pos)),
    ...plan.hides.map((hide) => toHideDecoration(hide).range(hide.from, hide.to)),
    ...plan.blocks.map((block) => Decoration.mark({ class: block.cls, block: true }).range(block.from, block.to)),
    ...plan.widgets.map((widget) => toWidgetDecoration(widget, options, footnotes)),
  ];
  if (tick > 0) {
    ranges.push(Decoration.line({ attributes: { "data-sr-measure": String(tick) } }).range(0));
  }
  return {
    decorations: Decoration.set(ranges, true),
    blocks: buildSoftBlockEntries(state.doc, plan.widgets),
    tick,
  };
}

function toWidgetDecoration(widget: WidgetRange, options: SoftRenderOptions, footnotes: Map<string, string>): Range<Decoration> {
  return WIDGET_BUILDERS[widget.kind](widget, options, footnotes);
}

function toHideDecoration(hide: HideRange): Decoration {
  if (hide.reveal) return Decoration.mark({ class: "cm-sr-marker" });
  // 隐藏标记用装饰替换：DOM 里不占位，浏览器与 CodeMirror 的光标几何都取自相邻可见正文，
  // 不会出现「1px 隐形字符」把光标压成小点、也无法落点的问题。
  return Decoration.replace({});
}

const WIDGET_BUILDERS: Record<WidgetRange["kind"], (widget: WidgetRange, options: SoftRenderOptions, footnotes: Map<string, string>) => Range<Decoration>> = {
  checkbox: (widget) => Decoration.replace({ widget: new CheckboxWidget(widget.from, widget.checked ?? false) }).range(widget.from, widget.to),
  image: (widget, options) =>
    Decoration.replace({
      widget: new ImageWidget(resolveImageSrc(options.repoPath, widget.value ?? ""), widget.alt ?? "", widget.from, widget.to),
    }).range(widget.from, widget.to),
  hr: (widget) => Decoration.replace({ widget: new HrWidget(widget.from, widget.to), block: true }).range(widget.from, widget.to),
  table: (widget, _options, footnotes) =>
    Decoration.replace({ widget: new TableWidget(widget.value ?? "", widget.from, widget.to, footnotes), block: true }).range(widget.from, widget.to),
  bullet: (widget) => Decoration.replace({ widget: new BulletWidget(widget.from, widget.to, widget.glyph ?? "•") }).range(widget.from, widget.to),
  "footnote-ref": (widget) =>
    Decoration.replace({ widget: new FootnoteRefWidget(widget.from, widget.to, Number(widget.value ?? 1)) }).range(widget.from, widget.to),
  "footnote-def": (widget) =>
    Decoration.replace({ widget: new FootnoteDefWidget(widget.from, widget.to, widget.value ?? "") }).range(widget.from, widget.to),
  number: (widget) => Decoration.replace({ widget: new NumberWidget(widget.from, widget.to, widget.index ?? 1, widget.listFormat ?? "decimal") }).range(widget.from, widget.to),
  codeblock: (widget) =>
    Decoration.replace({
      widget: new CodeBlockWidget(
        widget.value ?? "", widget.alt ?? "", widget.from, widget.to, widget.caret,
        widget.languageFrom, widget.languageTo, widget.languageInsertAt,
      ),
      block: true,
    }).range(widget.from, widget.to),
  "codeblock-edit-header": (widget) =>
    Decoration.widget({
      widget: new CodeBlockEditHeaderWidget({
        source: widget.value ?? "",
        language: widget.alt ?? "",
        blockTo: widget.blockTo ?? widget.to,
        languageFrom: widget.languageFrom,
        languageTo: widget.languageTo,
        languageInsertAt: widget.languageInsertAt,
      }),
      block: true,
      side: -1,
    }).range(widget.from),
  "codeblock-edit-scrollbar": (widget) =>
    Decoration.widget({
      widget: new CodeBlockEditScrollbarWidget(widget.from, widget.to),
      block: true,
      side: 1,
    }).range(widget.to),
  math: (widget) =>
    Decoration.replace({
      widget: new MathWidget(widget.value ?? "", widget.mode ?? "inline", widget.from, widget.to),
      block: widget.mode === "block",
    }).range(widget.from, widget.to),
  mermaid: (widget) =>
    Decoration.replace({ widget: new MermaidWidget(widget.value ?? "", widget.from, widget.to, widget.caret), block: true }).range(widget.from, widget.to),
  frontmatter: (widget) =>
    Decoration.replace({
      widget: new FrontmatterWidget(widget.from, widget.to, widget.value ?? ""),
      block: true,
    }).range(widget.from, widget.to),
};
