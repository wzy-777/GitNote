import type { RefObject } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MobileWorkspaceShell } from "./MobileWorkspaceShell";
import type { NoteEditorHandle } from "@/features/note/components/NoteEditor";
import { useSessionStore } from "@/stores/session.store";
import { useCommandPaletteStore } from "@/stores/command-palette.store";
import { useUiStore } from "@/stores/ui.store";

const useSyncMock = vi.fn();

vi.mock("@/features/sync/hooks/useSync", () => ({
  useSync: (...args: Parameters<typeof import("@/features/sync/hooks/useSync")["useSync"]>) => useSyncMock(...args),
}));

vi.mock("@/features/sync/components/ConflictMergeDialog", () => ({
  ConflictMergeDialog: ({ open }: { open: boolean }) => (open ? <div>mobile-conflict-dialog</div> : null),
}));

vi.mock("@/queries/space.queries", () => ({
  useSpaceListQuery: () => ({ data: [{ id: "s1", spaceId: "s1", kind: "syncFolder", name: "docs", remoteUrl: null, identity: "valid", active: false }] }),
}));

useSyncMock.mockReturnValue({
    online: true,
    status: { conflicted: false, hasUncommitted: false },
    label: { text: "已同步", tone: "synced" },
    syncNow: { mutate: vi.fn() },
    isSyncing: false,
});

const flush = vi.fn().mockResolvedValue(undefined);
const editorRef = { current: { flush, setMode: vi.fn(), insertCallout: vi.fn() } } as unknown as RefObject<NoteEditorHandle>;

  function renderShell({ repoPath = "/mock-repo", currentNotePath = null, openEditorSignal = 0, onBackToList = () => undefined }: { repoPath?: string | null; currentNotePath?: string | null; openEditorSignal?: number; onBackToList?: () => void } = {}) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MobileWorkspaceShell
        repoPath={repoPath}
        currentNotePath={currentNotePath}
        editorRef={editorRef}
        openEditorSignal={openEditorSignal}
        sidebar={<div>mobile-list</div>}
        editor={<div>mobile-editor</div>}
        onBackToList={onBackToList}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useSessionStore.setState({ repoPath: "/mock-repo", currentNotePath: null });
  useUiStore.setState({ sidebarTab: "tree", browsingSpaceId: null, browsingFilePath: null });
  useCommandPaletteStore.setState({ open: false, query: "", selected: 0 });
  window.history.replaceState({}, "");
  vi.clearAllMocks();
});

describe("MobileWorkspaceShell", () => {
  it("opens the editor when a note is selected", () => {
    const { rerender } = renderShell();
    expect(screen.getByText("mobile-list")).toBeTruthy();
    expect(screen.queryByText("mobile-editor")).toBeNull();
    rerender(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MobileWorkspaceShell
          repoPath="/mock-repo"
          currentNotePath="Product/note.md"
          editorRef={editorRef}
          openEditorSignal={1}
          sidebar={<div>mobile-list</div>}
          editor={<div>mobile-editor</div>}
          onBackToList={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText("mobile-editor")).toBeTruthy();
    expect(screen.queryByText("mobile-list")).toBeNull();
  });

  it("returns to the list and flushes the editor", () => {
    renderShell({ currentNotePath: "Product/note.md", openEditorSignal: 1 });
    expect(screen.getByText("mobile-editor")).toBeTruthy();
    screen.getByRole("button", { name: "返回列表" }).click();
    expect(editorRef.current?.flush).toHaveBeenCalled();
  });

  it("编辑器页顶栏显示仓库名，不再重复下方的笔记名", () => {
    renderShell({ currentNotePath: "Product/note.md", openEditorSignal: 1 });
    expect(screen.getByRole("heading", { name: "mock-repo" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "note" })).toBeNull();
  });

  it("shows list filters and opens the command palette", () => {
    renderShell();
    screen.getByRole("tab", { name: "标签" }).click();
    expect(useUiStore.getState().sidebarTab).toBe("tags");
    screen.getByRole("button", { name: "搜索" }).click();
    expect(useCommandPaletteStore.getState().open).toBe(true);
  });

  it("列表不提供 Git 历史入口", () => {
    renderShell();
    expect(screen.queryByRole("tab", { name: "Git 历史" })).toBeNull();
  });

  it("opens the conflict resolver from the sync pill", async () => {
    useSyncMock.mockReturnValue({
      online: true,
      status: { conflicted: true, hasUncommitted: false },
      label: { text: "存在冲突", tone: "conflict" },
      syncNow: { mutate: vi.fn() },
      isSyncing: false,
    });
    renderShell();
    screen.getByRole("button", { name: "存在冲突" }).click();
    await waitFor(() => expect(screen.getByText("mobile-conflict-dialog")).toBeTruthy());
  });
});

describe("MobileWorkspaceShell / 未绑定仓库", () => {
  it("顶栏显示尚未绑定知识库并禁用同步", () => {
    useSyncMock.mockReturnValue({
      online: true,
      status: { conflicted: false, hasUncommitted: false },
      label: { text: "已同步", tone: "synced" },
      syncNow: { mutate: vi.fn() },
      isSyncing: false,
    });
    renderShell({ repoPath: null });
    expect(screen.getByText("尚未绑定知识库")).toBeTruthy();
    expect((screen.getByRole("button", { name: "立即同步" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("MobileWorkspaceShell / 同步文件夹浏览", () => {
  it("打开同步文件夹文件时进入详情视图并显示文件夹名", () => {
    useUiStore.setState({ browsingSpaceId: "s1", browsingFilePath: "docs/a.md" });
    renderShell();
    expect(screen.getByText("mobile-editor")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "docs" })).toBeTruthy();
  });

  it("只浏览同步文件夹文件树时停留在列表页并显示文件夹名", () => {
    useUiStore.setState({ browsingSpaceId: "s1", browsingFilePath: null });
    renderShell();
    expect(screen.getByText("mobile-list")).toBeTruthy();
    expect(screen.queryByText("mobile-editor")).toBeNull();
    expect(screen.getByRole("heading", { name: "docs" })).toBeTruthy();
  });

  it("点击返回列表会回调关闭浏览", () => {
    useUiStore.setState({ browsingSpaceId: "s1", browsingFilePath: "docs/a.md" });
    const onBackToList = vi.fn();
    renderShell({ onBackToList });
    screen.getByRole("button", { name: "返回列表" }).click();
    expect(onBackToList).toHaveBeenCalledTimes(1);
  });
});

describe("MobileWorkspaceShell / 同步失败", () => {
  it("移动端同步失败时展示阶段、原因与重试入口", () => {
    useSyncMock.mockReturnValue({
      online: true,
      status: { conflicted: false, hasUncommitted: false },
      label: { text: "已同步", tone: "synced" },
      syncNow: {
        mutate: vi.fn(),
        error: { code: "SYNC_4002", kind: "network", message: "连接超时", retriable: true },
      },
      isSyncing: false,
    });
    renderShell();
    expect(screen.getByRole("alert").textContent).toContain("同步失败 · 拉取 / 推送阶段");
    expect(screen.getByText("连接超时")).toBeTruthy();
    expect(screen.getByRole("button", { name: "重试同步" })).toBeTruthy();
  });
});
