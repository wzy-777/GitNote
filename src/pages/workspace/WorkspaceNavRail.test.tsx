import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncStatus } from "@/api/types";
import type { SyncController } from "@/features/sync/hooks/useSync";
import { useUiStore } from "@/stores/ui.store";
import { WorkspaceNavRail } from "./WorkspaceNavRail";

vi.mock("@/features/sync/components/ConflictMergeDialog", () => ({
  ConflictMergeDialog: () => <div>conflict-dialog</div>,
}));

interface SyncOverrides {
  online?: boolean;
  status?: Partial<SyncStatus>;
  syncNowError?: unknown;
  mutate?: () => void;
  isSyncing?: boolean;
  resolving?: boolean;
}

function makeSync({ online = true, status, syncNowError = null, mutate = vi.fn(), isSyncing = false, resolving = false }: SyncOverrides = {}): SyncController {
  return {
    online,
    status: { ahead: 0, behind: 0, hasUncommitted: false, conflicted: false, ...status },
    label: { text: "已同步", tone: "synced" },
    syncNow: { mutate, error: syncNowError },
    resolve: { mutate: vi.fn(), isPending: false },
    checkpoint: { mutate: vi.fn(), isPending: false },
    isSyncing,
    retry: null,
    cancelRetry: vi.fn(),
    resolving,
  } as unknown as SyncController;
}

function renderRail(sync: SyncController) {
  return render(<WorkspaceNavRail repoPath="/repo" startupSyncing={false} sync={sync} />);
}

function dotToneOf(button: HTMLElement): string | null | undefined {
  return button.querySelector("[data-sync-tone]")?.getAttribute("data-sync-tone");
}

beforeEach(() => {
  useUiStore.setState({ sidebarTab: "tree", conflictDialogOpen: false, locale: "zh-CN" });
});

describe("WorkspaceNavRail 工作台同步状态", () => {
  it("不再渲染独立同步按钮，导航顺序为工作台 / 最近 / 收藏 / 标签 / 设置", () => {
    renderRail(makeSync());

    const labels = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual(["工作台", "最近", "收藏", "标签", "设置"]);
    expect(screen.queryByRole("button", { name: "立即同步" })).toBeNull();
  });

  it("已同步时状态点为绿色，点击工作台只切换标签且不触发同步", () => {
    const mutate = vi.fn();
    useUiStore.setState({ sidebarTab: "recent" });
    renderRail(makeSync({ mutate }));

    const button = screen.getByRole("button", { name: "工作台" });
    expect(dotToneOf(button)).toBe("synced");
    expect(button.querySelector("[data-sync-tone]")?.className).toContain("bg-success");
    fireEvent.click(button);

    expect(useUiStore.getState().sidebarTab).toBe("tree");
    expect(mutate).not.toHaveBeenCalled();
  });

  it("未同步时为黄点，点击工作台触发同步并旋转图标，完成后变绿", () => {
    const mutate = vi.fn();
    const pending = makeSync({ mutate, status: { ahead: 1 } });
    const { rerender } = renderRail(pending);

    const button = screen.getByRole("button", { name: "工作台" });
    expect(dotToneOf(button)).toBe("pending");
    expect(button.querySelector("[data-sync-tone]")?.className).toContain("bg-warning");
    expect(button.querySelector("svg")?.classList.contains("animate-spin")).toBe(false);
    fireEvent.click(button);
    expect(useUiStore.getState().sidebarTab).toBe("tree");
    expect(mutate).toHaveBeenCalledTimes(1);

    rerender(<WorkspaceNavRail repoPath="/repo" startupSyncing={false} sync={makeSync({ mutate, status: { ahead: 1 }, isSyncing: true })} />);
    const syncing = screen.getByRole("button", { name: "工作台" });
    expect(syncing.querySelector("svg")?.classList.contains("animate-spin")).toBe(true);
    expect(dotToneOf(syncing)).toBe("pending");

    rerender(<WorkspaceNavRail repoPath="/repo" startupSyncing={false} sync={makeSync({ mutate })} />);
    const synced = screen.getByRole("button", { name: "工作台" });
    expect(dotToneOf(synced)).toBe("synced");
    expect(synced.querySelector("svg")?.classList.contains("animate-spin")).toBe(false);
  });

});

describe("WorkspaceNavRail 冲突与失败入口", () => {
  it("冲突时保留「解决同步冲突」入口并用红点提示", async () => {
    const mutate = vi.fn();
    renderRail(makeSync({ mutate, status: { conflicted: true } }));

    const button = screen.getByRole("button", { name: "解决同步冲突" });
    expect(dotToneOf(button)).toBe("conflict");
    fireEvent.click(button);

    await waitFor(() => expect(useUiStore.getState().conflictDialogOpen).toBe(true));
    expect(mutate).not.toHaveBeenCalled();
    expect(await screen.findByText("conflict-dialog")).toBeTruthy();
  });

  it("同步失败时显示失败入口与红点，点击工作台重试同步", () => {
    const mutate = vi.fn();
    renderRail(makeSync({
      mutate,
      status: { ahead: 1 },
      syncNowError: { code: "SYNC_4002", kind: "network", message: "连接超时", retriable: true },
    }));

    const button = screen.getByRole("button", { name: "同步失败" });
    expect(dotToneOf(button)).toBe("conflict");
    expect(button.querySelector("[data-sync-tone]")?.className).toContain("bg-danger");
    fireEvent.click(button);

    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("离线且无待同步内容时状态点为灰色", () => {
    renderRail(makeSync({ online: false }));

    const button = screen.getByRole("button", { name: "工作台" });
    expect(dotToneOf(button)).toBe("offline");
  });

  it("未绑定仓库时显示「尚未绑定知识库」灰点，点击工作台不触发同步", () => {
    const mutate = vi.fn();
    render(<WorkspaceNavRail repoPath={null} startupSyncing={false} sync={makeSync({ mutate, status: { ahead: 1 } })} />);

    const button = screen.getByRole("button", { name: "尚未绑定知识库" });
    expect(dotToneOf(button)).toBe("offline");
    fireEvent.click(button);
    expect(useUiStore.getState().sidebarTab).toBe("tree");
    expect(mutate).not.toHaveBeenCalled();
  });
});
