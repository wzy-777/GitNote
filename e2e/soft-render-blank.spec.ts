import { expect, test } from "@playwright/test";
import { openNote, openWorkspace } from "./helpers";

test.describe("软渲染空行高度", () => {
  test("段落间回车产生的空行占满一整行，不矮于正文行", async ({ page }) => {
    await openWorkspace(page, {
      repoPath: "/mock-repo",
      notes: [{ path: "blank.md", content: "第一行\n\n第二行\n" }],
    });
    await openNote(page, "blank", "第一行");

    const lines = page.locator(".cm-content:visible").first().locator(".cm-line");
    await expect(lines).toHaveCount(4);
    const heights = await lines.evaluateAll((elements) =>
      elements.map((element) => Math.round(element.getBoundingClientRect().height)),
    );
    // 空行与正文行同高（24px），不再收窄到块边距高度
    expect(heights[1]).toBe(heights[0]);
    expect(heights[2]).toBe(heights[0]);
  });
});
