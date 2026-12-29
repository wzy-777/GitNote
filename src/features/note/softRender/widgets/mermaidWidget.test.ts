import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { MermaidWidget } from "./block";

type MermaidOptions = { onRendered?: () => void };

const { cleanup, renderMermaid, requestSoftRenderMeasure } = vi.hoisted(() => ({
  cleanup: vi.fn(),
  renderMermaid: vi.fn((_element: HTMLElement, _source: string, _options?: MermaidOptions) => cleanup),
  requestSoftRenderMeasure: vi.fn(),
}));

vi.mock("../../utils/mermaidRender", () => ({ renderMermaid }));
vi.mock("../remeasure", () => ({ requestSoftRenderMeasure }));

describe("MermaidWidget", () => {
  it("渲染时订阅主题变化，渲染完成回调触发重测并可销毁", () => {
    const view = { dom: { isConnected: true } } as unknown as EditorView;
    const widget = new MermaidWidget("graph TD; A-->B;", 0, 10, 7);
    const element = widget.toDOM(view);

    expect(element.dataset.srCaret).toBe("7");
    expect(renderMermaid).toHaveBeenCalledWith(element, "graph TD; A-->B;", {
      onRendered: expect.any(Function),
    });
    const options = renderMermaid.mock.calls[0]?.[2];
    options?.onRendered?.();
    expect(requestSoftRenderMeasure).toHaveBeenCalledWith(view);
    widget.destroy(element);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
