import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NoteWikiDto } from "@/api/types";
import { TagFilterPanel } from "./TagFilterPanel";

const note = (path: string, title: string, tags: string[]): NoteWikiDto => ({ path, title, tags, aliases: [], links: [], headings: [] });

const NOTES = [note("a.md", "A 笔记", ["工作", "项目"]), note("b.md", "B 笔记", ["工作"]), note("c.md", "C 笔记", ["学习"]), note("d.md", "D 笔记", [])];
const TAGS = [{ name: "工作", count: 2 }, { name: "项目", count: 1 }, { name: "学习", count: 1 }];
const UPDATED = new Map<string, number>();

function renderPanel(onSelect = vi.fn()) {
  render(<TagFilterPanel tags={TAGS} notes={NOTES} updatedAtByPath={UPDATED} onSelect={onSelect} />);
  return { onSelect };
}

describe("TagFilterPanel 多标签筛选", () => {
  it("支持全部满足 / 任一满足切换与结果打开", () => {
    const { onSelect } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /#工作/ }));
    expect(screen.getByText("筛选结果（2）")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /#项目/ }));
    expect(screen.getByText("筛选结果（1）")).toBeTruthy();
    expect(screen.getByText("A 笔记")).toBeTruthy();
    expect(screen.queryByText("B 笔记")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "任一满足" }));
    expect(screen.getByText("筛选结果（2）")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /B 笔记/ }));
    expect(onSelect).toHaveBeenCalledWith("b.md");
  });

  it("未标记视图只看无标签笔记，清空筛选回到初始态", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "未标记" }));
    expect(screen.getByText("筛选结果（1）")).toBeTruthy();
    expect(screen.getByText("D 笔记")).toBeTruthy();
    expect(screen.queryByText("A 笔记")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "清空筛选" }));
    expect(screen.getByText("多选筛选")).toBeTruthy();
    expect(screen.queryByText("D 笔记")).toBeNull();
  });
});
