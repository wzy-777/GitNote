import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/stores/session.store";
import { RemoteRepoPickerDialog } from "./RemoteRepoPickerDialog";

const authApiMock = vi.hoisted(() => ({ status: vi.fn() }));
const repoApiMock = vi.hoisted(() => ({
  list: vi.fn(),
  listRemote: vi.fn(),
  bind: vi.fn(),
  create: vi.fn(),
  size: vi.fn(),
}));
const flushDrafts = vi.hoisted(() => vi.fn());

vi.mock("@/api", () => ({
  authApi: authApiMock,
  repoApi: repoApiMock,
  spaceApi: { list: vi.fn() },
  isAppError: () => false,
  messageOf: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  loginProviderOf: () => null,
}));
vi.mock("@/features/note/utils/draftRegistry", () => ({ flushPendingDrafts: flushDrafts }));

function Harness() {
  const [open, setOpen] = useState(true);
  return <RemoteRepoPickerDialog open={open} onClose={() => setOpen(false)} />;
}

function renderPicker() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  flushDrafts.mockResolvedValue(undefined);
  repoApiMock.list.mockResolvedValue([]);
  repoApiMock.size.mockResolvedValue({ bytes: 0 });
  useSessionStore.setState({
    repoPath: "/a/notes",
    currentNotePath: null,
    login: null,
    workspaceEpoch: 0,
  });
  authApiMock.status.mockResolvedValue({
    hasToken: true,
    repoPath: "/a/notes",
    providers: [
      {
        id: "github",
        displayName: "GitHub",
        hasToken: true,
        login: "alice",
        tokenPage: "",
        supportsCreate: true,
      },
    ],
  });
});

describe("RemoteRepoPickerDialog 新建仓库", () => {
  it("切换到新建仓库页，创建成功后关闭弹窗并切换到新仓库", async () => {
    repoApiMock.create.mockResolvedValue({ repoPath: "/notes/created" });
    renderPicker();

    const dialog = await screen.findByRole("dialog", { name: "从账号添加仓库" });
    fireEvent.click(within(dialog).getByRole("tab", { name: "新建仓库" }));
    fireEvent.change(within(dialog).getByPlaceholderText("仓库名（如 my-notes）"), {
      target: { value: "created-notes" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建并绑定" }));

    await waitFor(() =>
      expect(repoApiMock.create).toHaveBeenCalledWith("github", "created-notes", true)
    );
    expect(flushDrafts).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "从账号添加仓库" })).toBeNull());
    expect(useSessionStore.getState().repoPath).toBe("/notes/created");
  });

  it("未登录平台时提示先到设置页登录，不展示就地登录按钮", async () => {
    authApiMock.status.mockResolvedValue({
      hasToken: false,
      repoPath: null,
      providers: [{ id: "github", displayName: "GitHub", hasToken: false, login: null, tokenPage: "", supportsCreate: true }],
    });
    renderPicker();

    const dialog = await screen.findByRole("dialog", { name: "从账号添加仓库" });
    fireEvent.click(within(dialog).getByRole("tab", { name: "新建仓库" }));
    expect(await within(dialog).findByText("需要先登录 GitHub 账号才能新建仓库。")).toBeTruthy();
    expect(within(dialog).getByText("请先到「设置 → 账户与仓库」登录 GitHub 账号。")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "登录 GitHub 后继续" })).toBeNull();
  });
});
