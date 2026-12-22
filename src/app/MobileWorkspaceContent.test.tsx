import type { ReactNode, RefObject } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteEditorHandle } from "@/features/note/components/NoteEditor";
import type { WorkspaceActions } from "@/pages/workspace/useWorkspaceActions";
import { useSessionStore } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";

vi.mock("@/features/mobile-shell/components/MobileWorkspaceShell", () => ({
  MobileWorkspaceShell: ({ editor, onBackToList }: { editor: ReactNode; onBackToList: () => void }) => (
    <div>
      <button type="button" onClick={onBackToList}>back</button>
      {editor}
    </div>
  ),
}));
vi.mock("@/pages/workspace/WorkspaceSidebar", () => ({ WorkspaceSidebar: () => <div>sidebar</div> }));
vi.mock("@/features/note/components/NoteEditor", () => ({
  NoteEditor: ({ onOpenTag }: { onOpenTag?: (tag: string) => void }) => (
    <div>
      note-editor
      <button type="button" onClick={() => onOpenTag?.("工作")}>open-tag</button>
    </div>
  ),
}));
vi.mock("@/features/space-browser/components/SpaceBrowserPane", () => ({
  SpaceBrowserPane: ({ spaceId }: { spaceId: string }) => <div>{`pane:${spaceId}`}</div>,
}));

import { MobileWorkspaceContent } from "./MobileWorkspaceContent";

const actions = {
  createdPath: null,
  requestNew: vi.fn(),
  requestNewFolder: vi.fn(),
  importFiles: vi.fn(),
  importNotes: vi.fn(),
  setMoveTarget: vi.fn(),
  setRenameTarget: vi.fn(),
} as unknown as WorkspaceActions;

function renderContent() {
  return render(
    <MobileWorkspaceContent
      repoPath="/repo"
      currentNotePath="a.md"
      editorRef={{ current: null } as RefObject<NoteEditorHandle | null>}
      actions={actions}
      onSelect={() => undefined}
    />,
  );
}

beforeEach(() => {
  useUiStore.setState({ browsingSpaceId: null, locale: "zh-CN", sidebarTab: "tree", focusedTag: null });
  useSessionStore.setState({ repoPath: "/repo", currentNotePath: null, login: null, workspaceEpoch: 0 });
});

describe("MobileWorkspaceContent", () => {
  it("浏览同步文件夹时用浏览面板覆盖仍挂载的笔记编辑器", () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    renderContent();
    expect(screen.getByText("pane:s1")).toBeTruthy();
    const editor = screen.getByText("note-editor");
    expect(editor.parentElement?.getAttribute("aria-hidden")).toBe("true");
    expect(editor.parentElement?.hasAttribute("inert")).toBe(true);
  });

  it("返回列表时关闭同步文件夹浏览并清空当前笔记", () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    useSessionStore.setState({ currentNotePath: "a.md" });
    renderContent();
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
    expect(useSessionStore.getState().currentNotePath).toBeNull();
  });

  it("点击富文本标签后切到标签索引并回到列表", () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    useSessionStore.setState({ currentNotePath: "a.md" });
    renderContent();
    fireEvent.click(screen.getByText("open-tag"));

    expect(useUiStore.getState().sidebarTab).toBe("tags");
    expect(useUiStore.getState().focusedTag).toBe("工作");
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
    expect(useSessionStore.getState().currentNotePath).toBeNull();
  });
});
