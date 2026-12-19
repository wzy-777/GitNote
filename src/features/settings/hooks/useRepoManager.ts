import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { repoApi } from "@/api";
import type { RepoInfo } from "@/api/types";
import { flushPendingDrafts } from "@/features/note/utils/draftRegistry";
import { repoKeys, useRepoListQuery, useSwitchRepoMutation } from "@/queries/repo.queries";
import { useSessionStore } from "@/stores/session.store";

interface RenameInput {
  id: string;
  name: string;
}

/** 设置页仓库管理编排：列表 + 重命名/移除/切换 */
export function useRepoManager() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const reset = useSessionStore((s) => s.reset);
  const list = useRepoListQuery();
  const activate = useSwitchRepoMutation();
  const switchRepo = useSessionStore((s) => s.switchRepo);

  const rename = useMutation({
    mutationFn: ({ id, name }: RenameInput) => repoApi.rename(id, name),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: repoKeys.list }),
  });

  const remove = useMutation({
    // 先落盘再切换：Rust 侧命令会改活动仓库，切换后才保存会把草稿写进新仓库。
    mutationFn: async (id: string) => {
      await flushPendingDrafts();
      return repoApi.remove(id);
    },
    onSuccess: (newActive) => {
      void queryClient.invalidateQueries({ queryKey: repoKeys.list });
      const current = useSessionStore.getState().repoPath;
      if (newActive === null) {
        reset();
        navigate("/setup", { replace: true });
      } else if (newActive !== current) {
        switchRepo(newActive);
      }
    },
  });

  return { repos: list.data ?? [], list, rename, remove, activate };
}

export type { RepoInfo };
