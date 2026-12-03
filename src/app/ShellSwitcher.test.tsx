import type { RefObject } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceShellSwitcher } from "./ShellSwitcher";
import type { WorkspaceActions } from "@/pages/workspace/useWorkspaceActions";
import type { NoteEditorHandle } from "@/features/note/components/NoteEditor";

const viewport = vi.hoisted(() => ({ isMobile: false }));

vi.mock("@/hooks/useIsMobileViewport", () => ({
  useIsMobileViewport: () => viewport.isMobile,
}));

vi.mock("@/pages/workspace/WorkspaceLayout", () => ({
  WorkspaceLayout: () => <div data-testid="desktop-shell" />,
}));

vi.mock("./MobileWorkspaceContent", () => ({
  MobileWorkspaceContent: () => <div data-testid="mobile-shell" />,
}));

vi.mock("@/features/file-tree/components/NewFolderDialog", () => ({ NewFolderDialog: () => null }));
vi.mock("@/features/note/components/MoveNoteDialog", () => ({ MoveNoteDialog: () => null }));
vi.mock("@/features/note/components/RenameNoteDialog", () => ({ RenameNoteDialog: () => null }));
const paletteActions = vi.hoisted(() => ({ current: null as { onRequestGraph?: () => void; onRequestCommit?: () => void } | null }));

vi.mock("@/features/search/components/CommandPalette", () => ({
  CommandPalette: ({ actions }: { actions: { onRequestGraph?: () => void; onRequestCommit?: () => void } }) => {
    paletteActions.current = actions;
    return null;
  },
}));

const actions = {
  folderDialog: { open: false, dir: "" },
  existingDirs: new Set<string>(),
  moveTarget: null,
  renameTarget: null,
  createdPath: null,
  requestNew: vi.fn(),
  requestNewFolder: vi.fn(),
  importFiles: vi.fn(),
  importNotes: vi.fn(),
  setMoveTarget: vi.fn(),
  setRenameTarget: vi.fn(),
  closeFolder: vi.fn(),
  handleCreateFolder: vi.fn(),
  documentImport: {
    state: { open: false, phase: "idle", fileName: "", dir: "", progress: { current: 0, total: 0 }, result: null, error: null, errorDetail: null },
    start: vi.fn(),
    retry: vi.fn(),
    confirm: vi.fn(),
    cancel: vi.fn(),
  },
} as unknown as WorkspaceActions;

function renderSwitcher() {
  const editorRef = { current: null } as RefObject<NoteEditorHandle | null>;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WorkspaceShellSwitcher
        repoPath="/repo"
        startupSyncing={false}
        currentNotePath={null}
        editorRef={editorRef}
        actions={actions}
        onSelect={vi.fn()}
        onMoved={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe("WorkspaceShellSwitcher", () => {
  beforeEach(() => {
    viewport.isMobile = false;
    paletteActions.current = null;
  });

  it("桌面视口渲染桌面三栏壳", () => {
    renderSwitcher();
    expect(screen.getByTestId("desktop-shell")).toBeTruthy();
    expect(screen.queryByTestId("mobile-shell")).toBeNull();
  });

  it("移动视口渲染移动单栏壳", () => {
    viewport.isMobile = true;
    renderSwitcher();
    expect(screen.getByTestId("mobile-shell")).toBeTruthy();
    expect(screen.queryByTestId("desktop-shell")).toBeNull();
  });

  it("桌面视口向命令面板注册 Git 历史入口", () => {
    renderSwitcher();
    expect(paletteActions.current?.onRequestGraph).toBeTypeOf("function");
  });

  it("移动视口不向命令面板注册 Git 历史入口", () => {
    viewport.isMobile = true;
    renderSwitcher();
    expect(paletteActions.current).not.toBeNull();
    expect(paletteActions.current?.onRequestCommit).toBeTypeOf("function");
    expect(paletteActions.current?.onRequestGraph).toBeUndefined();
  });
});
