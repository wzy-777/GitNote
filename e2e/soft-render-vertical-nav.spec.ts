import { expect, test, type Page } from "@playwright/test";
import type { E2eState } from "../src/e2e/types";
import { openWorkspace } from "./helpers";

const fence = "`".repeat(3);
const codeLines = Array.from({ length: 12 }, (_, index) => `const v${index} = ${index};`).join("\n");

const NOTES: E2eState["notes"] = [
  { path: "code.md", content: `before one\nbefore two\n\n${fence}js\n${codeLines}\n${fence}\n\nafter one\nafter two code` },
  { path: "table.md", content: "before one\nbefore two\n\n| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n\nafter one\nafter two table" },
  { path: "frontmatter.md", content: "---\ntitle: demo\ntags:\n  - a\n  - b\ncreated: 2026-01-01\n---\n\nafter one\nafter two fm" },
  { path: "hr.md", content: "before one\nbefore two\n\n---\n\nafter one\nafter two hr" },
  { path: "mermaid.md", content: `before one\nbefore two\n\n${fence}mermaid\ngraph TD;\nA-->B;\nB-->C;\n${fence}\n\nafter one\nafter two mermaid` },
  { path: "math.md", content: "before one\nbefore two\n\n$$\ny = x + 1\n$$\n\nafter one\nafter two math" },
  { path: "plain.md", content: "plain one\nplain two\nplain three\nplain four" },
];

interface NavCase {
  file: string;
  marker: string;
  up: number[];
  down?: number[];
  /** 等待异步 widget（Mermaid/KaTeX）渲染并完成高度重测。 */
  waitFor?: string;
}

const CASES: NavCase[] = [
  { file: "code", marker: "after two code", up: [19, 18, 16, 15], down: [2, 3, 5, 6] },
  { file: "table", marker: "after two table", up: [9, 8, 7, 6], down: [2, 3, 4, 5] },
  { file: "frontmatter", marker: "after two fm", up: [9, 8, 7, 6] },
  { file: "hr", marker: "after two hr", up: [6, 5, 4, 3], down: [2, 3, 4, 5] },
  { file: "mermaid", marker: "after two mermaid", up: [10, 9, 7, 6], down: [2, 3, 5, 6], waitFor: ".cm-sr-mermaid svg" },
  { file: "math", marker: "after two math", up: [8, 7, 6, 5], down: [2, 3, 4, 5], waitFor: ".cm-sr-math-block .katex" },
  { file: "plain", marker: "plain four", up: [3, 2, 1], down: [2, 3, 4] },
];

/**
 * 高度映射与真实 DOM 的末行底边误差（px）。
 * 短文档下 CodeMirror 的 contentDOM 高度固定，异步 widget 撑高后若未触发内容重测会残留大幅偏差。
 */
async function heightMappingError(page: Page): Promise<number> {
  return page.evaluate(() => {
    interface ViewLike {
      state: { doc: { lines: number; line: (n: number) => { from: number } } };
      contentDOM: HTMLElement;
      viewState: { paddingTop: number };
      lineBlockAt: (pos: number) => { from: number; bottom: number };
      coordsAtPos: (pos: number, side?: number) => { bottom: number } | null;
    }
    const contents = Array.from(document.querySelectorAll(".cm-content")) as Array<HTMLElement & { cmTile?: { view?: ViewLike } }>;
    const content = contents.find((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const view = content?.cmTile?.view;
    if (!view) throw new Error("未找到可见的 CodeMirror EditorView（cmTile.view）");
    const lastLine = view.state.doc.line(view.state.doc.lines);
    const docTop = view.contentDOM.getBoundingClientRect().top + view.viewState.paddingTop;
    const block = view.lineBlockAt(lastLine.from);
    const coords = view.coordsAtPos(lastLine.from, 1);
    if (!coords) return Number.POSITIVE_INFINITY;
    return Math.abs(coords.bottom - docTop - block.bottom);
  });
}

async function openSeededNote(page: Page, fileName: string, marker: string, waitFor?: string): Promise<void> {
  const back = page.getByRole("button", { name: "返回列表" });
  if ((await back.count()) > 0 && (await back.first().isVisible())) await back.first().click();
  await page.getByRole("button", { name: fileName, exact: true }).first().click();
  const content = page.locator(".cm-content:visible").first();
  await expect(content).toContainText(marker, { timeout: 15_000 });
  if (waitFor) await expect(page.locator(waitFor).first()).toBeVisible({ timeout: 15_000 });
  // 所有块级 widget 的高度映射都必须与真实 DOM 对齐（margin 误用或异步撑高时误差为几十到数百 px；
  // 不同平台字体行盒度量本身有 1–5px 的舍入差异，阈值留出余量）。
  await expect.poll(() => heightMappingError(page), { timeout: 15_000 }).toBeLessThanOrEqual(8);
  await content.click();
}

async function cursorLine(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bar = document.querySelector(".editor-status-bar")?.textContent ?? "";
    const match = /第\s*(\d+)\s*行/.exec(bar);
    return match ? Number(match[1]) : -1;
  });
}

