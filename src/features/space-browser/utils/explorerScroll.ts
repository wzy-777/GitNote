/** 同步文件夹资源管理器滚动位置缓存（按 Space 句柄）：移动端打开文件返回后恢复滚动。 */
const scrollBySpace = new Map<string, number>();

export function getExplorerScroll(spaceId: string): number {
  return scrollBySpace.get(spaceId) ?? 0;
}

export function setExplorerScroll(spaceId: string, top: number): void {
  scrollBySpace.set(spaceId, Math.max(0, top));
}

export function clearExplorerScroll(spaceId: string): void {
  scrollBySpace.delete(spaceId);
}
