import { describe, expect, it, vi } from "vitest";
import { MermaidWidget } from "./block";

const { cleanup, renderMermaid } = vi.hoisted(() => ({
  cleanup: vi.fn(),
  renderMermaid: vi.fn(() => cleanup),
}));

vi.mock("../../utils/mermaidRender", () => ({ renderMermaid }));

describe("MermaidWidget", () => {
  it("渲染时订阅主题变化，销毁时取消", () => {
    const widget = new MermaidWidget("graph TD; A-->B;", 0, 10);
    const element = widget.toDOM();

    expect(renderMermaid).toHaveBeenCalledWith(element, "graph TD; A-->B;");
    widget.destroy(element);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
