import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddRepoDialog } from "./AddRepoDialog";

const providers = [
  { id: "github", displayName: "GitHub", hasToken: false, login: null, tokenPage: "https://github.com/settings/tokens", supportsCreate: true },
  { id: "gitee", displayName: "Gitee", hasToken: false, login: null, tokenPage: "https://gitee.com/profile/personal_access_tokens", supportsCreate: true },
];

const authApiMock = vi.hoisted(() => ({
  status: vi.fn(),
  validateToken: vi.fn(),
  saveToken: vi.fn(),
}));

const repoApiMock = vi.hoisted(() => ({
  bind: vi.fn(),
  create: vi.fn(),
}));

vi.mock("@/api", () => ({
  authApi: authApiMock,
  repoApi: repoApiMock,
  openExternal: vi.fn(() => Promise.resolve()),
  isAppError: () => false,
  messageOf: (err: unknown) =>
    err && typeof err === "object" && "message" in err
      ? String((err as { message: unknown }).message)
      : String(err),
  loginProviderOf: (err: unknown) =>
    err && typeof err === "object" && (err as { kind?: string }).kind === "auth"
      ? ((err as { provider?: string }).provider ?? null)
      : null,
}));

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onAdded = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <AddRepoDialog open onClose={onClose} onAdded={onAdded} />
    </QueryClientProvider>,
  );
  return { queryClient, onAdded, onClose };
}

async function loginThrough() {
  const input = await screen.findByPlaceholderText("粘贴 GitHub 访问令牌");
  fireEvent.change(input, { target: { value: "ghp_x" } });
  fireEvent.click(screen.getByText("校验 Token"));
  await screen.findByText("small-dream");
  fireEvent.click(screen.getByText("确认并继续"));
}

function mockBindMissingToken() {
  repoApiMock.bind.mockRejectedValue({
    code: "AUTH_2001",
    kind: "auth",
    message: "auth error: 尚未配置 GitHub 的访问令牌，请先登录 GitHub 账号",
    retriable: false,
    provider: "github",
  });
}

async function requestGithubLogin() {
  const urlInput = await screen.findByPlaceholderText("https://github.com/user/my-notes.git");
  fireEvent.change(urlInput, { target: { value: "https://github.com/u/r.git" } });
  fireEvent.click(screen.getByText("绑定"));
  await screen.findByText("auth error: 尚未配置 GitHub 的访问令牌，请先登录 GitHub 账号");
  fireEvent.click(screen.getByText("登录 GitHub 后继续"));
}

describe("AddRepoDialog 登录与补登录", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authApiMock.status.mockResolvedValue({ hasToken: true, repoPath: null, providers });
  });

  it("绑定缺少凭证时就地登录，登录成功后回到绑定表单并保留地址", async () => {
    mockBindMissingToken();
    authApiMock.validateToken.mockResolvedValue({ login: "small-dream" });
    authApiMock.saveToken.mockResolvedValue(null);
    authApiMock.status
      .mockResolvedValueOnce({ hasToken: true, repoPath: null, providers })
      .mockResolvedValue({
        hasToken: true,
        repoPath: null,
        providers: providers.map((provider) =>
          provider.id === "github" ? { ...provider, hasToken: true, login: "small-dream" } : provider
        ),
      });

    const { queryClient } = renderDialog();
    await requestGithubLogin();
    await loginThrough();

    await waitFor(() => {
      expect(authApiMock.saveToken).toHaveBeenCalledWith("github", "ghp_x", "small-dream");
    });
    const restored = await screen.findByPlaceholderText("https://github.com/user/my-notes.git");
    expect((restored as HTMLInputElement).value).toBe("https://github.com/u/r.git");
    await waitFor(() => {
      const cached = queryClient.getQueryData<{ providers: typeof providers }>(["auth-status"]);
      expect(cached?.providers.find((provider) => provider.id === "github")?.hasToken).toBe(true);
    });
  });
});

describe("AddRepoDialog 补登录分支", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authApiMock.status.mockResolvedValue({ hasToken: true, repoPath: null, providers });
  });

  it("补登录步骤可以放弃并返回绑定表单", async () => {
    repoApiMock.bind.mockRejectedValue({
      code: "AUTH_2001",
      kind: "auth",
      message: "尚未配置 Gitee 的访问令牌",
      retriable: false,
      provider: "gitee",
    });

    renderDialog();

    const urlInput = await screen.findByPlaceholderText("https://github.com/user/my-notes.git");
    fireEvent.change(urlInput, { target: { value: "https://gitee.com/u/r.git" } });
    fireEvent.click(screen.getByText("绑定"));
    fireEvent.click(await screen.findByText("登录 Gitee 后继续"));

    await screen.findByPlaceholderText("粘贴 Gitee 访问令牌");
    fireEvent.click(screen.getByText("返回"));

    expect(await screen.findByText("绑定已有仓库")).toBeTruthy();
    expect((screen.getByPlaceholderText("https://github.com/user/my-notes.git") as HTMLInputElement).value)
      .toBe("https://gitee.com/u/r.git");
  });

  it("新建仓库缺少平台账号时给出登录入口", async () => {
    authApiMock.status.mockResolvedValue({ hasToken: false, repoPath: null, providers });

    renderDialog();

    fireEvent.click(await screen.findByText("新建仓库"));
    fireEvent.click(await screen.findByText("登录 GitHub 后继续"));

    expect(await screen.findByPlaceholderText("粘贴 GitHub 访问令牌")).toBeTruthy();
  });

  it("保存 token 失败时显示错误而非无响应", async () => {
    mockBindMissingToken();
    authApiMock.validateToken.mockResolvedValue({ login: "small-dream" });
    authApiMock.saveToken.mockRejectedValue(new Error("本地加密写入失败"));

    renderDialog();
    await requestGithubLogin();
    await loginThrough();

    await screen.findByText("本地加密写入失败");
    expect(screen.queryByText("绑定已有仓库")).toBeNull();
  });
});

describe("AddRepoDialog 绑定仓库", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authApiMock.status.mockResolvedValue({ hasToken: true, repoPath: null, providers });
  });

  it("绑定成功后交给上层切换到新仓库", async () => {
    repoApiMock.bind.mockResolvedValue({ repoPath: "/notes/myrepo" });
    const { onAdded } = renderDialog();

    fireEvent.change(await screen.findByPlaceholderText("https://github.com/user/my-notes.git"), {
      target: { value: "https://github.com/u/r.git" },
    });
    fireEvent.click(screen.getByText("绑定"));

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith("/notes/myrepo"));
  });
});
