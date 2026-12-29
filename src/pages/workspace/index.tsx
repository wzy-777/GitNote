import { useEffect, useRef } from "react";
import type { NoteEditorHandle } from "@/features/note/components/NoteEditor";
import { useAutoMaintenance } from "@/features/settings/hooks/useAutoMaintenance";
import { useStartupSync } from "@/features/sync/hooks/useStartupSync";
import { useAuthStatusQuery } from "@/queries/auth.queries";
import { useSessionStore } from "@/stores/session.store";
import type { NoteNavigationTarget } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";
import { WorkspaceShellSwitcher } from "@/app/ShellSwitcher";
import { useWorkspaceActions } from "./useWorkspaceActions";
import { useTranslation } from "@/i18n";

/** 工作区：启动守卫 + 新建/移动编排，桌面/移动壳选择委托给组装层 WorkspaceShellSwitcher */
export function WorkspacePage() {
  const { ready, repoPath } = useWorkspaceGate();
  const startupSyncing = useStartupSync(repoPath);
  useAutoMaintenance(repoPath);
  const currentNotePath = useSessionStore((s) => s.currentNotePath);
  const openNote = useSessionStore((s) => s.openNote);
  const recordRecentNote = useUiStore((state) => state.recordRecentNote);
  const editorRef = useRef<NoteEditorHandle>(null);
  const actions = useWorkspaceActions(repoPath, handleSelect);

  // 当前笔记切换（含快速捕捉直接 navigateTo、切换活动仓库）时退出同步文件夹浏览，
  // 避免浏览遮罩盖住刚打开的笔记。
  useEffect(() => {
    useUiStore.getState().closeSpaceBrowser();
  }, [currentNotePath]);

  async function handleSelect(path: string, target?: NoteNavigationTarget) {
    await editorRef.current?.flush();
    useUiStore.getState().closeSpaceBrowser();
    if (target) useSessionStore.getState().navigateTo(target);
    else openNote(path);
    useSessionStore.getState().rememberVisited(path);
    if (repoPath) recordRecentNote(repoPath, path);
  }

  if (!ready) return <LoadingScreen />;

  return (
    <WorkspaceShellSwitcher
      repoPath={repoPath}
      startupSyncing={startupSyncing}
      currentNotePath={currentNotePath}
      editorRef={editorRef}
      actions={actions}
      onSelect={handleSelect}
      onMoved={handleSelect}
    />
  );
}

/** 启动守卫：启动不检查登录或仓库绑定，直接进入工作区；已绑定仓库时回填会话 repoPath。 */
function useWorkspaceGate() {
  const repoPath = useSessionStore((s) => s.repoPath);
  const setRepoPath = useSessionStore((s) => s.setRepoPath);
  const { data, isLoading } = useAuthStatusQuery();

  useEffect(() => {
    if (!isLoading && data?.repoPath && !repoPath) setRepoPath(data.repoPath);
  }, [data, isLoading, repoPath, setRepoPath]);

  // 已绑定仓库时等回填完成再渲染，避免首帧短暂闪现无仓库空态；未绑定直接进入空工作区。
  const hydratePending = Boolean(data?.repoPath) && repoPath === null;
  return { ready: !isLoading && !hydratePending, repoPath };
}

function LoadingScreen() {
  const { t } = useTranslation();
  return (
    <div data-tauri-drag-region className="flex h-screen items-center justify-center text-sm text-text-secondary">
      {t("common.loading")}
    </div>
  );
}
