import { useQueryClient } from "@tanstack/react-query";
import { repoKeys } from "@/queries/repo.queries";
import { spaceKeys } from "@/queries/space.queries";
import { useSessionStore } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";

/**
 * 工作台侧边栏「添加笔记空间」编排：
 * 绑定/新建成功后后端已把新仓库设为活动仓库，前端刷新仓库与空间列表、
 * 退出同步文件夹浏览，并切换到新仓库触发工作区重挂载。
 * 弹窗开关放在全局 UI store，便于无仓库空态与快速捕捉主动打开。
 */
export function useAddNotebookSpace() {
  const queryClient = useQueryClient();
  const switchRepo = useSessionStore((state) => state.switchRepo);
  const open = useUiStore((state) => state.addRepoDialogOpen);
  const openDialog = useUiStore((state) => state.openAddRepoDialog);
  const closeDialog = useUiStore((state) => state.closeAddRepoDialog);

  function handleAdded(repoPath: string) {
    closeDialog();
    useUiStore.getState().closeSpaceBrowser();
    void queryClient.invalidateQueries({ queryKey: repoKeys.list });
    void queryClient.invalidateQueries({ queryKey: spaceKeys.list });
    switchRepo(repoPath);
  }

  return { open, openDialog, closeDialog, handleAdded };
}
