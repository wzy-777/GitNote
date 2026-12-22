import { describe, expect, it } from "vitest";
import type { NoteWikiDto } from "@/api/types";
import { filterNotesByTagSelection } from "./tagFilter";

const note = (path: string, tags: string[]): NoteWikiDto => ({ path, title: path, tags, aliases: [], links: [], headings: [] });
const notes = [note("a.md", ["工作", "项目"]), note("b.md", ["工作"]), note("c.md", ["学习"]), note("d.md", [])];

describe("filterNotesByTagSelection", () => {
  it("全部满足 / 任一满足", () => {
    expect(filterNotesByTagSelection(notes, { tags: ["工作", "项目"], mode: "all", untaggedOnly: false }).map((n) => n.path)).toEqual(["a.md"]);
    expect(filterNotesByTagSelection(notes, { tags: ["工作", "学习"], mode: "any", untaggedOnly: false }).map((n) => n.path)).toEqual(["a.md", "b.md", "c.md"]);
  });

  it("未标记模式只列出无标签笔记；未选条件返回全部", () => {
    expect(filterNotesByTagSelection(notes, { tags: [], mode: "all", untaggedOnly: true }).map((n) => n.path)).toEqual(["d.md"]);
    expect(filterNotesByTagSelection(notes, { tags: [], mode: "all", untaggedOnly: false })).toHaveLength(4);
  });
});
