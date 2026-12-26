import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/stores/session.store";
import { RepoManager } from "./RepoManager";

const repoApiMock = vi.hoisted(() => ({
  list: vi.fn(),
  size: vi.fn(),
  integrity: vi.fn(),
  resetHistory: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  switchRepo: vi.fn(),
}));

vi.mock("@/api", () => ({
  repoApi: repoApiMock,
  messageOf: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

const REPOS = [
  { id: "/a/work", name: "工作", path: "/a/work", remoteUrl: "https://gitee.com/u/work.git", providerId: "gitee" },
  { id: "/b/life", name: "生活", path: "/b/life", remoteUrl: null, providerId: null },
];

const RESET_REPORT = {
  commitId: "abcdef1234567890abcdef",
  branch: "main",
  erasedCommits: 3,
  fileCount: 5,
  pushed: true,
  backupCleanupFailed: false,
};

function renderManager() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/workspace"]}>
        <RepoManager />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function resetSession() {
  useSessionStore.setState({
    repoPath: "/a/work",
    currentNotePath: null,
    login: null,
    workspaceEpoch: 0,
  });
}

function rowOf(repoName: string) {
  const row = screen.getByText(repoName).closest("tr");
  if (!row) throw new Error(`未找到 ${repoName} 的仓库行`);
  return within(row);
}

describe("RepoManager 列表展示", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetSession();
    repoApiMock.list.mockResolvedValue(REPOS);
    repoApiMock.size.mockImplementation(async (repoId?: string) => ({
      bytes: repoId === "/a/work" ? 1536 : 2048,
    }));
  });

  it("以列表形式展示仓库、占用列与操作列", async () => {
    renderManager();

    expect(await screen.findByText("工作")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "仓库" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "占用" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "操作" })).toBeTruthy();
    expect(screen.getAllByText("当前")).toHaveLength(1);
    // 每行操作列提供 检查 / 重置历史 / 重命名 / 移除；非当前行额外提供设为当前
    expect(rowOf("工作").getByRole("button", { name: "检查" })).toBeTruthy();
    expect(rowOf("工作").getByRole("button", { name: "重置历史" })).toBeTruthy();
    expect(rowOf("工作").getByRole("button", { name: "重命名" })).toBeTruthy();
    expect(rowOf("工作").getByRole("button", { name: "移除" })).toBeTruthy();
    expect(rowOf("工作").queryByRole("button", { name: "设为当前" })).toBeNull();
    expect(rowOf("生活").getByRole("button", { name: "设为当前" })).toBeTruthy();
    // 占用列按仓库分别展示大小
    expect(await rowOf("工作").findByText("1.5 KB")).toBeTruthy();
    expect(await rowOf("生活").findByText("2.0 KB")).toBeTruthy();
  });

  it("按远端平台展示标签，没有远端的仓库不展示平台标签", async () => {
    renderManager();
    await screen.findByText("工作");
    expect(rowOf("工作").getByText("Gitee")).toBeTruthy();
    expect(screen.queryByText("GitHub")).toBeNull();
  });

  it("列表上方不再常驻检查/重置卡片", async () => {
    renderManager();
    await screen.findByText("工作");
    expect(screen.queryByText("检查完整性")).toBeNull();
    expect(screen.queryByText("重置为单次提交")).toBeNull();
  });

  it("设置页不再提供添加仓库入口（添加入口已移动到工作台侧边栏）", async () => {
    renderManager();
    await screen.findByText("工作");
    expect(screen.queryByRole("button", { name: "添加仓库" })).toBeNull();
    expect(screen.queryByText("添加仓库")).toBeNull();
  });

  it("点击操作列的设为当前切换活动仓库", async () => {
    repoApiMock.switchRepo.mockResolvedValue("/b/life");
    renderManager();
    await screen.findByText("工作");
    fireEvent.click(rowOf("生活").getByRole("button", { name: "设为当前" }));
    await waitFor(() => {
      expect(repoApiMock.switchRepo).toHaveBeenCalledWith("/b/life");
    });
  });
});

describe("RepoManager 操作列：检查", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetSession();
    repoApiMock.list.mockResolvedValue(REPOS);
    repoApiMock.size.mockResolvedValue({ bytes: 1536 });
  });

  it("点击检查：刷新该仓库占用并在弹窗展示完整性结果", async () => {
    let workBytes = 1536;
    repoApiMock.size.mockImplementation(async (repoId?: string) => ({
      bytes: repoId === "/a/work" ? workBytes : 2048,
    }));
    repoApiMock.integrity.mockResolvedValue({
      ok: false,
      issues: [{ code: "REPO_3102", severity: "error", message: "Git 对象损坏或缺失", fixHint: "重新克隆" }],
    });
    renderManager();
    await screen.findByText("工作");
    await rowOf("工作").findByText("1.5 KB");
    workBytes = 2048;

    fireEvent.click(rowOf("工作").getByRole("button", { name: "检查" }));

    const dialog = await screen.findByRole("dialog", { name: /仓库完整性/ });
    expect(within(dialog).getByText(/REPO_3102/)).toBeTruthy();
    expect(repoApiMock.integrity).toHaveBeenCalledWith("/a/work");
    expect(await rowOf("工作").findByText("2.0 KB")).toBeTruthy();
  });

});

describe("RepoManager 操作列：重置/重命名/移除", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetSession();
    repoApiMock.list.mockResolvedValue(REPOS);
    repoApiMock.size.mockResolvedValue({ bytes: 1536 });
  });

  it("点击重置历史：弹窗按该仓库执行重置", async () => {
    repoApiMock.resetHistory.mockResolvedValue(RESET_REPORT);
    renderManager();
    await screen.findByText("工作");

    fireEvent.click(rowOf("工作").getByRole("button", { name: "重置历史" }));
    const dialog = await screen.findByRole("dialog", { name: "重置为单次提交" });
    fireEvent.change(within(dialog).getByLabelText(/输入仓库名称/), { target: { value: "工作" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "确认重置" }));

    await waitFor(() => {
      expect(repoApiMock.resetHistory).toHaveBeenCalledWith("note: reset history", "/a/work");
    });
  });

  it("操作列重命名弹窗提交时调用 rename", async () => {
    repoApiMock.rename.mockResolvedValue(null);
    renderManager();
    await screen.findByText("工作");
    fireEvent.click(rowOf("工作").getByRole("button", { name: "重命名" }));
    const input = screen.getByPlaceholderText("仓库名称") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "研发" } });
    fireEvent.click(screen.getByText("保存"));
    await waitFor(() => {
      expect(repoApiMock.rename).toHaveBeenCalledWith("/a/work", "研发");
    });
  });

  it("操作列移除弹窗确认时调用 remove 并关闭", async () => {
    repoApiMock.remove.mockResolvedValue("/a/work");
    renderManager();
    await screen.findByText("工作");
    fireEvent.click(rowOf("生活").getByRole("button", { name: "移除" }));
    const dialog = await screen.findByRole("dialog", { name: "移除仓库" });
    expect(within(dialog).getByText(/确定移除「生活」/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "移除" }));
    await waitFor(() => {
      expect(repoApiMock.remove).toHaveBeenCalledWith("/b/life");
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "移除仓库" })).toBeNull());
  });
});
