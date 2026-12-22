import { describe, expect, it } from "vitest";
import type { NoteWikiDto } from "@/api/types";
import { diagnoseWiki } from "./diagnostics";

const note = (path: string, title: string, links: string[] = [], contexts?: NoteWikiDto["linkContexts"]): NoteWikiDto => ({
  path, title, tags: [], aliases: [], links, headings: [], ...(contexts ? { linkContexts: contexts } : {}),
});

describe("diagnoseWiki", () => {
  it("报告未解析双链、重复标题与孤立笔记", () => {
    const notes = [
      note("a.md", "A", ["B 笔记", "缺页"], [{ target: "缺页", line: 3, snippet: "见 [[缺页]]" }]),
      note("b.md", "B 笔记"),
      note("c.md", "同名"),
      note("d.md", "同名"),
      note("e.md", "孤立"),
    ];
    const result = diagnoseWiki(notes);
    expect(result.unresolved.map((item) => item.target)).toEqual(["缺页"]);
    expect(result.duplicateTitles[0]?.paths).toEqual(["c.md", "d.md"]);
    expect(result.orphans.map((item) => item.path)).toContain("e.md");
    expect(result.orphans.map((item) => item.path)).not.toContain("b.md");
  });
});
