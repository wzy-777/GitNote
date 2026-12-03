import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui.store";

vi.mock("@/features/note/components/NoteEditor", () => ({ NoteEditor: () => <div>note-editor</div> }));
vi.mock("@/features/space-browser/components/SpaceBrowserPane", () => ({
  SpaceBrowserPane: ({ spaceId }: { spaceId: string }) => <div>{`pane:${spaceId}`}</div>,
}));
vi.mock("./WorkspaceSidebar", () => ({ WorkspaceSidebar: () => <div>sidebar</div> }));
vi.mock("./useSidebarResizer", () => ({
  useSidebarResizer: () => ({ sidebarWidth: 248, isResizing: false, resizeHandleProps: {} }),
}));

import { WorkspaceColumns } from "./WorkspaceColumns";

function renderColumns(currentNotePath: string | null = null) {
  return render(
    <WorkspaceColumns
      repoPath="/repo"
      currentNotePath={currentNotePath}
      createdPath={null}
      editorRef={{ current: null }}
      onSelect={() => undefined}
      onRequestHistory={() => undefined}
      historyRequestPath={null}
      onHistoryRequestHandled={() => undefined}
      onRequestNew={() => undefined}
      onRequestFolder={() => undefined}
      onRequestImport={async () => undefined}
      onRequestImportNotes={async () => undefined}
      onSetMove={() => undefined}
      onSetRename={() => undefined}
    />,
  );
}

beforeEach(() => {
  useUiStore.setState({ browsingSpaceId: null, focusMode: false, locale: "zh-CN" });
});

describe("WorkspaceColumns 同步文件夹浏览", () => {
  it("未浏览时主区域渲染笔记编辑器", () => {
    renderColumns();
    expect(screen.getByText("note-editor")).toBeTruthy();
    expect(screen.queryByText("pane:s1")).toBeNull();
  });

  it("browsingSpaceId 存在时渲染浏览面板并保留编辑器挂载", () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    renderColumns();
    expect(screen.getByText("pane:s1")).toBeTruthy();
    const editor = screen.getByText("note-editor");
    expect(editor.parentElement?.getAttribute("aria-hidden")).toBe("true");
    expect(editor.parentElement?.hasAttribute("inert")).toBe(true);
  });

  it("浏览时即使开启专注模式也保留侧边栏", () => {
    useUiStore.setState({ browsingSpaceId: "s1", focusMode: true });
    renderColumns("a.md");
    expect(screen.getByText("sidebar")).toBeTruthy();
  });
});
