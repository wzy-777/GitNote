import { useUiStore } from "@/stores/ui.store";

/**
 * 工作台侧边栏「添加笔记空间」弹窗开关编排：
 * 与「设置 → 账户与仓库」共用同一「从账号添加仓库」弹窗（RemoteRepoPickerDialog），
 * 弹窗开关放在全局 UI store，便于无仓库空态与快速捕捉主动打开。
 */
export function useAddNotebookSpace() {
  const open = useUiStore((state) => state.addRepoDialogOpen);
  const openDialog = useUiStore((state) => state.openAddRepoDialog);
  const closeDialog = useUiStore((state) => state.closeAddRepoDialog);
  return { open, openDialog, closeDialog };
}
