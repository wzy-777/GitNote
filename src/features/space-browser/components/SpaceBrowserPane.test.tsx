import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui.store";

const spaces = vi.hoisted(() => [
  { id: "s1", spaceId: "s1", kind: "syncFolder", name: "docs", remoteUrl: null, identity: "valid", active: false },
] as const);

vi.mock("@/queries/space.queries", () => ({
  useSpaceListQuery: () => ({ data: spaces, isLoading: false }),
}));
vi.mock("./SpaceFileBrowser", () => ({
  SpaceFileBrowser: ({ space }: { space: { name: string } }) => <div>{`browsing:${space.name}`}</div>,
}));

import { SpaceBrowserPane } from "./SpaceBrowserPane";

beforeEach(() => {
  useUiStore.setState({ browsingSpaceId: "s1", locale: "zh-CN" });
});

describe("SpaceBrowserPane", () => {
  it("渲染同步文件夹名称与只读浏览内容", () => {
    render(<SpaceBrowserPane spaceId="s1" />);
    expect(screen.getByText("docs")).toBeTruthy();
    expect(screen.getByText("browsing:docs")).toBeTruthy();
  });

  it("关闭按钮退出同步文件夹浏览", () => {
    render(<SpaceBrowserPane spaceId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });

  it("空间不存在时显示不可用提示", () => {
    render(<SpaceBrowserPane spaceId="missing" />);
    expect(screen.getByText("同步文件夹不可用")).toBeTruthy();
  });
});
