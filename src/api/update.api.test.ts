import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateApi } from "./update.api";

const invokeMock = vi.hoisted(() => vi.fn());
const relaunchMock = vi.hoisted(() => vi.fn());
const createdUpdates = vi.hoisted(() => [] as {
  rid: number;
  version: string;
  currentVersion: string;
  body: string | undefined;
  date: string | undefined;
  close: ReturnType<typeof vi.fn>;
  downloadAndInstall: ReturnType<typeof vi.fn>;
}[]);

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn().mockResolvedValue("0.23.1") }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: relaunchMock }));

vi.mock("@tauri-apps/plugin-updater", () => ({
  Update: class {
    rid: number;
    version: string;
    currentVersion: string;
    body: string | undefined;
    date: string | undefined;
    rawJson: Record<string, unknown> = {};
    close = vi.fn();
    downloadAndInstall = vi.fn().mockResolvedValue(undefined);

    constructor(metadata: {
      rid: number;
      version: string;
      currentVersion: string;
      body?: string;
      date?: string;
    }) {
      this.rid = metadata.rid;
      this.version = metadata.version;
      this.currentVersion = metadata.currentVersion;
      this.body = metadata.body;
      this.date = metadata.date;
      createdUpdates.push(this);
    }
  },
}));

function updateMetadata(overrides: Record<string, unknown> = {}) {
  return {
    rid: 1,
    currentVersion: "0.23.1",
    version: "0.23.2",
    date: null,
    body: "",
    rawJson: {},
    source: "github",
    ...overrides,
  };
}

function resetMocks(): void {
  invokeMock.mockReset();
  relaunchMock.mockReset();
  createdUpdates.length = 0;
}

describe("updateApi 检查更新", () => {
  beforeEach(resetMocks);
  afterEach(() => vi.unstubAllGlobals());

  it("updater 缺少发布说明时回退读取分发仓库 Release", async () => {
    invokeMock.mockResolvedValue(updateMetadata());
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      body: "## 更新内容\n\n- 修复更新进度显示",
    }), { status: 200 })));

    await expect(updateApi.checkForUpdate()).resolves.toMatchObject({
      body: "## 更新内容\n\n- 修复更新进度显示",
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/wzy-777/GitNote-Releases/releases/tags/v0.23.2",
      expect.anything(),
    );
  });

  it("GitHub 发布说明读取失败时回退 Gitee 分发仓库", async () => {
    invokeMock.mockResolvedValue(updateMetadata());
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ body: "Gitee 说明" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(updateApi.checkForUpdate()).resolves.toMatchObject({ body: "Gitee 说明" });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/releases/tags/v0.23.2",
      expect.anything(),
    );
  });

  it("清单自带更新说明时不再请求 Release API", async () => {
    invokeMock.mockResolvedValue(updateMetadata({
      version: "0.61.0",
      currentVersion: "0.60.1",
      body: "- 修复更新弹窗没有说明",
    }));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(updateApi.checkForUpdate()).resolves.toMatchObject({
      body: "- 修复更新弹窗没有说明",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("auto 检查通过自定义命令选择镜像源", async () => {
    invokeMock.mockResolvedValue(updateMetadata({ source: "gitee", body: "说明" }));
    await updateApi.checkForUpdate();
    expect(invokeMock).toHaveBeenCalledWith("check_desktop_update", { source: "auto" });
  });
});

describe("updateApi 更新源偏好", () => {
  beforeEach(resetMocks);
  afterEach(() => vi.unstubAllGlobals());

  it("显式指定的更新源透传给后端命令", async () => {
    invokeMock.mockResolvedValue(updateMetadata({ source: "gitee", body: "说明" }));
    await updateApi.checkForUpdate("gitee");
    expect(invokeMock).toHaveBeenCalledWith("check_desktop_update", { source: "gitee" });
  });

  it("命中 Gitee 镜像时优先从 Gitee 读取发布说明", async () => {
    invokeMock.mockResolvedValue(updateMetadata({ body: "", source: "gitee" }));
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ body: "Gitee 说明" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(updateApi.checkForUpdate()).resolves.toMatchObject({ body: "Gitee 说明" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/releases/tags/v0.23.2",
      expect.anything(),
    );
  });
});

describe("updateApi 发布说明兜底失败", () => {
  beforeEach(resetMocks);
  afterEach(() => vi.unstubAllGlobals());

  it("两个分发源都不可用时保留 updater 返回值", async () => {
    invokeMock.mockResolvedValue(updateMetadata());
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 404 })));

    await expect(updateApi.checkForUpdate()).resolves.toMatchObject({ body: null });
  });

  it("回退请求失败时不影响检查结果", async () => {
    invokeMock.mockResolvedValue(updateMetadata());
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(updateApi.checkForUpdate()).resolves.toMatchObject({ body: null });
  });
});

describe("updateApi 安装回退", () => {
  beforeEach(resetMocks);
  afterEach(() => vi.unstubAllGlobals());

  it("GitHub 下载失败时切到 Gitee 镜像重试同版本并重启", async () => {
    invokeMock
      .mockResolvedValueOnce(updateMetadata({ rid: 1, source: "github", body: "说明" }))
      .mockResolvedValueOnce(updateMetadata({ rid: 2, source: "gitee", body: "说明" }));
    await updateApi.checkForUpdate();
    const githubUpdate = createdUpdates.at(0);
    if (!githubUpdate) throw new Error("缺少 GitHub 更新实例");
    githubUpdate.downloadAndInstall.mockRejectedValueOnce(new Error("github asset blocked"));

    await updateApi.installUpdate();

    expect(invokeMock).toHaveBeenLastCalledWith("check_desktop_update", { source: "gitee" });
    expect(createdUpdates.at(1)?.downloadAndInstall).toHaveBeenCalled();
    expect(relaunchMock).toHaveBeenCalledOnce();
  });
});
