import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("0.24.12") }));

import { releaseApi } from "./release.api";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const APK_NAME = "GitNote-v0.25.0-android-arm64.apk";
const APK_URL = `https://github.com/wzy-777/GitNote-Releases/releases/download/v0.25.0/${APK_NAME}`;
const GITEE_APK_URL = `https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/v0.25.0/${APK_NAME}`;
const GITHUB_LATEST = "https://api.github.com/repos/wzy-777/GitNote-Releases/releases/latest";
const GITEE_LATEST = "https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/releases/latest";
const GITEE_ATTACHMENTS = "https://gitee.com/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/releases/42/attach_files?per_page=100";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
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

function giteeAttachments() {
  return [
    { id: 7, name: APK_NAME, browser_download_url: null },
    { id: 8, name: `${APK_NAME}.sha256`, browser_download_url: null },
  ];
}

type MockHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function mockFetch(handler: MockHandler): void {
  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve().then(() => handler(String(input), init)),
  );
}

/** 模拟迟迟不响应的镜像，并在请求被中止时拒绝，便于断言失败方已被取消。 */
function pendingUntilAborted(init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });
}

/** 默认场景：GitHub 正常返回，Gitee 请求被忽略（可传自定义处理器）。 */
function mockGithubOnly(handler: MockHandler = () => jsonResponse(releasePayload([
  { name: APK_NAME, browser_download_url: APK_URL },
  { name: `${APK_NAME}.sha256`, browser_download_url: `${APK_URL}.sha256` },
]))) {
  mockFetch((url, init) => (url === GITHUB_LATEST ? handler(url, init) : pendingUntilAborted(init)));
}

beforeEach(() => {
  fetchMock.mockReset();
});

describe("releaseApi GitHub 分发解析", () => {
  it("解析 APK 资产与其 sha256 校验和地址", async () => {
    mockGithubOnly();
    const release = await releaseApi.fetchLatestRelease();
    expect(release.version).toBe("0.25.0");
    expect(release.currentVersion).toBe("0.24.12");
    expect(release.source).toBe("github");
    expect(release.apkUrl).toBe(APK_URL);
    expect(release.apkSha256Url).toBe(`${APK_URL}.sha256`);
    expect(fetch).toHaveBeenCalledWith(GITHUB_LATEST, expect.anything());
  });

  it("只有 APK 没有 sha256 时 apkSha256Url 为 null", async () => {
    mockGithubOnly(() => jsonResponse(releasePayload([{ name: APK_NAME, browser_download_url: APK_URL }])));
    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBe(APK_URL);
    expect(release.apkSha256Url).toBeNull();
  });

  it("旧版本 Release 没有 APK 资产时两者均为 null", async () => {
    mockGithubOnly(() => jsonResponse(releasePayload([
      { name: "GitNote-v0.25.0.aab", browser_download_url: "https://example.com/aab" },
    ])));
    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBeNull();
    expect(release.apkSha256Url).toBeNull();
  });

  it("assets 结构异常时不抛错，按无资产处理", async () => {
    mockGithubOnly(() => jsonResponse(releasePayload("not-an-array")));
    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBeNull();

    mockGithubOnly(() => jsonResponse(releasePayload([{ name: APK_NAME }, { browser_download_url: APK_URL }, null])));
    const malformed = await releaseApi.fetchLatestRelease();
    expect(malformed.apkUrl).toBeNull();
  });

  it("tag 归一化去掉 v 前缀，html_url 缺失时兜底拼接", async () => {
    mockGithubOnly(() => jsonResponse({ tag_name: "v0.25.0", assets: [] }));
    const release = await releaseApi.fetchLatestRelease();
    expect(release.version).toBe("0.25.0");
    expect(release.htmlUrl).toBe("https://github.com/wzy-777/GitNote-Releases/releases/tag/v0.25.0");
  });
});

