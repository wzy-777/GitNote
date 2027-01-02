import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SpaceEntry, SpaceInfo } from "@/api/types";
import { useUiStore } from "@/stores/ui.store";

const spaces = vi.hoisted(() => [
  { id: "s1", spaceId: "s1", kind: "syncFolder", name: "SyncDocs", remoteUrl: null, identity: "valid", active: false },
  { id: "s2", spaceId: null, kind: "syncFolder", name: "Broken", remoteUrl: null, identity: "missing", active: false },
] as SpaceInfo[]);
const queries = vi.hoisted(() => ({
  calls: [] as string[],
  states: {} as Record<string, { data?: SpaceEntry[]; isLoading?: boolean; error?: unknown }>,
  refetch: vi.fn(),
}));

vi.mock("@/queries/space.queries", () => ({
  useSpaceListQuery: () => ({ data: spaces, isLoading: false }),
  useSpaceEntriesQuery: (_spaceId: string | null, path = "") => {
    queries.calls.push(path);
    const state = queries.states[path] ?? {};
    return { data: state.data, isLoading: state.isLoading ?? false, error: state.error ?? null, refetch: queries.refetch };
  },
}));

import { clearExplorerScroll } from "../utils/explorerScroll";
import { SpaceExplorer } from "./SpaceExplorer";

function entry(name: string, kind: "dir" | "file", path = name): SpaceEntry {
  return { name, path, kind, size: kind === "file" ? 12 : 0, modifiedAt: 0, isText: kind === "file" };
}

beforeEach(() => {
  queries.calls = [];
  queries.states = {
    "": { data: [entry("src", "dir"), entry("readme.md", "file"), entry("logo.png", "file")] },
    src: { data: [entry("app.tsx", "file", "src/app.tsx")] },
    empty: { data: [] },
  };
  queries.refetch.mockReset();
  clearExplorerScroll("s1");
  useUiStore.setState({ browsingSpaceId: "s1", browsingFilePath: null, spaceExpandedDirs: {}, locale: "zh-CN" });
});

describe("SpaceExplorer", () => {
  it("渲染根节点与文件树，点击文件打开只读视图", () => {
    render(<SpaceExplorer spaceId="s1" />);
    expect(screen.getByRole("button", { name: "SyncDocs" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "src" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "readme.md" }));
    expect(useUiStore.getState().browsingFilePath).toBe("readme.md");
  });

  it("目录展开时才读取子项，折叠后隐藏子项", () => {
    render(<SpaceExplorer spaceId="s1" />);
    expect(queries.calls).not.toContain("src");
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    expect(screen.getByRole("button", { name: "app.tsx" })).toBeTruthy();
    expect(queries.calls).toContain("src");
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    expect(screen.queryByRole("button", { name: "app.tsx" })).toBeNull();
  });

  it("当前打开文件带选中标记", () => {
    useUiStore.setState({ browsingFilePath: "src/app.tsx" });
    render(<SpaceExplorer spaceId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    expect(screen.getByRole("button", { name: "app.tsx" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: "readme.md" }).getAttribute("aria-current")).toBeNull();
  });

});

describe("SpaceExplorer 状态恢复与错误态", () => {
  it("根节点可折叠，退出按钮关闭同步文件夹浏览", () => {
    render(<SpaceExplorer spaceId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "SyncDocs" }));
    expect(screen.queryByRole("button", { name: "readme.md" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "退出同步文件夹" }));
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });

  it("根目录加载失败显示错误并可重试", () => {
    queries.states[""] = { error: new Error("boom") };
    render(<SpaceExplorer spaceId="s1" />);
    expect(screen.getByText("读取目录失败：boom")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(queries.refetch).toHaveBeenCalledTimes(1);
  });

  it("空目录显示空提示，加载中显示读取文案", () => {
    queries.states[""] = { data: [entry("empty", "dir")] };
    render(<SpaceExplorer spaceId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "empty" }));
    expect(screen.getByText("这个目录是空的")).toBeTruthy();
    queries.states[""] = { data: [entry("empty", "dir")], isLoading: true };
    render(<SpaceExplorer spaceId="s1" />);
    expect(screen.getAllByText("正在读取目录…").length).toBeGreaterThan(0);
  });

  it("展开状态写入全局态，组件重挂载后仍保持展开", () => {
    const { unmount } = render(<SpaceExplorer spaceId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    expect(screen.getByRole("button", { name: "app.tsx" })).toBeTruthy();
    unmount();
    render(<SpaceExplorer spaceId="s1" />);
    expect(screen.getByRole("button", { name: "app.tsx" })).toBeTruthy();
  });

  it("打开文件后返回文件树时恢复滚动位置", () => {
    const { unmount } = render(<SpaceExplorer spaceId="s1" />);
    const nav = screen.getByRole("navigation", { name: "SyncDocs" });
    nav.scrollTop = 96;
    fireEvent.scroll(nav);
    useUiStore.setState({ browsingFilePath: "readme.md" });
    unmount();
    useUiStore.setState({ browsingFilePath: null });
    render(<SpaceExplorer spaceId="s1" />);
    expect(screen.getByRole("navigation", { name: "SyncDocs" }).scrollTop).toBe(96);
  });

  it("空间不存在或缺少身份时显示不可用", () => {
    const { rerender } = render(<SpaceExplorer spaceId="missing" />);
    expect(screen.getByText("同步文件夹不可用")).toBeTruthy();
    rerender(<SpaceExplorer spaceId="s2" />);
    expect(screen.getByText("同步文件夹不可用")).toBeTruthy();
  });
});
