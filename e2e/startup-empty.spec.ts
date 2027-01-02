import { expect, test, type Page } from "@playwright/test";
import type { E2eState } from "../src/e2e/types";

function emptyState(): E2eState {
  return { repoPath: null, repos: [], notes: [] };
}

async function openApp(page: Page, state: E2eState) {
  await page.addInitScript((seed) => {
    (globalThis as unknown as { __E2E_STATE__?: unknown }).__E2E_STATE__ = seed;
    (globalThis as unknown as { __E2E_RECORD__?: unknown[] }).__E2E_RECORD__ = [];
  }, state);
  await page.goto("/?e2e");
}

test.describe("启动不检查仓库绑定", () => {
  test("桌面端：未绑定仓库直接进入工作区空态并可打开添加弹窗", async ({ page }) => {
    await openApp(page, emptyState());
    await expect(page.getByText("还没有笔记仓库")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "尚未绑定知识库" })).toBeVisible();

    await page.getByRole("button", { name: "添加笔记空间" }).first().click();
    const dialog = page.getByRole("dialog", { name: "从账号添加仓库" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("alice/daily")).toBeVisible();
    await expect(dialog.getByRole("tab", { name: "新建仓库" })).toBeVisible();
  });

  test.describe("移动端窄屏", () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test("直接进入空态并显示未绑定同步状态", async ({ page }) => {
      await openApp(page, emptyState());
      await expect(page.getByText("还没有笔记仓库")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("尚未绑定知识库")).toBeVisible();
      await expect(page.getByRole("button", { name: "立即同步" })).toBeDisabled();

      await page.getByRole("button", { name: "添加笔记空间" }).first().click();
      await expect(page.getByRole("dialog", { name: "从账号添加仓库" })).toBeVisible();
    });
  });
});
