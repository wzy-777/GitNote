import { expect, test, type Page } from "@playwright/test";
import type { E2eState } from "../src/e2e/types";
import { calls, openWorkspace } from "./helpers";

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36";
const RELEASE_API = "https://api.github.com/**";
const GITEE_API = "https://gitee.com/**";
const RELEASE_URL = "https://github.com/wzy-777/GitNote-Releases/releases/tag/v0.25.0";
const APK_NAME = "GitNote-v0.25.0-android-arm64.apk";
const APK_URL = `https://github.com/wzy-777/GitNote-Releases/releases/download/v0.25.0/${APK_NAME}`;
const GITEE_APK_URL = `https://gitee.com/Zhiyuan_WZY/GitNote-Releases/releases/download/v0.25.0/${APK_NAME}`;
const GITEE_RELEASE_ID = 42;

/** 模拟 Gitee 发行版与附件接口（与 release.api.ts 的 Gitee 解析结构对齐）。 */
async function routeGiteeMirror(page: Page, version: string) {
  await page.route(GITEE_API, (route) => {
    const url = route.request().url();
    if (url.includes("/attach_files")) {
      const assets = [
        { id: 7, name: APK_NAME, browser_download_url: GITEE_APK_URL },
        { id: 8, name: `${APK_NAME}.sha256`, browser_download_url: `${GITEE_APK_URL}.sha256` },
      ];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(assets),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id: GITEE_RELEASE_ID, tag_name: version, body: "## 更新内容" }),
    });
  });
}

function baseState(): E2eState {
  return {
    repoPath: "/mock-repo",
    appVersion: "0.24.12",
    notes: [{ path: "daily/a.md", content: "# 笔记\n\n正文" }],
  };
}

/** 模拟 GitHub Release；withAssets=false 模拟没有 APK 资产的旧版本（降级路径）。 */
function fulfillRelease(version: string, withAssets = true) {
  const assets = withAssets
    ? [
        { name: APK_NAME, browser_download_url: APK_URL },
        { name: `${APK_NAME}.sha256`, browser_download_url: `${APK_URL}.sha256` },
      ]
    : [];
  return {
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ tag_name: version, html_url: RELEASE_URL, body: "## 更新内容", assets }),
  };
}

