import { describe, expect, it } from "vitest";
import type { SearchResult } from "@/api/types";
import { buildSearchFacets, filterSearchResults, highlightSegments } from "./filters";

const result = (path: string, snippet = ""): SearchResult => ({
  path,
  title: path.split("/").at(-1) ?? path,
  snippet,
  line: 1,
  updatedAt: 1,
});

describe("搜索筛选", () => {
  const results = [result("daily/a.md"), result("daily/sub/b.gitnote"), result("docs/c.md")];

  it("按类型与目录筛选，目录包含子目录", () => {
    expect(filterSearchResults(results, { kind: "richText", directory: "" }).map((item) => item.path)).toEqual(["daily/sub/b.gitnote"]);
    expect(filterSearchResults(results, { kind: "all", directory: "daily" }).map((item) => item.path)).toEqual(["daily/a.md", "daily/sub/b.gitnote"]);
    expect(filterSearchResults(results, { kind: "markdown", directory: "daily/sub" })).toEqual([]);
  });

  it("目录选项包含所有祖先目录并排序", () => {
    expect(buildSearchFacets(results).directories).toEqual(["daily", "daily/sub", "docs"]);
    expect(buildSearchFacets([result("root.md")]).directories).toEqual([]);
  });

  it("按标签精确或层级筛选，并生成标签 facet", () => {
    const tagged = [
      { ...result("daily/a.md"), tags: ["工作"] },
      { ...result("daily/b.md"), tags: ["工作/子"] },
      { ...result("docs/c.md"), tags: ["学习"] },
    ];
    expect(filterSearchResults(tagged, { kind: "all", directory: "", tag: "工作" }).map((item) => item.path))
      .toEqual(["daily/a.md", "daily/b.md"]);
    expect(filterSearchResults(tagged, { kind: "all", directory: "", tag: "学" })).toEqual([]);
    expect(buildSearchFacets(tagged).tags).toEqual(["工作", "工作/子", "学习"].sort((a, b) => a.localeCompare(b)));
  });
});

describe("搜索高亮", () => {
  it("不区分大小写切出多个命中片段", () => {
    expect(highlightSegments("Rust and rust", "rust")).toEqual([
      { text: "Rust", match: true },
      { text: " and ", match: false },
      { text: "rust", match: true },
    ]);
  });

  it("空查询或未命中时返回原文本", () => {
    expect(highlightSegments("正文", "")).toEqual([{ text: "正文", match: false }]);
    expect(highlightSegments("正文", "rust")).toEqual([{ text: "正文", match: false }]);
  });
});
