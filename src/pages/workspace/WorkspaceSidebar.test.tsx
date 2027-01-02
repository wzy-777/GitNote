import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui.store";

vi.mock("@/features/file-tree/components/FileTree", () => ({ FileTree: () => <div>file-tree</div> }));
vi.mock("@/features/file-tree/components/RepoSwitcher", () => ({ RepoSwitcher: () => <div>repo-switcher</div> }));
vi.mock("@/features/recent/components/RecentPanel", () => ({ RecentPanel: () => <div>recent-panel</div> }));
vi.mock("@/features/favorites/components/FavoritePanel", () => ({ FavoritePanel: () => <div>favorite-panel</div> }));
vi.mock("@/features/wiki/components/TagIndex", () => ({ TagIndex: () => <div>tag-index</div> }));
vi.mock("@/features/space-browser/components/SpaceExplorer", () => ({
  SpaceExplorer: ({ spaceId }: { spaceId: string }) => <div>{`space-explorer:${spaceId}`}</div>,
}));
vi.mock("@/features/space-browser/components/SpaceSidebarSections", () => ({
  SpaceSidebarSections: () => <div>space-sections</div>,
}));

import { WorkspaceSidebar } from "./WorkspaceSidebar";

function renderSidebar() {
  return render(
    <WorkspaceSidebar
      repoPath="/repo"
      onSelect={() => undefined}
      onRequestNew={() => undefined}
      onRequestFolder={() => undefined}
      onRequestImport={async () => undefined}
      onRequestImportNotes={async () => undefined}
      onRequestMove={() => undefined}
      onRequestRename={() => undefined}
      sidebarWidth={248}
    />,
  );
}

beforeEach(() => {
  useUiStore.setState({ sidebarTab: "tree", browsingSpaceId: null, browsingFilePath: null, locale: "zh-CN" });
});

describe("WorkspaceSidebar 同步文件夹浏览", () => {
  it("浏览同步文件夹时左侧显示该空间文件树并保留空间切换区", () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    renderSidebar();
    expect(screen.getByText("space-explorer:s1")).toBeTruthy();
    expect(screen.getByText("space-sections")).toBeTruthy();
    expect(screen.queryByText("file-tree")).toBeNull();
    expect(screen.queryByText("repo-switcher")).toBeNull();
  });

  it("未浏览时保持笔记目录树与仓库标识", () => {
    renderSidebar();
    expect(screen.getByText("file-tree")).toBeTruthy();
    expect(screen.getByText("repo-switcher")).toBeTruthy();
    expect(screen.getByText("space-sections")).toBeTruthy();
    expect(screen.queryByText(/space-explorer/)).toBeNull();
  });

  it("平行入口其它目录面板照常切换", () => {
    useUiStore.setState({ sidebarTab: "recent" });
    renderSidebar();
    expect(screen.getByText("recent-panel")).toBeTruthy();
  });
});
