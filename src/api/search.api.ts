import { call } from "./client";
import type { NoteKind, SearchResult } from "./types";

export interface SearchFilters {
  kind?: NoteKind | "all" | undefined;
  directory?: string | undefined;
  tags?: string[] | undefined;
}

/** 全文搜索 IPC（P1-2）：标题 + 正文忽略大小写匹配，Rust 侧过滤后排序返回 */
export const searchApi = {
  search: (query: string, filters: SearchFilters = {}) =>
    call<SearchResult[]>("search_notes", {
      query,
      kind: filters.kind && filters.kind !== "all" ? filters.kind : null,
      directory: filters.directory || null,
      tags: filters.tags && filters.tags.length > 0 ? filters.tags : null,
    }),
};
