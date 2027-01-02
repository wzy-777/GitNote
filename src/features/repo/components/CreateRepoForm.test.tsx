import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateRepoForm } from "./CreateRepoForm";

const repoApiMock = vi.hoisted(() => ({ create: vi.fn() }));
const flushDrafts = vi.hoisted(() => vi.fn());
const authState = vi.hoisted(() => ({
  providers: [] as Array<{
    id: string;
    displayName: string;
    hasToken: boolean;
    login: string | null;
    tokenPage: string;
    supportsCreate: boolean;
  }>,
}));

vi.mock("@/api", () => ({
  repoApi: repoApiMock,
  messageOf: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock("@/features/note/utils/draftRegistry", () => ({ flushPendingDrafts: flushDrafts }));
vi.mock("@/queries/auth.queries", () => ({
  useAuthStatusQuery: () => ({ data: { hasToken: true, repoPath: null, providers: authState.providers } }),
}));

const GITHUB = {
  id: "github",
  displayName: "GitHub",
  hasToken: true,
  login: "alice",
  tokenPage: "",
  supportsCreate: true,
};
const GITEE = {
  id: "gitee",
  displayName: "Gitee",
  hasToken: true,
  login: "alice",
  tokenPage: "",
  supportsCreate: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  authState.providers = [GITHUB, GITEE];
  flushDrafts.mockResolvedValue(undefined);
});

describe("CreateRepoForm 选择托管平台", () => {
  it("选择 Gitee 后按 gitee 平台创建仓库并绑定", async () => {
    repoApiMock.create.mockResolvedValue({ repoPath: "/notes/gitee-notes" });
    const onBound = vi.fn();
    render(<CreateRepoForm onBound={onBound} />);

    fireEvent.click(screen.getByRole("tab", { name: "Gitee" }));
    fireEvent.change(screen.getByPlaceholderText("仓库名（如 my-notes）"), {
      target: { value: "gitee-notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建并绑定" }));

    await waitFor(() =>
      expect(repoApiMock.create).toHaveBeenCalledWith("gitee", "gitee-notes", true),
    );
    expect(flushDrafts).toHaveBeenCalledTimes(1);
    expect(onBound).toHaveBeenCalledWith("/notes/gitee-notes");
  });

  it("只展示支持建仓的平台", () => {
    authState.providers = [GITHUB, { ...GITEE, supportsCreate: false }];
    render(<CreateRepoForm onBound={vi.fn()} />);

    expect(screen.queryByRole("tab", { name: "Gitee" })).toBeNull();
  });

  it("未登录当前平台时给出对应平台的登录入口，切换平台后提示随之变化", () => {
    authState.providers = [{ ...GITHUB, hasToken: false, login: null }, GITEE];
    const onNeedLogin = vi.fn();
    render(<CreateRepoForm onBound={vi.fn()} onNeedLogin={onNeedLogin} />);

    expect(screen.getByText("需要先登录 GitHub 账号才能新建仓库。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "登录 GitHub 后继续" }));
    expect(onNeedLogin).toHaveBeenCalledWith({ providerId: "github" });

    fireEvent.click(screen.getByRole("tab", { name: "Gitee" }));
    expect(screen.queryByText("需要先登录 GitHub 账号才能新建仓库。")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("仓库名（如 my-notes）"), {
      target: { value: "gitee-notes" },
    });
    expect((screen.getByRole("button", { name: "创建并绑定" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("未提供就地登录入口时提示先到设置页登录", () => {
    authState.providers = [{ ...GITHUB, hasToken: false, login: null }, GITEE];
    render(<CreateRepoForm onBound={vi.fn()} />);

    expect(screen.getByText("需要先登录 GitHub 账号才能新建仓库。")).toBeTruthy();
    expect(screen.getByText("请先到「设置 → 账户与仓库」登录 GitHub 账号。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "登录 GitHub 后继续" })).toBeNull();
  });

  it("创建失败时展示错误信息", async () => {
    repoApiMock.create.mockRejectedValue(new Error("权限不足"));
    render(<CreateRepoForm onBound={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText("仓库名（如 my-notes）"), {
      target: { value: "notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建并绑定" }));

    expect(await screen.findByText("权限不足")).toBeTruthy();
  });
});
