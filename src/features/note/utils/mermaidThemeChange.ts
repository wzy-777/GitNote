type ThemeListener = () => void;

const listeners = new Set<ThemeListener>();
let observer: MutationObserver | null = null;
let scheduled = false;

/** MutationObserver 会把一次主题切换拆成多条记录，合并到同一微任务只通知一轮。 */
function notify(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    for (const listener of [...listeners]) listener();
  });
}

function ensureObserver(): void {
  if (observer || typeof MutationObserver === "undefined" || typeof document === "undefined") return;
  observer = new MutationObserver(notify);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-note-theme"],
    subtree: true,
  });
}

/**
 * 订阅阅读主题变化：`data-theme`（应用明暗，classic 跟随）与
 * `data-note-theme`（八套阅读主题）任一变化都会回调。
 * 返回取消函数；最后一个订阅者取消后自动断开 observer。
 */
export function subscribeMermaidTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  ensureObserver();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      observer?.disconnect();
      observer = null;
    }
  };
}
