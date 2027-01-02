import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAutoMaintenanceStore } from "@/stores/auto-maintenance.store";
import { useSessionStore } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";

const authState = vi.hoisted(() => ({
  value: {
    isLoading: false,
    data: { repoPath: "/repo" } as { hasToken?: boolean; repoPath: string | null } | undefined,
  },
}));

vi.mock("@/features/sync/hooks/useStartupSync", () => ({ useStartupSync: () => false }));
vi.mock("@/queries/auth.queries", () => ({
  useAuthStatusQuery: () => authState.value,
}));
vi.mock("./useWorkspaceActions", () => ({ useWorkspaceActions: () => ({}) }));
vi.mock("@/app/ShellSwitcher", () => ({
  WorkspaceShellSwitcher: ({ repoPath, onSelect }: { repoPath: string | null; onSelect: (path: string) => void }) => (
    <div>
      <span>shell:{repoPath ?? "none"}</span>
      <button type="button" onClick={() => void onSelect("note.md")}>select</button>
    </div>
  ),
}));

import { WorkspacePage } from "./index";

function pageElement(client: QueryClient, initialEntry: string) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/workspace" element={<WorkspacePage />} />
          <Route path="/setup" element={<div>setup-page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderPage(initialEntry = "/workspace") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { ...render(pageElement(client, initialEntry)), client };
}

beforeEach(() => {
  authState.value = { isLoading: false, data: { hasToken: true, repoPath: "/repo" } };
  useUiStore.setState({ browsingSpaceId: null, browsingFilePath: null, locale: "zh-CN", addRepoDialogOpen: false });
  useSessionStore.setState({ repoPath: "/repo", currentNotePath: null, login: null, workspaceEpoch: 0 });
  useAutoMaintenanceStore.setState({ autoSyncMinutes: 0, autoHistoryResetDays: 0 });
});

describe("WorkspacePage 启动进入工作区", () => {
  it("未登录且未绑定仓库时直接进入工作区空态，不跳转 /setup", async () => {
    authState.value = { isLoading: false, data: { hasToken: false, repoPath: null } };
    useSessionStore.setState({ repoPath: null, currentNotePath: null, login: null, workspaceEpoch: 0 });

    renderPage();

    expect(await screen.findByText("shell:none")).toBeTruthy();
    expect(screen.queryByText("setup-page")).toBeNull();
    expect(useSessionStore.getState().repoPath).toBeNull();
  });

  it("已登录但未绑定仓库时直接进入工作区", async () => {
    authState.value = { isLoading: false, data: { hasToken: true, repoPath: null } };
    useSessionStore.setState({ repoPath: null, currentNotePath: null, login: null, workspaceEpoch: 0 });

    renderPage();

    expect(await screen.findByText("shell:none")).toBeTruthy();
    expect(screen.queryByText("setup-page")).toBeNull();
  });

  it("已绑定仓库时回填会话 repoPath 后进入工作区", async () => {
    authState.value = { isLoading: false, data: { hasToken: true, repoPath: "/repo" } };
    useSessionStore.setState({ repoPath: null, currentNotePath: null, login: null, workspaceEpoch: 0 });

    renderPage();

    expect(await screen.findByText("shell:/repo")).toBeTruthy();
    expect(useSessionStore.getState().repoPath).toBe("/repo");
  });

  it("认证状态加载完成后不因缺少仓库而离开工作区", async () => {
    authState.value = { isLoading: true, data: undefined };
    useSessionStore.setState({ repoPath: null, currentNotePath: null, login: null, workspaceEpoch: 0 });

    const { rerender, client } = renderPage();
    expect(screen.queryByText("shell:none")).toBeNull();

    authState.value = { isLoading: false, data: { hasToken: false, repoPath: null } };
    rerender(pageElement(client, "/workspace"));
    expect(await screen.findByText("shell:none")).toBeTruthy();
    expect(screen.queryByText("setup-page")).toBeNull();
  });

  it("认证状态查询失败时仍进入工作区空态", async () => {
    authState.value = { isLoading: false, data: undefined };
    useSessionStore.setState({ repoPath: null, currentNotePath: null, login: null, workspaceEpoch: 0 });

    renderPage();

    expect(await screen.findByText("shell:none")).toBeTruthy();
    expect(screen.queryByText("setup-page")).toBeNull();
  });
});

describe("WorkspacePage 同步文件夹浏览清理", () => {
  it("工作区挂载时清除残留的同步文件夹浏览态", async () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    renderPage();
    await screen.findByText("shell:/repo");
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });

  it("选中笔记时退出同步文件夹浏览并打开笔记", async () => {
    renderPage();
    await screen.findByText("shell:/repo");
    act(() => { useUiStore.setState({ browsingSpaceId: "s1" }); });
    fireEvent.click(screen.getByRole("button", { name: "select" }));
    await waitFor(() => expect(useUiStore.getState().browsingSpaceId).toBeNull());
    expect(useSessionStore.getState().currentNotePath).toBe("note.md");
  });

  it("外部 navigateTo 打开笔记时也退出同步文件夹浏览", async () => {
    renderPage();
    await screen.findByText("shell:/repo");
    act(() => { useUiStore.setState({ browsingSpaceId: "s1" }); });
    act(() => { useSessionStore.getState().navigateTo({ path: "captured.md" }); });
    await waitFor(() => expect(useUiStore.getState().browsingSpaceId).toBeNull());
    expect(useSessionStore.getState().currentNotePath).toBe("captured.md");
  });
});
