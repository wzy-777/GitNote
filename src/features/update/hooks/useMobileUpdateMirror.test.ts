import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  downloadUpdate: vi.fn(),
  cancelUpdateDownload: vi.fn(),
  installApk: vi.fn(),
  fetchLatestRelease: vi.fn(),
}));

vi.mock("@/platform/runtime", () => ({ isAndroidApp: () => true }));
vi.mock("@/api", () => ({
  mobileUpdateApi: {
    downloadUpdate: api.downloadUpdate,
    cancelUpdateDownload: api.cancelUpdateDownload,
    installApk: api.installApk,
  },
  releaseApi: { fetchLatestRelease: api.fetchLatestRelease },
}));

import { useMobileUpdate } from "./useMobileUpdate";
import { useMobileUpdateStore } from "../stores/mobile-update.store";

const GITHUB_APK_URL = "https://github.com/wzy-777/GitNote-Releases/releases/download/v0.25.0/GitNote-v0.25.0-android-arm64.apk";
const GITEE_APK_URL = "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/v0.25.0/GitNote-v0.25.0-android-arm64.apk";

function releaseInfo(
  source: "github" | "gitee",
  overrides: Partial<{ version: string; apkUrl: string | null; apkSha256Url: string | null }> = {},
) {
  const apkUrl = source === "github" ? GITHUB_APK_URL : GITEE_APK_URL;
  return {
    version: "0.25.0",
    htmlUrl: `https://github.com/wzy-777/GitNote-Releases/releases/tag/v0.25.0`,
    body: null,
    currentVersion: "0.24.12",
    source,
    apkUrl,
    apkSha256Url: `${apkUrl}.sha256`,
    ...overrides,
  };
}

function mockReleaseSource() {
  api.fetchLatestRelease.mockImplementation((source?: string) =>
    Promise.resolve(
      source === "gitee"
        ? releaseInfo("gitee", { version: "0.26.0" })
        : releaseInfo("github"),
    ),
  );
}

async function renderAvailable() {
  const rendered = renderHook(() => useMobileUpdate());
  await waitFor(() => expect(rendered.result.current.phase).toBe("available"));
  return rendered;
}

beforeEach(() => {
  api.downloadUpdate.mockReset().mockImplementation(async (_args, onProgress) => {
    onProgress?.({ receivedBytes: 50, totalBytes: 100, percent: 50 });
    return { path: "/cache/updates/gitnote-0.25.0.apk" };
  });
  api.cancelUpdateDownload.mockReset().mockResolvedValue(undefined);
  api.installApk.mockReset().mockResolvedValue({ needsPermission: false });
  api.fetchLatestRelease.mockReset();
  useMobileUpdateStore.setState({
    phase: "idle",
    currentVersion: null,
    release: null,
    dismissedVersion: null,
    progress: null,
    apkPath: null,
    installNeedsPermission: false,
  });
});

describe("useMobileUpdate 镜像下载回退", () => {
  it("主镜像下载失败时自动切换到另一镜像重试同版本", async () => {
    api.fetchLatestRelease.mockImplementation((source?: string) =>
      Promise.resolve(source === "gitee" ? releaseInfo("gitee") : releaseInfo("github")),
    );
    api.downloadUpdate.mockRejectedValueOnce(new Error("github asset blocked"));
    const { result } = await renderAvailable();

    await result.current.download();

    await waitFor(() => expect(result.current.phase).toBe("installing"));
    expect(api.fetchLatestRelease).toHaveBeenCalledWith("gitee");
    expect(api.downloadUpdate).toHaveBeenCalledTimes(2);
    expect(api.downloadUpdate).toHaveBeenLastCalledWith(
      {
        url: GITEE_APK_URL,
        sha256Url: `${GITEE_APK_URL}.sha256`,
        version: "0.25.0",
        requestId: expect.any(String),
      },
      expect.any(Function),
    );
    expect(api.installApk).toHaveBeenCalledWith("/cache/updates/gitnote-0.25.0.apk");
  });

  it("备用镜像版本不一致时不自动重试并进入 downloadFailed", async () => {
    mockReleaseSource();
    api.downloadUpdate.mockRejectedValueOnce(new Error("network"));
    const { result } = await renderAvailable();

    await result.current.download();
    await waitFor(() => expect(result.current.phase).toBe("downloadFailed"));
    expect(api.downloadUpdate).toHaveBeenCalledTimes(1);
  });

  it("备用镜像缺少校验文件时不自动重试并进入 downloadFailed", async () => {
    api.fetchLatestRelease.mockImplementation((source?: string) =>
      Promise.resolve(
        source === "gitee"
          ? releaseInfo("gitee", { apkSha256Url: null })
          : releaseInfo("github"),
      ),
    );
    api.downloadUpdate.mockRejectedValueOnce(new Error("network"));
    const { result } = await renderAvailable();

    await result.current.download();
    await waitFor(() => expect(result.current.phase).toBe("downloadFailed"));
    expect(api.downloadUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("useMobileUpdate 备用镜像重试", () => {
  it("备用镜像也失败后重试优先使用该镜像", async () => {
    api.fetchLatestRelease.mockImplementation((source?: string) =>
      Promise.resolve(source === "gitee" ? releaseInfo("gitee") : releaseInfo("github")),
    );
    api.downloadUpdate
      .mockRejectedValueOnce(new Error("github blocked"))
      .mockRejectedValueOnce(new Error("gitee network"));
    const { result } = await renderAvailable();

    await result.current.download();
    await waitFor(() => expect(result.current.phase).toBe("downloadFailed"));
    expect(useMobileUpdateStore.getState().release?.source).toBe("gitee");

    api.downloadUpdate.mockReset().mockImplementation(async (_args, onProgress) => {
      onProgress?.({ receivedBytes: 100, totalBytes: 100, percent: 100 });
      return { path: "/cache/updates/gitnote-0.25.0.apk" };
    });
    await result.current.download();
    await waitFor(() => expect(result.current.phase).toBe("installing"));
    expect(api.downloadUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ url: GITEE_APK_URL }),
      expect.any(Function),
    );
  });
});

describe("useMobileUpdate 镜像回退取消", () => {
  it("查询备用镜像期间点取消，不再发起备用下载", async () => {
    let resolveAlternate: (value: ReturnType<typeof releaseInfo>) => void = () => undefined;
    api.fetchLatestRelease.mockImplementation((source?: string) => {
      if (source !== "gitee") return Promise.resolve(releaseInfo("github"));
      return new Promise<ReturnType<typeof releaseInfo>>((resolve) => {
        resolveAlternate = resolve;
      });
    });
    api.downloadUpdate.mockRejectedValueOnce(new Error("network"));
    const { result } = await renderAvailable();

    const downloadPromise = result.current.download();
    await waitFor(() => expect(api.fetchLatestRelease).toHaveBeenCalledWith("gitee"));
    result.current.cancelDownload();
    resolveAlternate(releaseInfo("gitee"));
    await downloadPromise;

    expect(api.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(api.installApk).not.toHaveBeenCalled();
    expect(result.current.phase).toBe("available");
  });
});
