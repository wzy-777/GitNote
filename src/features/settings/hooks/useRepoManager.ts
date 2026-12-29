import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { repoApi } from "@/api";
import type { AuthStatusDto, RepoInfo } from "@/api/types";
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
      // 同步启动缓存中的活动仓库，避免工作区重挂载时回填已移除的旧路径。
      queryClient.setQueryData<AuthStatusDto>(["auth-status"], (prev) =>
        prev ? { ...prev, repoPath: newActive } : prev
      );
      const current = useSessionStore.getState().repoPath;
      if (newActive === null) {
        // 不跳引导页：清空会话后留在工作区空态，用户可从侧边栏重新添加仓库。
        switchRepo(null);
        navigate("/workspace", { replace: true });
      } else if (newActive !== current) {
        switchRepo(newActive);
      }
    },
  });

  return { repos: list.data ?? [], list, rename, remove, activate };
}

export type { RepoInfo };
