import { expect, test } from "@playwright/test";
import type { E2eState } from "../src/e2e/types";
import { openWorkspace } from "./helpers";

const SYNC_STATE: E2eState = {
  repoPath: "/mock-repo",
  notes: [{ path: "first.md", content: "# 第一篇" }],
  syncFolders: [
    {
      spaceId: "01J00000000000000000000001",
      name: "SyncDocs",
      entries: {
        "": [
          { path: "src", kind: "dir" },
          { path: "README.md", kind: "file" },
          { path: "assets", kind: "dir" },
        ],
        src: [{ path: "src/app.tsx", kind: "file" }],
        assets: [{ path: "assets/logo.png", kind: "file", isText: false }],
      },
      files: {
        "README.md": "# Sync Docs\n\n- item one\n",
        "src/app.tsx": "const answer = 42;\nconsole.log(answer);\n",
        "assets/logo.png": {
          error: { code: "SPACE_9003", kind: "unknown", message: "文件不是文本，无法预览", retriable: false },
        },
      },
    },
  ],
};

test.describe("同步文件夹：VS Code 风格左树右内容", () => {
  test("点击同步文件夹 → 左侧文件树、右侧代码 / 文本 / 图标兜底与退出", async ({ page }) => {
    await openWorkspace(page, SYNC_STATE);

    await page.locator(".workspace-sidebar").getByRole("button", { name: "SyncDocs", exact: true }).click();
    await expect(page.locator(".space-explorer")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "笔记目录树" })).toHaveCount(0);
    await expect(page.locator(".space-file-viewer")).toContainText("从左侧资源管理器选择文件查看内容");

    await page.locator(".space-explorer").getByRole("button", { name: "src", exact: true }).click();
    await page.locator(".space-explorer").getByRole("button", { name: "app.tsx", exact: true }).click();
    const viewer = page.locator(".space-file-viewer");
    await expect(viewer.getByRole("tab")).toContainText("app.tsx");
    await expect(viewer.locator(".space-breadcrumbs")).toContainText("SyncDocs");
    await expect(viewer.locator(".space-breadcrumbs")).toContainText("src");
    await expect(viewer.locator(".space-code-view")).toContainText("console.log(answer);");
    await expect(viewer.locator(".space-code-gutter").nth(1)).toHaveText("2");
    await expect(viewer.locator(".space-code-view .hljs-keyword").first()).toBeVisible();
    await expect(viewer.getByText("只读")).toBeVisible();

    await page.locator(".space-explorer").getByRole("button", { name: "README.md", exact: true }).click();
    await expect(viewer.getByRole("tab")).toContainText("README.md");
    await expect(viewer.locator(".space-code-view")).toContainText("Sync Docs");

    await page.locator(".space-explorer").getByRole("button", { name: "assets", exact: true }).click();
    await page.locator(".space-explorer").getByRole("button", { name: "logo.png", exact: true }).click();
    await expect(viewer.getByRole("tab")).toContainText("logo.png");
    await expect(viewer.locator(".space-code-view")).toHaveCount(0);
    await expect(viewer.locator(".h-20.w-20 svg")).toBeVisible();
    await expect(viewer.getByText("该文件是二进制或非 UTF-8 文本，无法在应用内显示")).toBeVisible();

    await viewer.getByRole("button", { name: "关闭文件" }).click();
    await expect(viewer).toContainText("从左侧资源管理器选择文件查看内容");

    await page.getByRole("button", { name: "退出同步文件夹" }).click();
    await expect(page.locator(".space-file-viewer")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "笔记目录树" })).toBeVisible();
  });
});

test.describe("移动端同步文件夹浏览", () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test("列表页文件树 → 打开文件详情 → 返回回到文件树 → 退出", async ({ page }) => {
    await openWorkspace(page, SYNC_STATE);

    await page.locator(".workspace-sidebar").getByRole("button", { name: "SyncDocs", exact: true }).click();
    await expect(page.locator(".space-explorer")).toBeVisible();
    await expect(page.locator(".space-file-viewer")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "SyncDocs" })).toBeVisible();

    await page.locator(".space-explorer").getByRole("button", { name: "src", exact: true }).click();
    await page.locator(".space-explorer").getByRole("button", { name: "app.tsx", exact: true }).click();
    await expect(page.locator(".space-file-viewer")).toBeVisible();
    await expect(page.locator(".space-code-view")).toContainText("console.log(answer);");
    await expect(page.getByRole("heading", { name: "SyncDocs" })).toBeVisible();

    await page.getByRole("button", { name: "返回列表" }).click();
    await expect(page.locator(".space-explorer")).toBeVisible();
    await expect(page.locator(".space-file-viewer")).toHaveCount(0);
    // 返回后多级目录仍保持展开，滚动位置不丢
    await expect(page.locator(".space-explorer").getByRole("button", { name: "app.tsx", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "退出同步文件夹" }).click();
    await expect(page.locator(".space-explorer")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "笔记目录树" })).toBeVisible();
  });
});
