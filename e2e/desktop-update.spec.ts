import { expect, test, type Page } from "@playwright/test";
import type { E2eState } from "../src/e2e/types";
import { calls, openWorkspace } from "./helpers";

function baseState(overrides: Partial<E2eState> = {}): E2eState {
  return {
    repoPath: "/mock-repo",
    appVersion: "0.24.12",
    notes: [{ path: "daily/a.md", content: "# 笔记\n\n正文" }],
    ...overrides,
  };
}

function callsOf(page: Page, cmd: string) {
  return calls(page).then((list) => list.filter((call) => call.cmd === cmd));
}

test.describe("桌面端应用内更新（断点续传与重试）", () => {
  test("发现新版本后走自定义续传命令安装并触发重启", async ({ page }) => {
    await openWorkspace(page, baseState({ desktopUpdate: { version: "0.25.0" } }));
    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await expect(dialog).toBeVisible({ timeout: 8_000 });

    await dialog.getByRole("button", { name: "更新到 0.25.0" }).click();

    await expect.poll(async () => (await callsOf(page, "install_desktop_update")).length).toBe(1);
    await expect.poll(async () => (await callsOf(page, "plugin:process|restart")).length).toBe(1);
    const installs = await callsOf(page, "install_desktop_update");
    expect(installs[0]?.args.rid).toBe(901);
  });

  test("下载失败后重试复用备用镜像的资源，不重新检查更新", async ({ page }) => {
    await openWorkspace(page, baseState({
      desktopUpdate: { version: "0.25.0", installFailures: 2 },
    }));
    const dialog = page.getByRole("dialog", { name: "发现新版本 0.25.0" });
    await expect(dialog).toBeVisible({ timeout: 8_000 });

    await dialog.getByRole("button", { name: "更新到 0.25.0" }).click();
    await expect(dialog.getByText("安装更新失败")).toBeVisible();
    await expect(dialog.getByText(/重试将从断点继续/)).toBeVisible();

    // 首次安装：主镜像 901 失败 → 自动切换 Gitee 902 也失败；两次检查、两次安装
    expect((await callsOf(page, "check_desktop_update")).length).toBe(2);
    expect((await callsOf(page, "install_desktop_update")).length).toBe(2);

    await dialog.getByRole("button", { name: "重试" }).click();

    await expect.poll(async () => (await callsOf(page, "plugin:process|restart")).length).toBe(1);
    expect((await callsOf(page, "check_desktop_update")).length).toBe(2);
    const installs = await callsOf(page, "install_desktop_update");
    expect(installs.map((call) => call.args.rid)).toEqual([901, 902, 902]);
  });
});