test.describe("Android 应用内更新弹窗（E1-T5）", () => {
  test.use({ viewport: { width: 430, height: 900 }, userAgent: ANDROID_UA });

  // 默认隔离 Gitee 请求；需要验证 Gitee 镜像的用例会在测试内覆盖为 fulfill。
  test.beforeEach(async ({ page }) => {
    await page.route(GITEE_API, (route) => route.abort());
  });

  test("发现新版本时应用内下载并调起安装器", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0")));
    await openWorkspace(page, baseState());

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "立即更新" }).click();

    await expect
      .poll(async () => (await calls(page)).filter((call) => call.cmd === "download_update").length)
      .toBe(1);
    await expect
      .poll(async () => (await calls(page)).filter((call) => call.cmd === "install_update").length)
      .toBe(1);
    await expect(dialog.getByText(/安装器已打开/)).toBeVisible();
  });

  test("Release 缺少 APK 资产时降级为跳转下载页", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0", false)));
    await openWorkspace(page, baseState());

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await dialog.getByRole("button", { name: "前往 Release 页面下载" }).click();
    await expect
      .poll(async () => (await calls(page)).filter((call) => call.cmd === "open_external")[0]?.args)
      .toEqual({ url: RELEASE_URL });
  });

  test("下载失败时提示并可重试", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0")));
    await openWorkspace(page, { ...baseState(), updateDownloadFails: true });

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await dialog.getByRole("button", { name: "立即更新" }).click();
    await expect(dialog.getByRole("alert")).toContainText("下载更新失败");
    await expect(dialog.getByText(/重试将从断点继续/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "重试" })).toBeVisible();
  });

  test("后端卡住时点「取消下载」立刻回到可操作状态，不调起安装器", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0")));
    await openWorkspace(page, { ...baseState(), updateDownloadStalls: true });

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await dialog.getByRole("button", { name: "立即更新" }).click();
    await expect(dialog.getByRole("progressbar")).toBeVisible();

    await dialog.getByRole("button", { name: "取消下载" }).click();

    await expect
      .poll(async () => (await calls(page)).filter((call) => call.cmd === "cancel_update_download").length)
      .toBe(1);
    // download_update 仍没返回：界面不等它，直接回到「立即更新」
    await expect(dialog.getByRole("button", { name: "立即更新" })).toBeVisible();
    await expect(dialog.getByRole("progressbar")).toHaveCount(0);
    expect((await calls(page)).some((call) => call.cmd === "install_update")).toBe(false);
  });

  test("忽略后不再提示该版本", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0")));
    await openWorkspace(page, baseState());

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "忽略此版本" }).click();
    await expect(dialog).toBeHidden();
  });

  test("稍后再说关闭弹窗但不忽略该版本", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0")));
    await openWorkspace(page, baseState());

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "稍后再说" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("navigation", { name: "笔记目录树" })).toBeVisible();
  });

  test("已是最新版本时只在设置页说明，不打扰使用", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.24.12")));
    await openWorkspace(page, baseState());

    await page.getByRole("button", { name: "设置" }).click();
    await page.getByRole("button", { name: "软件更新" }).click();
    await expect(page.getByText("当前已是最新版本。")).toBeVisible();
    await expect(page.getByText("v0.24.12")).toBeVisible();
    await expect(page.getByRole("dialog").filter({ hasText: "发现新版本" })).toHaveCount(0);
  });

  test("接口不可用时静默降级，不打断使用", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.abort());
    await openWorkspace(page, baseState());

    await expect(page.getByRole("navigation", { name: "笔记目录树" })).toBeVisible();
    await expect(page.getByRole("dialog").filter({ hasText: "发现新版本" })).toHaveCount(0);

    await page.getByRole("button", { name: "设置" }).click();
    await page.getByRole("button", { name: "软件更新" }).click();
    await expect(page.getByText("无法检查更新，请检查网络后重试")).toBeVisible();
  });

  test("GitHub 不可达时自动使用 Gitee 镜像检查并下载", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.abort());
    await routeGiteeMirror(page, "v0.25.0");
    await openWorkspace(page, baseState());

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "立即更新" }).click();

    await expect
      .poll(async () => (await calls(page)).filter((call) => call.cmd === "install_update").length)
      .toBe(1);
    const downloads = (await calls(page)).filter((call) => call.cmd === "download_update");
    expect(downloads[0]?.args.url).toBe(GITEE_APK_URL);
  });

  test("主镜像下载失败时自动换另一镜像重试同版本", async ({ page }) => {
    await routeGiteeMirror(page, "v0.25.0");
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0")));
    await openWorkspace(page, { ...baseState(), updateDownloadFailures: 1 });

    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "立即更新" }).click();

    await expect
      .poll(async () => (await calls(page)).filter((call) => call.cmd === "download_update").length)
      .toBe(2);
    await expect(dialog.getByText(/安装器已打开/)).toBeVisible();
    const downloads = (await calls(page)).filter((call) => call.cmd === "download_update");
    expect(new Set(downloads.map((call) => call.args.url))).toEqual(new Set([APK_URL, GITEE_APK_URL]));
  });
});

test.describe("桌面端不受影响（E1-T5）", () => {
  test("桌面壳不显示移动更新弹窗", async ({ page }) => {
    await page.route(RELEASE_API, (route) => route.fulfill(fulfillRelease("v0.25.0")));
    await openWorkspace(page, baseState());

    await expect(page.getByRole("navigation", { name: "笔记目录树" })).toBeVisible();
    await expect(page.getByRole("dialog").filter({ hasText: "发现新版本" })).toHaveCount(0);
  });
});