async function pressLines(page: Page, count: number, key = "ArrowUp"): Promise<number[]> {
  const lines: number[] = [];
  for (let step = 0; step < count; step++) {
    await page.keyboard.press(key);
    lines.push(await cursorLine(page));
  }
  return lines;
}

/** 直接读取可见 CodeMirror 的文档选区：软渲染块激活后 DOM 选区字符串含 widget 文案，不适合断言。 */
async function selectedDocText(page: Page): Promise<string> {
  return page.evaluate(() => {
    interface ViewLike {
      state: {
        selection: { main: { anchor: number; head: number } };
        sliceDoc: (from: number, to: number) => string;
      };
    }
    const contents = Array.from(document.querySelectorAll(".cm-content")) as Array<HTMLElement & { cmTile?: { view?: ViewLike } }>;
    const content = contents.find((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const view = content?.cmTile?.view;
    if (!view) throw new Error("未找到可见的 CodeMirror EditorView（cmTile.view）");
    const { anchor, head } = view.state.selection.main;
    return view.state.sliceDoc(Math.min(anchor, head), Math.max(anchor, head));
  });
}

for (const { name, viewport } of [
  { name: "桌面端", viewport: { width: 1280, height: 900 } },
  { name: "移动端", viewport: { width: 390, height: 844 } },
]) {
  test.describe(`${name}：软渲染块纵向导航`, () => {
    test.use({ viewport });

    test("方向键跨过块 widget 时按源码行进入，不再整块跳过", async ({ page }) => {
      await openWorkspace(page, { repoPath: "/mock-repo", notes: NOTES });
      for (const item of CASES) {
        await openSeededNote(page, item.file, item.marker, item.waitFor);
        await page.keyboard.press("ControlOrMeta+End");
        const up = await pressLines(page, item.up.length, "ArrowUp");
        expect(up, `${item.file} ArrowUp`).toEqual(item.up);
        if (item.down) {
          await page.keyboard.press("ControlOrMeta+Home");
          const down = await pressLines(page, item.down.length, "ArrowDown");
          expect(down, `${item.file} ArrowDown`).toEqual(item.down);
        }
      }
    });

    test("Shift 选区跨块时逐行扩展，不一次选中整块源码", async ({ page }) => {
      await openWorkspace(page, { repoPath: "/mock-repo", notes: NOTES });
      await openSeededNote(page, "code", "after two code");
      await page.keyboard.press("ControlOrMeta+End");
      // after two code → after one → 块后空行
      await pressLines(page, 2, "ArrowUp");
      await page.keyboard.press("Shift+ArrowUp");
      expect(await cursorLine(page)).toBe(16);
      let selected = await selectedDocText(page);
      expect(selected).toContain("const v11 = 11;");
      expect(selected).not.toContain("const v0 = 0;");
      await page.keyboard.press("Shift+ArrowUp");
      expect(await cursorLine(page)).toBe(15);
      selected = await selectedDocText(page);
      expect(selected).toContain("const v10 = 10;");
      expect(selected).not.toContain("const v0 = 0;");

      // 从块上方 Shift+ArrowDown 同样逐行进入，而非一次跨过整块
      await page.keyboard.press("ControlOrMeta+Home");
      await pressLines(page, 2, "ArrowDown");
      await page.keyboard.press("Shift+ArrowDown");
      expect(await cursorLine(page)).toBe(5);
      selected = await selectedDocText(page);
      expect(selected).not.toContain("const v0 = 0;");
      expect(selected).not.toContain("const v11 = 11;");
      await page.keyboard.press("Shift+ArrowDown");
      expect(await cursorLine(page)).toBe(6);
      selected = await selectedDocText(page);
      expect(selected).toContain("const v0 = 0;");
      expect(selected).not.toContain("const v11 = 11;");
    });

    test("源码模式与普通段落保持默认逐行移动", async ({ page }) => {
      await openWorkspace(page, { repoPath: "/mock-repo", notes: NOTES });
      await openSeededNote(page, "code", "after two code");
      await page.getByRole("tab", { name: "源码", exact: true }).click();
      const content = page.locator(".cm-content:visible").first();
      await expect(content).toContainText(fence + "js", { timeout: 15_000 });
      await content.click();
      await page.keyboard.press("ControlOrMeta+End");
      expect(await pressLines(page, 3, "ArrowUp")).toEqual([19, 18, 17]);

      await openSeededNote(page, "plain", "plain four");
      await page.keyboard.press("ControlOrMeta+End");
      expect(await pressLines(page, 3, "ArrowUp")).toEqual([3, 2, 1]);
      await page.keyboard.press("ControlOrMeta+Home");
      expect(await pressLines(page, 3, "ArrowDown")).toEqual([2, 3, 4]);
    });
  });
}
