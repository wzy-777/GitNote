import type { SyntaxNode } from "@lezer/common";
import { syntaxTree } from "@codemirror/language";
import { EditorSelection, StateField, type Extension, type Line } from "@codemirror/state";
import { EditorView, keymap, type MouseSelectionStyle } from "@codemirror/view";
import { openExternal } from "@/api";
import type { SoftRenderOptions } from "./types";
import { clickedLinePosition, debugClick, debugMouseDown, debugViewUpdate } from "./clickDebug";
import { buildSoftRenderState, type SoftRenderState } from "./decorations";
import { softMeasureEffect } from "./remeasure";
import { createSoftBlockKeymap } from "./softBlockKeymap";
import { codeBlockPointer, isHiddenCodeFenceTarget } from "./utils/codeBlockPointer";

export type { SoftRenderOptions } from "./types";

/** Markdown 软渲染扩展：源码保持不变，仅用 decoration/widget 覆盖显示（Typora 式 WYSIWYG）。 */
export function softRender(options: SoftRenderOptions): Extension {
  const field = StateField.define<SoftRenderState>({
    create: (state) => buildSoftRenderState(state, options),
    update: (value, tr) => {
      let tick = value.tick;
      for (const effect of tr.effects) if (effect.is(softMeasureEffect)) tick += 1;
      if (!tr.docChanged && !tr.selection && tick === value.tick) return value;
      return buildSoftRenderState(tr.state, options, tick);
    },
    provide: (f) => EditorView.decorations.from(f, (value) => value.decorations),
  });
  return [
    field,
    createSoftBlockKeymap(field),
    codeBlockPointer,
    keymap.of([{ key: "Space", run: toggleTaskAtCursor }]),
    EditorView.mouseSelectionStyle.of((view, event) => createLineSelectionStyle(view, event, options)),
    EditorView.domEventHandlers({ click: (event, view) => handleClick(event, view, options) }),
    EditorView.updateListener.of((update) => debugViewUpdate(update, options)),
  ];
}

function handleClick(event: MouseEvent, view: EditorView, options: SoftRenderOptions): boolean {
  const target = event.target;
  debugClick("click:before", event, view, options);
  const checkbox = getCheckbox(target);
  if (checkbox) {
    event.preventDefault();
    toggleTask(view, checkbox);
    return true;
  }
  if (closestElement(target, "[data-code-control]")) return true;
  if (isHiddenCodeFenceTarget(target)) return true;
  if (enterCodeBlockBeside(event, view)) return true;
  if (enterWidgetAt(event, view)) return true;
  correctSelectionToClickedLine(event, view);
  debugClick("click:after", event, view, options);
  const link = closestElement(target, ".cm-sr-link, .cm-sr-wikilink, .cm-sr-autolink");
  if (!link) return false;
  const wikiTarget = link.getAttribute("data-sr-target");
  const href = link.getAttribute("data-sr-href");
  if (!isModifierClick(event)) {
    event.preventDefault();
    if (wikiTarget) options.onOpenWiki?.(wikiTarget);
    else if (href) options.onLinkAction?.(href, { x: event.clientX, y: event.clientY });
    return true;
  }
  event.preventDefault();
  return openFromLink(link, options);
}

function correctSelectionToClickedLine(event: MouseEvent, view: EditorView): void {
  if (!isPlainSingleClick(event)) return;
  const pos = clickedLinePosition(view, event);
  if (pos === null || view.state.selection.main.head === pos) return;
  view.dispatch({ selection: { anchor: pos } });
}

function createLineSelectionStyle(view: EditorView, event: MouseEvent, options: SoftRenderOptions): MouseSelectionStyle | null {
  if (closestElement(event.target, "[data-code-control]")) return null;
  debugMouseDown(event, view, options);
  if (event.button !== 0) return null;
  // 双击（以及更快的连击）在软渲染里按「选中当前行」处理：CodeMirror 默认的整行选区
  // 会连行尾换行一起选，而换行的 DOM 落在下一行行首，高亮看起来就溢到了下一行。
  if (event.detail >= 2) {
    // 代码行是独立横向滚动容器，但 CodeMirror 的选区层是它的兄弟节点，不会被裁切；
    // 选中整条长行会让蓝色选区一直画到卡片外，因此代码块内交还原生单词选择。
    if (closestElement(event.target, ".cm-line.cm-sr-codeblock-line")) return null;
    return createWholeLineStyle(view, event);
  }
  if (!isPlainSingleClick(event)) return null;
  return createCaretStyle(view, event);
}

/** 单击 / 拖拽：按命中行夹紧光标位置，拖拽时保留范围选区。 */
function createCaretStyle(view: EditorView, event: MouseEvent): MouseSelectionStyle | null {
  const start = clickedLinePosition(view, event);
  if (start === null) return null;
  const startSelection = view.state.selection;
  return {
    update: () => false,
    get: (currentEvent, extend, multiple) => {
      const pos = clickedLinePosition(view, currentEvent) ?? start;
      if (currentEvent === event) return EditorSelection.create([EditorSelection.cursor(pos)]);
      const range = EditorSelection.range(start, pos);
      if (extend) return startSelection.replaceRange(startSelection.main.extend(range.from, range.to, range.assoc));
      if (multiple) return startSelection.addRange(range);
      return EditorSelection.create([range]);
    },
  };
}

