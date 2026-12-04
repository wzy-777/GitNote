import { useCallback, useEffect, useRef } from "react";
import type { EditorView } from "@codemirror/view";

/** 新建笔记后自动聚焦工具栏标题输入（P2）：对同一条 notePath 只聚焦一次。 */
export function useFocusTitleOnLoad(active: boolean, notePath: string | null) {
  const viewRef = useRef<EditorView | null>(null);
  const didFocus = useRef<string | null>(null);

  useEffect(() => {
    if (!active || !notePath || didFocus.current === notePath) return;
    const title = document.querySelector<HTMLInputElement>(".note-title-input");
    if (!title) return;
    didFocus.current = notePath;
    title.focus();
    title.select();
  }, [active, notePath]);

  const onCreateEditor = useCallback((view: EditorView) => {
    viewRef.current = view;
  }, []);

  return { onCreateEditor, viewRef };
}
