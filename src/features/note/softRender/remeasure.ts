import { StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** 请求 softRender StateField 刷新装饰；装饰发生结构变化会触发 CodeMirror 重新测量行高。 */
export const softMeasureEffect = StateEffect.define<null>();
const pending = new WeakSet<EditorView>();

/**
 * 请求 CodeMirror 重新测量可见行高。
 *
 * 仅调用 view.requestMeasure() 不够：短文档下 .cm-content 由 min-height:100% 撑满视口，
 * contentDOMHeight 不变，measure() 会跳过 measureVisibleLineHeights，异步撑高的
 * Mermaid / KaTeX / 图片以及代码块底部滚动条切换后高度映射仍停在旧值。派发一个状态
 * effect 让 softRender 装饰里带版本号的隐形行属性变化，可触发 docView redraw 并置位
 * mustMeasureContent，从而在下一次测量重读真实行高（不新增样式模块）。
 */
export function requestSoftRenderMeasure(view: EditorView): void {
  if (!view?.dom?.isConnected || pending.has(view)) return;
  pending.add(view);
  queueMicrotask(() => {
    pending.delete(view);
    if (!view.dom?.isConnected) return;
    view.dispatch({ effects: softMeasureEffect.of(null) });
  });
}
