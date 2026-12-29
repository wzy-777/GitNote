import type { StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { requestSoftRenderMeasure, softMeasureEffect } from "./remeasure";

function fakeView(connected: boolean) {
  const dispatch = vi.fn();
  const view = { dom: { isConnected: connected }, dispatch } as unknown as EditorView;
  return { view, dispatch };
}

describe("requestSoftRenderMeasure", () => {
  it("微任务中合并同帧多次请求并派发一次重测 effect", async () => {
    const { view, dispatch } = fakeView(true);
    requestSoftRenderMeasure(view);
    requestSoftRenderMeasure(view);
    expect(dispatch).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(dispatch).toHaveBeenCalledTimes(1);
    const effects = dispatch.mock.calls[0]?.[0]?.effects as StateEffect<null>;
    expect(effects.is(softMeasureEffect)).toBe(true);
  });

  it("编辑器已断开或缺少 dom 时不派发", async () => {
    const disconnected = fakeView(false);
    requestSoftRenderMeasure(disconnected.view);
    requestSoftRenderMeasure({} as EditorView);
    await Promise.resolve();
    expect(disconnected.dispatch).not.toHaveBeenCalled();
  });
});