describe("releaseApi 自动镜像选择", () => {
  it("GitHub 先响应时采用 GitHub，并中止较慢的 Gitee 请求", async () => {
    let giteeSignal: AbortSignal | undefined;
    mockFetch((url, init) => {
      if (url === GITHUB_LATEST) {
        return jsonResponse(releasePayload([
          { name: APK_NAME, browser_download_url: APK_URL },
          { name: `${APK_NAME}.sha256`, browser_download_url: `${APK_URL}.sha256` },
        ]));
      }
      giteeSignal = init?.signal ?? undefined;
      return pendingUntilAborted(init);
    });

    const release = await releaseApi.fetchLatestRelease();
    expect(release.source).toBe("github");
    expect(release.apkUrl).toBe(APK_URL);
    expect(giteeSignal?.aborted).toBe(true);
  });

  it("GitHub 较慢时采用 Gitee，并中止 GitHub 请求", async () => {
    let githubSignal: AbortSignal | undefined;
    mockFetch((url, init) => {
      if (url === GITHUB_LATEST) {
        githubSignal = init?.signal ?? undefined;
        return pendingUntilAborted(init);
      }
      if (url === GITEE_LATEST) return jsonResponse(giteeReleasePayload(42));
      if (url === GITEE_ATTACHMENTS) return jsonResponse(giteeAttachments());
      return jsonResponse({}, 404);
    });

    const release = await releaseApi.fetchLatestRelease();
    expect(release.version).toBe("0.25.0");
    expect(release.source).toBe("gitee");
    expect(release.apkUrl).toBe(
      "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/attach_files/7/download",
    );
    expect(githubSignal?.aborted).toBe(true);
  });

  it("显式指定单镜像时只请求该镜像", async () => {
    mockFetch((url) => {
      if (url === GITEE_LATEST) return jsonResponse(giteeReleasePayload(42));
      if (url === GITEE_ATTACHMENTS) return jsonResponse(giteeAttachments());
      if (url === GITHUB_LATEST) return jsonResponse(releasePayload([]));
      return jsonResponse({}, 404);
    });

    const gitee = await releaseApi.fetchLatestRelease("gitee");
    expect(gitee.source).toBe("gitee");
    const requestedUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(requestedUrls).toEqual([GITEE_LATEST, GITEE_ATTACHMENTS]);

    fetchMock.mockClear();
    const github = await releaseApi.fetchLatestRelease("github");
    expect(github.source).toBe("github");
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([GITHUB_LATEST]);
  });
});

describe("releaseApi Gitee 回退", () => {
  it("GitHub 不可用时采用 Gitee 发行版与附件接口", async () => {
    mockFetch((url) => {
      if (url === GITHUB_LATEST) return jsonResponse({ message: "blocked" }, 503);
      if (url === GITEE_LATEST) return jsonResponse(giteeReleasePayload(42));
      if (url === GITEE_ATTACHMENTS) return jsonResponse(giteeAttachments());
      return jsonResponse({}, 404);
    });

    const release = await releaseApi.fetchLatestRelease();
    expect(release.version).toBe("0.25.0");
    expect(release.body).toBe("gitee notes");
    expect(release.source).toBe("gitee");
    expect(release.htmlUrl).toBe("https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/tag/v0.25.0");
    expect(release.apkUrl).toBe(
      "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/attach_files/7/download",
    );
    expect(release.apkSha256Url).toBe(
      "https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/attach_files/8/download",
    );
    expect(fetch).toHaveBeenCalledWith(GITEE_ATTACHMENTS, expect.anything());
  });

  it("Gitee 附件自带 browser_download_url 时优先使用", async () => {
    mockFetch((url) => {
      if (url === GITHUB_LATEST) return jsonResponse({ message: "blocked" }, 503);
      if (url === GITEE_LATEST) return jsonResponse(giteeReleasePayload(42));
      if (url === GITEE_ATTACHMENTS) {
        return jsonResponse([{ id: 7, name: APK_NAME, browser_download_url: GITEE_APK_URL }]);
      }
      return jsonResponse({}, 404);
    });

    const release = await releaseApi.fetchLatestRelease();
    expect(release.apkUrl).toBe(GITEE_APK_URL);
    expect(release.apkSha256Url).toBeNull();
  });

  it("两个分发源都失败时抛错，由调用方静默降级", async () => {
    mockFetch(() => jsonResponse({ message: "rate limited" }, 403));
    await expect(releaseApi.fetchLatestRelease()).rejects.toThrow("RELEASE_FETCH_FAILED");
  });
});
