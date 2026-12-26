import { useMutation } from "@tanstack/react-query";
import { repoApi } from "@/api";

/** 仓库完整性检查：用户主动触发，不缓存结果（每次检查都应反映最新状态）；缺省检查活动仓库。 */
export function useRepoIntegrity(repoId?: string) {
  return useMutation({ mutationFn: () => repoApi.integrity(repoId) });
}
