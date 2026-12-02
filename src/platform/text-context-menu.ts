import { isMobileApp } from "./runtime";

/**
 * 全局右键策略：桌面鼠标右键不再弹出 WebView 默认菜单；
 * 触摸 / 手写笔仍保留系统文本菜单（移动端长按复制粘贴依赖它）。
 * 笔记编辑区的自定义菜单不受影响：preventDefault 不阻止事件继续传播。
 */
export function installContextMenuPolicy(): () => void {
  const onContextMenu = (event: MouseEvent): void => {
    if (usesNativeTextContextMenu(event)) return;
    event.preventDefault();
  };
  document.addEventListener("contextmenu", onContextMenu);
  return () => document.removeEventListener("contextmenu", onContextMenu);
}

export function usesNativeTextContextMenu(event: MouseEvent): boolean {
  if ("pointerType" in event && typeof event.pointerType === "string" && event.pointerType) {
    return event.pointerType === "touch" || event.pointerType === "pen";
  }
  if ("sourceCapabilities" in event && event.sourceCapabilities) {
    const capabilities = event.sourceCapabilities;
    if (typeof capabilities === "object" && "firesTouchEvents" in capabilities) {
      return capabilities.firesTouchEvents === true;
    }
  }
  return isMobileApp() || globalThis.matchMedia?.("(pointer: coarse)").matches === true;
}
