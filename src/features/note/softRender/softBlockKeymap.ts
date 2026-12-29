import { EditorSelection, Prec, type Extension, type StateField } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { resolveSoftBlockTarget, type SoftBlockFieldState } from "./utils/blockNavigation";

/**
 * 软渲染块 widget 的纵向导航。
 *
 * CodeMirror 默认的 moveVertically 会整体跳过 BlockType.WidgetRange 块；软渲染用块替换
 * widget 折叠多行源码，导致方向键/Shift+方向键一次跨过整块。这里只在默认目标确实会跨过
 * 软渲染块时接管，把 head 落进该块源码区间（Shift 保留 anchor，不继承原 goalColumn，
 * 避免进入块后下一次方向键又按旧横坐标落回行中）。
 * PageUp/PageDown（及 Shift 变体）保留默认整页语义，不做逐块进入，避免缩短翻页距离。
 */
export function createSoftBlockKeymap<T extends SoftBlockFieldState>(field: StateField<T>): Extension {
  return Prec.high(keymap.of([
    { key: "ArrowUp", preventDefault: true, run: (view) => moveAcrossSoftBlock(view, field, false, false) },
    { key: "ArrowDown", preventDefault: true, run: (view) => moveAcrossSoftBlock(view, field, true, false) },
    { key: "Shift-ArrowUp", preventDefault: true, run: (view) => moveAcrossSoftBlock(view, field, false, true) },
    { key: "Shift-ArrowDown", preventDefault: true, run: (view) => moveAcrossSoftBlock(view, field, true, true) },
  ]));
}

/** 导出供测试直接驱动；返回 true 表示已接管本次按键。 */
export function moveAcrossSoftBlock<T extends SoftBlockFieldState>(
  view: EditorView,
  field: StateField<T>,
  forward: boolean,
  extend: boolean,
): boolean {
  if (view.state.selection.ranges.length > 1) return false;
  const selection = view.state.selection.main;
  // 非 Shift 且已有选区时保持默认「折叠到选区边界」语义。
  if (!extend && !selection.empty) return false;
  const blocks = view.state.field(field).blocks;
  if (blocks.length === 0) return false;
  const fallback = view.moveVertically(selection, forward);
  const target = resolveSoftBlockTarget(view.state.doc, blocks, selection.head, fallback.head, forward);
  if (target === null) return false;
  const range = extend
    ? EditorSelection.range(selection.anchor, target)
    : EditorSelection.cursor(target);
  // 必须包成 EditorSelection：dispatch 接收 SelectionRange 时只取 anchor/head，会丢元数据。
  view.dispatch({ selection: EditorSelection.create([range]), scrollIntoView: true, userEvent: "select" });
  return true;
}
