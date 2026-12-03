import { useCallback, useEffect, useState } from "react";
import { useBackHandler } from "@/platform/back-navigation";

export type MobileWorkspaceView = "list" | "editor";

interface MobileEditorViewOptions {
  currentNotePath: string | null;
  /** 正在工作台内浏览同步文件夹；浏览态同样占用详情视图。 */
  browsing: boolean;
  openEditorSignal: number;
  onBackToList: () => void;
  onFlush: () => Promise<void> | void;
}

/** 移动端编辑器路由：选中笔记或同步文件夹进入详情，系统返回回到列表。 */
export function useMobileEditorView({ currentNotePath, browsing, openEditorSignal, onBackToList, onFlush }: MobileEditorViewOptions) {
  const [dismissedSignal, setDismissedSignal] = useState(-1);
  const detailOpen = currentNotePath !== null || browsing;

  useEffect(() => {
    if (!detailOpen) return;
    if (!window.history.state?.gitnoteMobileEditor) window.history.pushState({ gitnoteMobileEditor: true }, "");
  }, [detailOpen, openEditorSignal]);

  useEffect(() => {
    const onPopState = () => {
      onFlush();
      onBackToList();
      setDismissedSignal(openEditorSignal);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [onBackToList, onFlush, openEditorSignal]);

  const backToList = useCallback(() => {
    void onFlush();
    onBackToList();
    setDismissedSignal(openEditorSignal);
    if (window.history.state?.gitnoteMobileEditor) window.history.back();
  }, [onBackToList, onFlush, openEditorSignal]);

  const showEditor = detailOpen && (browsing || openEditorSignal > dismissedSignal);
  useBackHandler(showEditor, backToList);

  return { showEditor, backToList };
}
