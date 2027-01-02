import { useCallback, useEffect, useRef, useState } from "react";
import { useBackHandler } from "@/platform/back-navigation";

export type MobileWorkspaceView = "list" | "editor";

interface MobileEditorViewOptions {
  currentNotePath: string | null;
  /** 已打开同步文件夹内的文件；只有文件详情占用详情视图，文件树留在列表页。 */
  browsing: boolean;
  /** 正在浏览同步文件夹文件树（尚未打开文件）；系统返回应退出同步文件夹浏览。 */
  browsingTree?: boolean;
  openEditorSignal: number;
  onBackToList: () => void;
  onFlush: () => Promise<void> | void;
}

/** 移动端编辑器路由：选中笔记或同步文件夹文件进入详情，系统返回回到上一级。 */
export function useMobileEditorView({ currentNotePath, browsing, browsingTree = false, openEditorSignal, onBackToList, onFlush }: MobileEditorViewOptions) {
  const [dismissedSignal, setDismissedSignal] = useState(-1);
  const detailOpen = currentNotePath !== null || browsing;
  // detailOpen 关闭后清掉「已返回」标记：命令面板 / 快速捕捉等不递增 openEditorSignal 的入口再次打开笔记也要显示详情。
  if (!detailOpen && dismissedSignal !== -1) setDismissedSignal(-1);
  const dismiss = useCallback(() => setDismissedSignal(openEditorSignal), [openEditorSignal]);
  const { startHistoryBack, consumePendingPopstate } = useDetailHistory(detailOpen, openEditorSignal);
  usePopStateBack(onBackToList, onFlush, dismiss, consumePendingPopstate);
  const backToList = useCallback(() => {
    void onFlush();
    onBackToList();
    dismiss();
    startHistoryBack();
  }, [dismiss, onBackToList, onFlush, startHistoryBack]);
  const showEditor = detailOpen && (browsing || openEditorSignal > dismissedSignal);
  useSystemBack(showEditor || browsingTree, showEditor, backToList, onFlush, onBackToList);
  return { showEditor, backToList };
}

/** 详情层与 history 标记同步：进入详情压栈；非返回按钮关闭详情时清理陈旧标记。 */
function useDetailHistory(detailOpen: boolean, openEditorSignal: number) {
  const pendingHistoryBack = useRef(false);
  const wasDetailOpen = useRef(false);

  useEffect(() => {
    if (!detailOpen) return;
    if (!window.history.state?.gitnoteMobileEditor) window.history.pushState({ gitnoteMobileEditor: true }, "");
  }, [detailOpen, openEditorSignal]);

  useEffect(() => {
    if (detailOpen) {
      wasDetailOpen.current = true;
      return;
    }
    if (!wasDetailOpen.current) return;
    wasDetailOpen.current = false;
    // 顶部返回按钮已自行 history.back()；这里清理关闭文件 / 打开标签索引等入口留下的标记。
    if (pendingHistoryBack.current || !window.history.state?.gitnoteMobileEditor) return;
    pendingHistoryBack.current = true;
    window.history.back();
  }, [detailOpen]);

  const startHistoryBack = useCallback(() => {
    if (!window.history.state?.gitnoteMobileEditor) return;
    pendingHistoryBack.current = true;
    window.history.back();
  }, []);

  const consumePendingPopstate = useCallback(() => {
    if (!pendingHistoryBack.current) return false;
    pendingHistoryBack.current = false;
    return true;
  }, []);

  return { startHistoryBack, consumePendingPopstate };
}

function usePopStateBack(onBackToList: () => void, onFlush: () => Promise<void> | void, onDismiss: () => void, consumePendingPopstate: () => boolean) {
  useEffect(() => {
    const onPopState = () => {
      // 顶部返回按钮或清理 effect 已自行 history.back()；它触发的 popstate 不能重复关闭下一级。
      if (consumePendingPopstate()) return;
      onFlush();
      onBackToList();
      onDismiss();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [consumePendingPopstate, onBackToList, onFlush, onDismiss]);
}

/** Android 系统返回：详情层返回上一级；文件树层退出同步文件夹浏览。 */
function useSystemBack(active: boolean, showEditor: boolean, backToList: () => void, onFlush: () => Promise<void> | void, onBackToList: () => void) {
  const handleBack = useCallback(() => {
    if (showEditor) {
      backToList();
      return;
    }
    void onFlush();
    onBackToList();
  }, [backToList, onBackToList, onFlush, showEditor]);
  useBackHandler(active, handleBack);
}