/** 双击及连击：选中命中行整行（不含行尾换行），拖拽跨到其它行时按整行扩展。 */
function createWholeLineStyle(view: EditorView, event: MouseEvent): MouseSelectionStyle | null {
  const startLine = clickedDocLine(view, event);
  if (!startLine) return null;
  const startSelection = view.state.selection;
  return {
    update: () => false,
    get: (currentEvent, extend, multiple) => {
      const endLine = clickedDocLine(view, currentEvent) ?? startLine;
      const range = endLine.from < startLine.from
        ? EditorSelection.range(endLine.from, startLine.to)
        : EditorSelection.range(startLine.from, endLine.to);
      if (extend) return startSelection.replaceRange(startSelection.main.extend(range.from, range.to, range.assoc));
      if (multiple) return startSelection.addRange(range);
      return EditorSelection.create([range]);
    },
  };
}

/** 事件命中的源码行（软渲染行内按行夹紧，避免落到相邻行）。 */
function clickedDocLine(view: EditorView, event: MouseEvent): Line | null {
  const pos = clickedLinePosition(view, event);
  return pos === null ? null : view.state.doc.lineAt(pos);
}

function isPlainSingleClick(event: MouseEvent): boolean {
  return event.button === 0 && event.detail === 1 && !(event.shiftKey || event.altKey || event.ctrlKey || event.metaKey);
}

function closestElement(target: EventTarget | null, selector: string): HTMLElement | null {
  if (target instanceof HTMLElement) return target.closest<HTMLElement>(selector);
  if (target instanceof Node) return target.parentElement?.closest<HTMLElement>(selector) ?? null;
  return null;
}

/** 点击已渲染 widget（代码块/表格/图片/列表等）时把光标移入其源码区间，进入就地编辑。 */
function enterWidgetAt(event: MouseEvent, view: EditorView): boolean {
  const el = closestElement(event.target, "[data-sr-from]");
  if (!el) return false;
  return enterWidgetElement(el, event, view);
}

/** 点击代码块右侧空白时把它当作块内点击，避免在替换 widget 的边界画出整块高的光标。 */
function enterCodeBlockBeside(event: MouseEvent, view: EditorView): boolean {
  if (event.button !== 0 || !(event.target instanceof Element) || !event.target.closest(".cm-content")) return false;
  if (event.target.closest(".cm-sr-codeblock-widget")) return false;
  const widget = Array.from(view.contentDOM.querySelectorAll<HTMLElement>(".cm-sr-codeblock-widget[data-sr-from]"))
    .find((el) => {
      const box = el.getBoundingClientRect();
      return event.clientX >= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    });
  return widget ? enterWidgetElement(widget, event, view) : false;
}

function enterWidgetElement(el: HTMLElement, event: MouseEvent, view: EditorView): boolean {
  const from = Number(el.dataset.srFrom);
  const to = Number(el.dataset.srTo);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from + 1) return false;
  event.preventDefault();
  // 代码块把光标直接放到正文首行（data-sr-caret），避免落进围栏触发围栏淡显。
  const caret = Number(el.dataset.srCaret);
  const anchor = Number.isFinite(caret) && caret >= from && caret <= to ? caret : from + 1;
  view.dispatch({ selection: { anchor } });
  return true;
}

function toggleTask(view: EditorView, input: HTMLInputElement): void {
  const from = Number(input.dataset.srFrom);
  if (!Number.isFinite(from)) return;
  toggleTaskRange(view, from, from + 3);
}

/** 空格键在光标所在任务项上切换勾选（键盘可达性）。 */
export function toggleTaskAtCursor(view: EditorView): boolean {
  const task = findTaskMarker(view, view.state.selection.main.head);
  if (!task) return false;
  toggleTaskRange(view, task.from, task.to);
  return true;
}

function findTaskMarker(view: EditorView, cursor: number): SyntaxNode | null {
  const tree = syntaxTree(view.state);
  return findInAncestors(tree.resolveInner(cursor, -1)) ?? findInAncestors(tree.resolveInner(cursor, 1));
}

function findInAncestors(node: SyntaxNode | null): SyntaxNode | null {
  for (; node; node = node.parent) {
    if (node.name === "TaskMarker") return node;
    if (node.name === "FencedCode" || node.name === "InlineCode") return null;
  }
  return null;
}

function toggleTaskRange(view: EditorView, from: number, to: number): void {
  const current = view.state.sliceDoc(from, to);
  const insert = /^\[[xX]\]$/.test(current) ? "[ ]" : "[x]";
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: to } });
}

function getCheckbox(target: EventTarget | null): HTMLInputElement | null {
  return target instanceof HTMLInputElement && target.classList.contains("cm-sr-checkbox") ? target : null;
}

function isModifierClick(event: MouseEvent): boolean {
  return event.metaKey || event.ctrlKey;
}

function openFromLink(link: HTMLElement, options: SoftRenderOptions): boolean {
  const href = link.getAttribute("data-sr-href");
  const wikiTarget = link.getAttribute("data-sr-target");
  if (href) {
    openExternal(href);
    return true;
  }
  if (wikiTarget) {
    options.onOpenWiki?.(wikiTarget);
    return true;
  }
  return false;
}
