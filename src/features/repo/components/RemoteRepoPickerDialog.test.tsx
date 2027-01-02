import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RemoteRepo } from "@/api/types";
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

vi.mock("@/api", () => ({
  authApi: authApiMock,
  repoApi: repoApiMock,
  spaceApi: { list: vi.fn() },
  isAppError: (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    "kind" in value &&
    "message" in value,
  messageOf: (err: unknown) => {
    if (typeof err === "object" && err !== null && "message" in err) {
      return String((err as { message: unknown }).message);
    }
    return err instanceof Error ? err.message : String(err);
  },
  loginProviderOf: (err: unknown) => {
    if (typeof err !== "object" || err === null || !("kind" in err)) return null;
    const appErr = err as { kind?: unknown; provider?: string };
    return appErr.kind === "auth" ? (appErr.provider ?? null) : null;
  },
}));

const GITHUB_PROVIDER = {
  id: "github", displayName: "GitHub", hasToken: true, login: "alice",
  tokenPage: "https://github.com/settings/tokens", supportsCreate: true,
};
const GITEE_PROVIDER = {
  id: "gitee", displayName: "Gitee", hasToken: true, login: "alice",
  tokenPage: "https://gitee.com/profile/personal_access_tokens", supportsCreate: true,
};

function remote(overrides: Partial<RemoteRepo>): RemoteRepo {
  return {
    providerId: "github",
    fullName: "alice/notes",
    name: "notes",
    cloneUrl: "https://github.com/alice/notes.git",
    description: null,
    isPrivate: false,
    updatedAt: null,
    ...overrides,
  };
}

const REPOS = [
  remote({}),
  remote({
    fullName: "alice/daily",
    name: "daily",
    cloneUrl: "https://github.com/alice/daily.git",
    description: "日记",
    isPrivate: true,
  }),
  remote({ fullName: "alice/work", name: "work", cloneUrl: "https://github.com/alice/work.git" }),
];

const BOUND = [
  {
    id: "/a/notes",
    name: "notes",
    path: "/a/notes",
    remoteUrl: "git@github.com:alice/notes.git",
    providerId: "github",
  },
];

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>重新打开</button>
      <RemoteRepoPickerDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function renderPicker() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  useSessionStore.setState({
    repoPath: "/a/notes",
    currentNotePath: null,
    login: null,
    workspaceEpoch: 0,
  });
  authApiMock.status.mockResolvedValue({
    hasToken: true,
    repoPath: "/a/notes",
    providers: [GITHUB_PROVIDER, { ...GITEE_PROVIDER, hasToken: false }],
  });
  repoApiMock.list.mockResolvedValue(BOUND);
  repoApiMock.listRemote.mockResolvedValue(REPOS);
  repoApiMock.size.mockResolvedValue({ bytes: 0 });
});

describe("RemoteRepoPickerDialog 读取与多选添加", () => {
  it("读取仓库、标记已添加并多选绑定（不抢占当前活动仓库）", async () => {
    repoApiMock.bind.mockResolvedValue({ repoPath: "/notes/new" });
    renderPicker();

    const dialog = await screen.findByRole("dialog", { name: "从账号添加仓库" });
    expect(await within(dialog).findByText("alice/daily")).toBeTruthy();
    expect(repoApiMock.listRemote).toHaveBeenCalledWith("github");

    const boundCheckbox = within(dialog).getByRole("checkbox", { name: "选择 alice/notes" });
    expect((boundCheckbox as HTMLInputElement).checked).toBe(true);
    expect((boundCheckbox as HTMLInputElement).disabled).toBe(true);
    expect(within(dialog).getByText("已添加")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "选择 alice/daily" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "选择 alice/work" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "添加" }));

    await waitFor(() => {
      expect(repoApiMock.bind).toHaveBeenNthCalledWith(1, "https://github.com/alice/daily.git", false);
      expect(repoApiMock.bind).toHaveBeenNthCalledWith(2, "https://github.com/alice/work.git", false);
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "从账号添加仓库" })).toBeNull());
    expect(useSessionStore.getState().repoPath).toBe("/a/notes");
    expect(useSessionStore.getState().workspaceEpoch).toBe(0);
  });
});

