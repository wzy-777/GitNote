import { useQuery } from "@tanstack/react-query";
import { repoApi } from "@/api";
import { repoKeys } from "@/queries/repo.queries";
import { useSessionStore } from "@/stores/session.store";

/** 指定仓库的占用大小（服务端/Git 状态权威来源）；未指定 id 时跟随活动仓库 */
export function useRepoSize(repoId?: string) {
  const repoPath = useSessionStore((state) => state.repoPath);
  return useQuery({
    queryKey: [...repoKeys.list, "size", repoId ?? repoPath] as const,
    queryFn: () => repoApi.size(repoId),
    staleTime: 30_000,
  });
}
