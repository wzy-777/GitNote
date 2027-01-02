import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SpaceInfo } from "@/api/types";
import { useUiStore } from "@/stores/ui.store";

const spaces = vi.hoisted(() => [
  { id: "s1", spaceId: "s1", kind: "syncFolder", name: "SyncDocs", remoteUrl: null, identity: "valid", active: false },
] as SpaceInfo[]);
const fileQueries = vi.hoisted(() => ({
  states: {} as Record<string, { data?: string; isLoading?: boolean; error?: unknown }>,
  refetch: vi.fn(),
}));

vi.mock("@/queries/space.queries", () => ({
  useSpaceListQuery: () => ({ data: spaces, isLoading: false }),
  useSpaceFileQuery: (_spaceId: string | null, path: string | null) => {
    const state = (path ? fileQueries.states[path] : undefined) ?? {};
    return {
      data: state.data,
      isLoading: state.isLoading ?? false,
      error: state.error ?? null,
      refetch: fileQueries.refetch,
    };
  },
}));

import { SpaceFileViewer } from "./SpaceFileViewer";

function appError(code: string, message: string) {
  return { code, kind: "unknown", message, retriable: false };
}

beforeEach(() => {
  fileQueries.states = {};
  fileQueries.refetch.mockReset();
  useUiStore.setState({ browsingSpaceId: "s1", browsingFilePath: null, locale: "zh-CN", noteTheme: "classic" });
});

describe("SpaceFileViewer", () => {
  it("未选择文件时显示空态与空间名", () => {
    render(<SpaceFileViewer spaceId="s1" />);
    expect(screen.getByText("从左侧资源管理器选择文件查看内容")).toBeTruthy();
    expect(screen.getByText("SyncDocs")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("空间不存在时显示不可用提示", () => {
    render(<SpaceFileViewer spaceId="missing" />);
    expect(screen.getByText("同步文件夹不可用")).toBeTruthy();
  });

  it("展示标签、面包屑、只读标识与带行号的代码内容", async () => {
    fileQueries.states["src/app.tsx"] = { data: "const answer = 42;\nconsole.log(answer);" };
    useUiStore.setState({ browsingFilePath: "src/app.tsx" });
    const { container } = render(<SpaceFileViewer spaceId="s1" />);

    expect(screen.getByRole("tab").textContent).toContain("app.tsx");
    expect(screen.getByText("src")).toBeTruthy();
    expect(screen.getByText("只读")).toBeTruthy();
    expect(screen.getByRole("region", { name: "文件内容" })).toBeTruthy();
    expect(screen.getByText("1")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("console.log(answer);")).toBeTruthy();
    await waitFor(() => expect(container.querySelector(".hljs-keyword")).toBeTruthy());
  });

  it("关闭文件标签后回到空态", () => {
    fileQueries.states["a.md"] = { data: "# hi" };
    useUiStore.setState({ browsingFilePath: "a.md" });
    render(<SpaceFileViewer spaceId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "关闭文件" }));
    expect(useUiStore.getState().browsingFilePath).toBeNull();
    expect(screen.getByText("从左侧资源管理器选择文件查看内容")).toBeTruthy();
  });

});

describe("SpaceFileViewer 错误与加载状态", () => {
  it("无法读取文本的错误显示文件类型图标与说明，不提供重试", () => {
    fileQueries.states["assets/logo.png"] = { error: appError("SPACE_9003", "文件不是文本，无法预览") };
    useUiStore.setState({ browsingFilePath: "assets/logo.png" });
    const { container } = render(<SpaceFileViewer spaceId="s1" />);
    expect(screen.getAllByText("logo.png").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("该文件是二进制或非 UTF-8 文本，无法在应用内显示")).toBeTruthy();
    expect(container.querySelector(".h-20.w-20 svg")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
  });

  it("文件过大错误映射为本地化提示", () => {
    fileQueries.states["big.log"] = { error: appError("SPACE_9002", "文件过大，无法在应用内预览") };
    useUiStore.setState({ browsingFilePath: "big.log" });
    render(<SpaceFileViewer spaceId="s1" />);
    expect(screen.getByText("文件过大，无法在应用内显示（上限 2 MB）")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
  });

  it("其它读取失败显示错误详情并可重试", () => {
    fileQueries.states["a.md"] = { error: new Error("disk error") };
    useUiStore.setState({ browsingFilePath: "a.md" });
    render(<SpaceFileViewer spaceId="s1" />);
    expect(screen.getByText("预览失败：disk error")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(fileQueries.refetch).toHaveBeenCalledTimes(1);
  });

  it("读取中显示加载状态", () => {
    fileQueries.states["a.md"] = { isLoading: true };
    useUiStore.setState({ browsingFilePath: "a.md" });
    render(<SpaceFileViewer spaceId="s1" />);
    expect(screen.getByText("正在读取…")).toBeTruthy();
  });
});

describe("SpaceFileViewer 可访问性与状态", () => {
  it("文件已被移动的错误映射为本地化提示，不提供重试", () => {
    fileQueries.states["gone.md"] = { error: appError("SPACE_9004", "文件不存在或已被移动") };
    useUiStore.setState({ browsingFilePath: "gone.md" });
    render(<SpaceFileViewer spaceId="s1" />);
    expect(screen.getByText("文件不存在或已被移动，请刷新文件树后重试")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
  });

  it("标签栏带 tablist 且切换缓存文件时重建代码视图回到顶部", () => {
    fileQueries.states["a.md"] = { data: "a" };
    fileQueries.states["b.md"] = { data: "b" };
    useUiStore.setState({ browsingFilePath: "a.md" });
    const { container } = render(<SpaceFileViewer spaceId="s1" />);
    expect(screen.getByRole("tablist", { name: "文件内容" })).toBeTruthy();
    expect(screen.getByRole("tab").textContent).toBe("a.md");
    const first = container.querySelector<HTMLElement>(".space-code-view");
    expect(first).toBeTruthy();
    if (first) first.scrollTop = 48;
    act(() => useUiStore.setState({ browsingFilePath: "b.md" }));
    const second = container.querySelector<HTMLElement>(".space-code-view");
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    expect(second?.scrollTop).toBe(0);
    expect(screen.getByRole("tab").textContent).toBe("b.md");
  });
});
