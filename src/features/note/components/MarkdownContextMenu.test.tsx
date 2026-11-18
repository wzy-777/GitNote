import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MarkdownContextMenu } from "./MarkdownContextMenu";

type Menu = Parameters<typeof MarkdownContextMenu>[0]["menu"];

function createMenu(): Menu {
  return {
    position: { x: 10, y: 10, hasSelection: true },
    handleContextMenu: vi.fn(),
    close: vi.fn(),
    runInline: vi.fn(),
    runClipboard: vi.fn(),
    runSelectAll: vi.fn(),
    runLink: vi.fn(),
    runPaste: vi.fn(),
    openAi: vi.fn(),
  };
}

function renderMenu() {
  const menu = createMenu();
  render(<MarkdownContextMenu menu={menu} noteTheme="classic" />);
  return menu;
}

describe("MarkdownContextMenu", () => {
  it("渲染 AI 写作入口并触发 openAi", () => {
    const menu = renderMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "AI 写作" }));
    expect(menu.openAi).toHaveBeenCalledTimes(1);
  });
});
