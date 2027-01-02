import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "@/stores/ui.store";
import { MAX_LINE_CHARS, MAX_VIEW_LINES } from "../utils/codeHighlight";
import { SpaceCodeView } from "./SpaceCodeView";

beforeEach(() => {
  useUiStore.setState({ locale: "zh-CN" });
});

describe("SpaceCodeView", () => {
  it("超过行数上限只渲染前 4000 行并显示截断提示", () => {
    const source = Array.from({ length: MAX_VIEW_LINES + 5 }, (_, index) => `row ${index + 1}`).join("\n");
    const { container } = render(<SpaceCodeView source={source} path="notes.txt" />);
    expect(container.querySelectorAll(".space-code-gutter")).toHaveLength(MAX_VIEW_LINES);
    expect(screen.getByText(`文件较大，仅显示开头部分（最多 ${MAX_VIEW_LINES} 行）`)).toBeTruthy();
    expect(screen.queryByText(`row ${MAX_VIEW_LINES + 1}`)).toBeNull();
    expect(screen.getByText(`row ${MAX_VIEW_LINES}`)).toBeTruthy();
  });

  it("单行超长文件按字符上限截断并提示", () => {
    const source = "z".repeat(MAX_LINE_CHARS + 50);
    const { container } = render(<SpaceCodeView source={source} path="notes.txt" />);
    expect(container.querySelector(".space-code-content")?.textContent).toHaveLength(MAX_LINE_CHARS + 1);
    expect(screen.getByText(`文件较大，仅显示开头部分（最多 ${MAX_VIEW_LINES} 行）`)).toBeTruthy();
  });

  it("切换到纯文本路径后不复用旧语法高亮", async () => {
    const { container, rerender } = render(<SpaceCodeView source="const a = 1;" path="a.ts" />);
    await waitFor(() => expect(container.querySelector(".hljs-keyword")).toBeTruthy());
    rerender(<SpaceCodeView source="const a = 1;" path="a.txt" />);
    expect(container.querySelector(".hljs-keyword")).toBeNull();
    expect(container.querySelector(".space-code-content")?.textContent).toBe("const a = 1;");
    rerender(<SpaceCodeView source="let b = 2;" path="b.ts" />);
    await waitFor(() => expect(container.querySelector(".hljs-keyword")?.textContent).toBe("let"));
  });
});
