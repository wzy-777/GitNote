import { useRepoListQuery } from "@/queries/repo.queries";
import { repoDisplayName } from "../utils/repoName";

/** 当前仓库展示名：优先注册表名称（可在设置中重命名），回退克隆目录末段。 */
export function useRepoDisplayName(repoPath: string | null): string | null {
  const { data: repos = [] } = useRepoListQuery();
  return repos.find((repo) => repo.path === repoPath)?.name ?? repoDisplayName(repoPath);
}
