import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("0.24.12") }));

import { releaseApi } from "./release.api";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const APK_NAME = "GitNote-v0.25.0-android-arm64.apk";
const APK_URL = `https://github.com/wzy-777/GitNote-Releases/releases/download/v0.25.0/${APK_NAME}`;

function fulfill(payload: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

function releasePayload(assets: unknown) {
  return {
    tag_name: "v0.25.0",
    html_url: "https://github.com/wzy-777/GitNote-Releases/releases/tag/v0.25.0",
    body: "notes",
    assets,
  };
}

function giteeReleasePayload(id: number) {
  return { id, tag_name: "v0.25.0", body: "gitee notes" };
}

beforeEach(() => fetchMock.mockReset());

describe("releaseApi GitHub 分发解析", () => {
  it("解析 APK 资产与其 sha256 校验和地址", async () => {
    fulfill(
      releasePayload([
        { name: APK_NAME, browser_download_url: APK_URL },
        { name: `${APK_NAME}.sha256`, browser_download_url: `${APK_URL}.sha256` },
        { name: "GitNote-v0.25.0.aab", browser_download_url: "https://example.com/aab" },
      ]),
    );

    const release = await releaseApi.fetchLatestRelease();
    expect(release.version).toBe("0.25.0");
    expect(release.currentVersion).toBe("0.24.12");
    expect(release.apkUrl).toBe(APK_URL);
    expect(release.apkSha256Url).toBe(`${APK_URL}.sha256`);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.github.com/repos/wzy-777/GitNote-Releases/releases/latest",
      expect.anything(),
    );
  });

  it("只有 APK 没有 sha256 时 apkSha256Url 为 null", async () => {
    fulfill(releasePayload([{ name: APK_NAME, browser_download_url: APK_URL }]));
    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBe(APK_URL);
    expect(release.apkSha256Url).toBeNull();
  });

  it("旧版本 Release 没有 APK 资产时两者均为 null", async () => {
    fulfill(releasePayload([{ name: "GitNote-v0.25.0.aab", browser_download_url: "https://example.com/aab" }]));
    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBeNull();
    expect(release.apkSha256Url).toBeNull();
  });

  it("assets 结构异常时不抛错，按无资产处理", async () => {
    fulfill(releasePayload("not-an-array"));
    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBeNull();

    fulfill(releasePayload([{ name: APK_NAME }, { browser_download_url: APK_URL }, null]));
    const malformed = await releaseApi.fetchLatestRelease();
    expect(malformed.apkUrl).toBeNull();
  });

  it("tag 归一化去掉 v 前缀，html_url 缺失时兜底拼接", async () => {
    fulfill({ tag_name: "v0.25.0", assets: [] });
    const release = await releaseApi.fetchLatestRelease();
    expect(release.version).toBe("0.25.0");
    expect(release.htmlUrl).toBe("https://github.com/wzy-777/GitNote-Releases/releases/tag/v0.25.0");
  });
});

describe("releaseApi Gitee 回退", () => {
  it("GitHub 不可用时回退 Gitee 发行版与附件接口", async () => {
    fetchMock.mockResolvedValueOnce(new Response("blocked", { status: 503 }));
    fulfill(giteeReleasePayload(42));
    fulfill([
      { id: 7, name: APK_NAME, browser_download_url: null },
      { id: 8, name: `${APK_NAME}.sha256`, browser_download_url: null },
    ]);

    const release = await releaseApi.fetchLatestRelease();
    expect(release.version).toBe("0.25.0");
    expect(release.body).toBe("gitee notes");
    expect(release.htmlUrl).toBe("https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/tag/v0.25.0");
    expect(release.apkUrl).toBe(
      "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/attach_files/7/download",
    );
    expect(release.apkSha256Url).toBe(
      "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/attach_files/8/download",
    );
    expect(fetch).toHaveBeenLastCalledWith(
      "https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/releases/42/attach_files?per_page=100",
      expect.anything(),
    );
  });

  it("Gitee 附件自带 browser_download_url 时优先使用", async () => {
    fetchMock.mockResolvedValueOnce(new Response("blocked", { status: 503 }));
    fulfill(giteeReleasePayload(42));
    const giteeApkUrl = `https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/v0.25.0/${APK_NAME}`;
    fulfill([{ id: 7, name: APK_NAME, browser_download_url: giteeApkUrl }]);

    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBe(giteeApkUrl);
    expect(release.apkSha256Url).toBeNull();
  });

  it("两个分发源都失败时抛错，由调用方静默降级", async () => {
    fetchMock.mockResolvedValue(new Response("rate limited", { status: 403 }));
    await expect(releaseApi.fetchLatestRelease()).rejects.toThrow("RELEASE_FETCH_FAILED");
  });
});
