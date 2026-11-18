import { useCallback, useEffect, useRef } from "react";
import type { NoteContent } from "@/api/types";

interface UseNoteReloadOptions {
  notePath: string | null;
  data: NoteContent | undefined;
  reloadToken: number;
  /** 用户显式丢弃草稿后的强制重载信号：变化时无视 dirty 应用磁盘内容 */
  forceToken?: number;
  /** 当前是否有未落盘草稿：强制重载时避免冲掉用户输入 */
  dirty: boolean;
  applyContent: (content: string) => void;
}

/** 笔记内容装载编排：路径切换时装载一次；reloadToken 变化时允许重载（如 Git 历史恢复、同步落盘）。 */
export function useNoteReload({ notePath, data, reloadToken, forceToken = 0, dirty, applyContent }: UseNoteReloadOptions) {
  const loadedForRef = useRef<string | null>(null);
  /** reloadToken 触发的强制重载待定：等下一次数据到达时在脏草稿守卫下应用。 */
  const pendingReloadRef = useRef(false);
  /** 本次待定重载是否为「用户显式丢弃草稿」：为真时跳过脏草稿守卫。 */
  const forcedRef = useRef(false);
  const dirtyRef = useRef(dirty);
  const previousReload = useRef(reloadToken);
  const previousForce = useRef(forceToken);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (!data) return;
    if (loadedForRef.current !== notePath) {
      loadedForRef.current = notePath;
      pendingReloadRef.current = false;
      forcedRef.current = false;
      applyContent(data.content);
      return;
    }
    // 强制重载（同路径磁盘被外部改写）：有脏草稿时保留用户输入，既不丢弃也不覆盖。
    if (pendingReloadRef.current) {
      pendingReloadRef.current = false;
      const forced = forcedRef.current;
      forcedRef.current = false;
      if (dirtyRef.current && !forced) return;
      applyContent(data.content);
    }
  }, [data, notePath, applyContent]);

  // 令牌在数据 effect 之后记账：令牌先到、数据后到（query 重取）才是真实时序，
  // 记账放后面可以避免把「令牌变更那一帧仍在缓存里的旧数据」当成新内容重载。
  useEffect(() => {
    if (reloadToken !== previousReload.current) {
      previousReload.current = reloadToken;
      pendingReloadRef.current = true;
    }
    if (forceToken !== previousForce.current) {
      previousForce.current = forceToken;
      forcedRef.current = true;
      pendingReloadRef.current = true;
    }
  }, [reloadToken, forceToken]);

  /** 当前草稿是否对应当前笔记（防止旧笔记草稿自动保存到新笔记） */
  return useCallback(() => loadedForRef.current === notePath, [notePath]);
}
