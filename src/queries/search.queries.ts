import { useQuery } from "@tanstack/react-query";
import { searchApi, type SearchFilters as ApiSearchFilters } from "@/api";

/** 搜索查询键：repo + 查询词 + 结构化过滤（Rust 侧先过滤再排序/截断） */
export const searchKeys = {
  all: (repoPath: string | null, query: string, filters?: ApiSearchFilters) =>
    ["search", repoPath, query, filters?.kind ?? null, filters?.directory ?? null, filters?.tags?.join(",") ?? null] as const,
};

/** 全文搜索（P1-2）：输入为空时禁用，避免无效 IPC */
export function useSearchQuery(repoPath: string | null, query: string, filters?: ApiSearchFilters) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: searchKeys.all(repoPath, trimmed, filters),
    queryFn: () => (filters ? searchApi.search(trimmed, filters) : searchApi.search(trimmed)),
    enabled: repoPath !== null && trimmed.length > 0,
  });
}
