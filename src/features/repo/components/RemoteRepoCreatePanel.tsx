import { useQueryClient } from "@tanstack/react-query";
import { repoKeys } from "@/queries/repo.queries";
import { spaceKeys } from "@/queries/space.queries";
import { useSessionStore } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";
import { CreateRepoForm } from "./CreateRepoForm";

interface RemoteRepoCreatePanelProps {
  onClose: () => void;
}

/** 共用「添加仓库」弹窗的「新建仓库」页：复用建仓表单；成功后刷新列表、关闭弹窗并切换到新仓库。 */
export function RemoteRepoCreatePanel({ onClose }: RemoteRepoCreatePanelProps) {
  const queryClient = useQueryClient();

  function handleCreated(repoPath: string) {
    useUiStore.getState().closeSpaceBrowser();
    void queryClient.invalidateQueries({ queryKey: repoKeys.list });
    void queryClient.invalidateQueries({ queryKey: spaceKeys.list });
    useSessionStore.getState().switchRepo(repoPath);
    onClose();
  }

  return <CreateRepoForm onBound={handleCreated} />;
}
