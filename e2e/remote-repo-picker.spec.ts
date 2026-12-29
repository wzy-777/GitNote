import { expect, test, type Page } from "@playwright/test";
import type { E2eState } from "../src/e2e/types";
import { calls, openWorkspace } from "./helpers";

function baseState(): E2eState {
  return { repoPath: "/mock-repo", notes: [{ path: "first.md", content: "# 第一篇" }] };
}

/** 打开设置 → 账户与仓库 → 点「仓库」旁的「+」。桌面走导航轨，移动端走底部导航。 */
async function openRemotePicker(page: Page) {
  const mobileNav = page.locator(".mobile-bottom-nav");
  if ((await mobileNav.count()) > 0) {
    await mobileNav.getByRole("button", { name: "设置" }).click();
  } else {
    await page.locator(".workspace-nav-rail").getByRole("button", { name: "设置" }).click();
  }
  await expect(page.getByRole("button", { name: "退出登录" })).toHaveCount(0);
  await page.getByRole("button", { name: "添加仓库" }).click();
  const dialog = page.getByRole("dialog", { name: "从账号添加仓库" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("账户与仓库：从账号读取并多选添加", () => {
  test("桌面端：已绑定仓库置灰，多选后批量绑定且不抢占当前仓库", async ({ page }) => {
    await openWorkspace(page, baseState());
    const dialog = await openRemotePicker(page);

    await expect(dialog.getByText("alice/daily")).toBeVisible();
    await expect(dialog.getByRole("checkbox", { name: "选择 u/mock" })).toBeDisabled();
    await expect(dialog.getByText("已添加")).toBeVisible();

    await dialog.getByRole("checkbox", { name: "选择 alice/daily" }).check();
    await dialog.getByRole("checkbox", { name: "选择 alice/work" }).check();
    await expect(dialog.getByText("已选 2 个")).toBeVisible();
    await dialog.getByRole("button", { name: "添加" }).click();

    await expect(dialog).toHaveCount(0);
    const binds = (await calls(page)).filter((call) => call.cmd === "bind_repo");
    expect(binds).toHaveLength(2);
    expect(binds[0]?.args).toMatchObject({ repoUrl: "https://github.com/alice/daily.git", activate: false });
    expect(binds[1]?.args).toMatchObject({ repoUrl: "https://github.com/alice/work.git", activate: false });

    const table = page.getByRole("table");
    await expect(table.getByText("daily", { exact: true })).toBeVisible();
    await expect(table.getByText("work", { exact: true })).toBeVisible();
    // 当前活动仓库仍是 Mock Repo，不会因为批量添加被切换
    await expect(table.locator("tr").filter({ hasText: "Mock Repo" }).getByText("当前")).toBeVisible();
  });

  test.describe("移动端窄屏", () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test("弹窗完整落在视口内并可多选添加", async ({ page }) => {
      await openWorkspace(page, baseState());
      const dialog = await openRemotePicker(page);

      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.y ?? -1)).toBeGreaterThanOrEqual(0);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(667);

      await expect(dialog.getByText("alice/daily")).toBeVisible();
      await dialog.getByRole("checkbox", { name: "选择 alice/daily" }).check();
      await dialog.getByRole("button", { name: "添加" }).click();
      await expect(dialog).toHaveCount(0);
      const binds = (await calls(page)).filter((call) => call.cmd === "bind_repo");
      expect(binds).toHaveLength(1);
      expect(binds[0]?.args).toMatchObject({ repoUrl: "https://github.com/alice/daily.git", activate: false });
    });
  });
});
