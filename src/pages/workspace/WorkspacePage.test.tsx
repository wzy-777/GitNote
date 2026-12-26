import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAutoMaintenanceStore } from "@/stores/auto-maintenance.store";
import { useSessionStore } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";

vi.mock("@/features/sync/hooks/useStartupSync", () => ({ useStartupSync: () => false }));
vi.mock("@/queries/auth.queries", () => ({
  useAuthStatusQuery: () => ({ isLoading: false, data: { repoPath: "/repo" } }),
}));
vi.mock("./useWorkspaceActions", () => ({ useWorkspaceActions: () => ({}) }));
vi.mock("@/app/ShellSwitcher", () => ({
  WorkspaceShellSwitcher: ({ onSelect }: { onSelect: (path: string) => void }) => (
    <button type="button" onClick={() => void onSelect("note.md")}>select</button>
  ),
}));

import { WorkspacePage } from "./index";

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WorkspacePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useUiStore.setState({ browsingSpaceId: null, locale: "zh-CN" });
  useSessionStore.setState({ repoPath: "/repo", currentNotePath: null, login: null, workspaceEpoch: 0 });
  useAutoMaintenanceStore.setState({ autoSyncMinutes: 0, autoHistoryResetDays: 0 });
});

describe("WorkspacePage 同步文件夹浏览清理", () => {
  it("工作区挂载时清除残留的同步文件夹浏览态", () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    renderPage();
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });

  it("选中笔记时退出同步文件夹浏览并打开笔记", async () => {
    renderPage();
    act(() => { useUiStore.setState({ browsingSpaceId: "s1" }); });
    fireEvent.click(screen.getByRole("button", { name: "select" }));
    await waitFor(() => expect(useUiStore.getState().browsingSpaceId).toBeNull());
    expect(useSessionStore.getState().currentNotePath).toBe("note.md");
  });

  it("外部 navigateTo 打开笔记时也退出同步文件夹浏览", async () => {
    renderPage();
    act(() => { useUiStore.setState({ browsingSpaceId: "s1" }); });
    act(() => { useSessionStore.getState().navigateTo({ path: "captured.md" }); });
    await waitFor(() => expect(useUiStore.getState().browsingSpaceId).toBeNull());
    expect(useSessionStore.getState().currentNotePath).toBe("captured.md");
  });
});
