import { useMemo, useState } from "react";
import type { SearchResult } from "@/api/types";
import {
  buildSearchFacets,
  filterSearchResults,
  type SearchFilters,
  type SearchKindFilter,
} from "../utils/filters";

/** 搜索结果筛选：目录选项按当前结果动态生成，失效目录自动回到「全部目录」。 */
export function useSearchResultFilters(results: readonly SearchResult[]) {
  const [filters, setFilters] = useState<SearchFilters>({ kind: "all", directory: "", tag: "" });
  const facets = useMemo(() => buildSearchFacets(results), [results]);
  // 目录/标签选项来自当前结果：结果变化导致原选项失效时，直接派生为「全部」，无需 effect 回写状态。
  const effectiveFilters = useMemo<SearchFilters>(() => (
    filters.directory && !facets.directories.includes(filters.directory)
      ? { ...filters, directory: "" }
      : filters.tag && !facets.tags.includes(filters.tag)
        ? { ...filters, tag: "" }
        : filters
  ), [facets.directories, facets.tags, filters]);
  const filteredResults = useMemo(() => filterSearchResults(results, effectiveFilters), [results, effectiveFilters]);

  const setKind = (kind: SearchKindFilter) => setFilters((current) => ({ ...current, kind }));
  const setDirectory = (directory: string) => setFilters((current) => ({ ...current, directory }));
  const setTag = (tag: string) => setFilters((current) => ({ ...current, tag }));

  return { filters: effectiveFilters, facets, results: filteredResults, setKind, setDirectory, setTag };
}
