import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutoMaintenanceStore } from "@/stores/auto-maintenance.store";
import { useAutoMaintenance } from "./useAutoMaintenance";

const syncApiMock = vi.hoisted(() => ({
  syncNow: vi.fn(),
  status: vi.fn(),
  statusFiles: vi.fn(),
  workingDiff: vi.fn(),
  discard: vi.fn(),
  cancelSyncRetry: vi.fn(),
  commit: vi.fn(),
  pull: vi.fn(),
  push: vi.fn(),
  resolveConflict: vi.fn(),
  conflicts: vi.fn(),
  resolveFile: vi.fn(),
  exportConflicts: vi.fn(),
}));
const repoApiMock = vi.hoisted(() => ({ resetHistory: vi.fn() }));

vi.mock("@/api", () => ({ syncApi: syncApiMock, repoApi: repoApiMock }));

function createWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

const MINUTE = 60_000;
const DAY = 86_400_000;

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function setupTimers() {
  vi.useFakeTimers();
  vi.resetAllMocks();
  syncApiMock.syncNow.mockResolvedValue({ ahead: 0, behind: 0, hasUncommitted: false, conflicted: false });
  repoApiMock.resetHistory.mockResolvedValue({
    commitId: "abc",
    branch: "main",
    erasedCommits: 1,
    fileCount: 1,
    pushed: true,
    backupCleanupFailed: false,
  });
  useAutoMaintenanceStore.setState({ autoSyncMinutes: 0, autoHistoryResetDays: 0 });
}

describe("useAutoMaintenance", () => {
  beforeEach(setupTimers);

  afterEach(() => {
    vi.useRealTimers();
  });

  it("默认关闭与未绑定仓库时不触发", async () => {
    const wrapper = createWrapper();
    const first = renderHook(() => useAutoMaintenance("/a/work"), { wrapper });
    await advance(DAY * 31);
    expect(syncApiMock.syncNow).not.toHaveBeenCalled();
    expect(repoApiMock.resetHistory).not.toHaveBeenCalled();
    first.unmount();

    useAutoMaintenanceStore.setState({ autoSyncMinutes: 15 });
    renderHook(() => useAutoMaintenance(null), { wrapper });
    await advance(MINUTE * 60);
    expect(syncApiMock.syncNow).not.toHaveBeenCalled();
  });

  it("按设定分钟数周期性触发自动同步", async () => {
    useAutoMaintenanceStore.setState({ autoSyncMinutes: 15 });
    const wrapper = createWrapper();
    renderHook(() => useAutoMaintenance("/a/work"), { wrapper });

    await advance(MINUTE * 14);
    expect(syncApiMock.syncNow).not.toHaveBeenCalled();
    await advance(MINUTE);
    expect(syncApiMock.syncNow).toHaveBeenCalledTimes(1);
    await advance(MINUTE * 15);
    expect(syncApiMock.syncNow).toHaveBeenCalledTimes(2);
  });

  it("按设定天数触发自动重置历史（含 30 天的长定时）", async () => {
    useAutoMaintenanceStore.setState({ autoHistoryResetDays: 30 });
    const wrapper = createWrapper();
    renderHook(() => useAutoMaintenance("/a/work"), { wrapper });

    await advance(DAY * 29);
    expect(repoApiMock.resetHistory).not.toHaveBeenCalled();
    await advance(DAY);
    expect(repoApiMock.resetHistory).toHaveBeenCalledWith("note: reset history", undefined);
  });

  it("自动重置失败时静默跳过，不影响后续周期", async () => {
    useAutoMaintenanceStore.setState({ autoHistoryResetDays: 1 });
    repoApiMock.resetHistory.mockRejectedValueOnce(new Error("远端领先"));
    const wrapper = createWrapper();
    renderHook(() => useAutoMaintenance("/a/work"), { wrapper });

    await advance(DAY);
    expect(repoApiMock.resetHistory).toHaveBeenCalledTimes(1);
    await advance(DAY);
    expect(repoApiMock.resetHistory).toHaveBeenCalledTimes(2);
  });
});
