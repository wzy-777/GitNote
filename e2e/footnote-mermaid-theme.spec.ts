import { expect, test } from "@playwright/test";
import type { E2eState } from "../src/e2e/types";
import { openNote, openWorkspace } from "./helpers";

const CONTENT = [
  "正文[^1]",
  "",
  "```mermaid",
  "graph TD;",
  "  A-->B;",
  "```",
  "",
  "[^1]: 脚注说明",
].join("\n");

function seed(): E2eState {
  return { repoPath: "/mock-repo", notes: [{ path: "footnote-mermaid.md", content: CONTENT }] };
}

for (const { name, viewport } of [
  { name: "桌面端", viewport: { width: 1280, height: 900 } },
  { name: "移动端", viewport: { width: 390, height: 844 } },
]) {
  test.describe(`${name}：脚注字号与 Mermaid 主题`, () => {
    test.use({ viewport });

    test("脚注字号跟随正文字号，预览与软渲染一致", async ({ page }) => {
      await openWorkspace(page, seed());
      await openNote(page, "footnote-mermaid", "正文");

      const softDefinition = page.locator(".cm-sr-footnote-def").first();
      await expect(softDefinition).toBeVisible();
      expect(await softDefinition.evaluate((el) => getComputedStyle(el).fontSize)).toBe("12px");

      await page.evaluate(() => document.documentElement.style.setProperty("--note-font-size", "20px"));
      await expect
        .poll(async () => softDefinition.evaluate((el) => getComputedStyle(el).fontSize))
        .toBe("15px");

      await page.getByRole("tab", { name: "预览" }).click();
      const previewNotes = page.locator(".markdown-body .footnotes");
      await expect(previewNotes).toBeVisible();
      expect(await previewNotes.evaluate((el) => getComputedStyle(el).fontSize)).toBe("15px");
    });

    test("切换阅读主题后 Mermaid 按新主题重绘", async ({ page }) => {
      await openWorkspace(page, seed());
      await openNote(page, "footnote-mermaid", "正文");

      const diagram = page.locator(".cm-sr-mermaid svg").first();
      await expect(diagram).toBeVisible({ timeout: 20_000 });
      const before = await diagram.evaluate((el) => el.outerHTML);

      await page.getByRole("button", { name: "更多" }).click();
      await page.getByRole("menuitem", { name: "笔记主题" }).click();
      await page.getByRole("menuitemradio", { name: "夜航" }).click();

      await expect
        .poll(async () => page.locator(".cm-sr-mermaid svg").first().evaluate((el) => el.outerHTML), {
          timeout: 20_000,
        })
        .not.toBe(before);
    });
  });
}