describe("RemoteRepoPickerDialog 部分失败重试", () => {
  it("保留弹窗与失败项，重试只提交未成功的仓库", async () => {
    repoApiMock.bind
      .mockResolvedValueOnce({ repoPath: "/notes/daily" })
      .mockRejectedValueOnce(new Error("clone failed"));
    renderPicker();

    const dialog = await screen.findByRole("dialog", { name: "从账号添加仓库" });
    await within(dialog).findByText("alice/daily");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "选择 alice/daily" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "选择 alice/work" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "添加" }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("已添加 1 个仓库，1 个失败。");
    expect(alert.textContent).toContain("alice/work: clone failed");
    expect(within(dialog).getByText("已选 1 个")).toBeTruthy();

    repoApiMock.bind.mockResolvedValue({ repoPath: "/notes/work" });
    fireEvent.click(within(dialog).getByRole("button", { name: "添加" }));
    await waitFor(() =>
      expect(repoApiMock.bind).toHaveBeenLastCalledWith("https://github.com/alice/work.git", false)
    );
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "从账号添加仓库" })).toBeNull());
  });
});

describe("RemoteRepoPickerDialog 账号与错误态", () => {
  it("没有已登录账号时提示先登录，不发起读取请求", async () => {
    authApiMock.status.mockResolvedValue({
      hasToken: false,
      repoPath: null,
      providers: [{ ...GITHUB_PROVIDER, hasToken: false, login: null }],
    });
    renderPicker();

    const dialog = await screen.findByRole("dialog", { name: "从账号添加仓库" });
    expect(await within(dialog).findByText(/请先在上方账户区登录/)).toBeTruthy();
    expect(repoApiMock.listRemote).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole("button", { name: "添加" })).toBeNull();
  });

  it("读取失败（凭证失效）时提示重新登录并可重试", async () => {
    repoApiMock.listRemote
      .mockRejectedValueOnce({
        code: "AUTH_2001",
        kind: "auth",
        message: "invalid token",
        retriable: false,
        provider: "github",
      })
      .mockResolvedValueOnce(REPOS);
    renderPicker();

    const dialog = await screen.findByRole("dialog", { name: "从账号添加仓库" });
    expect(await within(dialog).findByText("invalid token")).toBeTruthy();
    expect(within(dialog).getByText("请在账户区重新登录 GitHub 后重试。")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "重试" }));
    expect(await within(dialog).findByText("alice/daily")).toBeTruthy();
    expect(repoApiMock.listRemote).toHaveBeenCalledTimes(2);
  });
});

describe("RemoteRepoPickerDialog 平台切换", () => {
  it("多个平台可切换标签并按平台读取，切换后清空已选", async () => {
    authApiMock.status.mockResolvedValue({
      hasToken: true,
      repoPath: "/a/notes",
      providers: [GITHUB_PROVIDER, GITEE_PROVIDER],
    });
    repoApiMock.listRemote.mockImplementation(async (provider: string) =>
      provider === "gitee"
        ? [
            remote({
              providerId: "gitee",
              fullName: "alice/gitee-notes",
              cloneUrl: "https://gitee.com/alice/gitee-notes.git",
            }),
          ]
        : REPOS
    );
    renderPicker();

    const dialog = await screen.findByRole("dialog", { name: "从账号添加仓库" });
    await within(dialog).findByText("alice/daily");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "选择 alice/daily" }));
    expect(within(dialog).getByText("已选 1 个")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("tab", { name: "Gitee" }));
    expect(await within(dialog).findByText("alice/gitee-notes")).toBeTruthy();
    expect(repoApiMock.listRemote).toHaveBeenCalledWith("gitee");
    await waitFor(() => expect(within(dialog).getByText("已选 0 个")).toBeTruthy());
  });
});
