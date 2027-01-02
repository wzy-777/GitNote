/** 同步文件夹只读浏览相关的全局 UI 状态与动作（独立切片，控制 ui.store 文件与函数行数上限）。 */
export interface SpaceBrowserState {
  /** 正在只读浏览的同步文件夹（Space 句柄）；null 时显示笔记编辑器。 */
  browsingSpaceId: string | null;
  /** 同步文件夹内当前打开的文件（相对 Space 根目录）；null 时主区域显示空态。 */
  browsingFilePath: string | null;
  /** 同步文件夹资源管理器已展开目录（按 Space 句柄记录；移动端打开文件返回后保留展开态）。 */
  spaceExpandedDirs: Record<string, string[]>;
}

export interface SpaceBrowserActions {
  openSpaceBrowser: (spaceId: string) => void;
  closeSpaceBrowser: () => void;
  openSpaceFile: (path: string) => void;
  closeSpaceFile: () => void;
  toggleSpaceExplorerDir: (spaceId: string, path: string) => void;
}

type SpaceBrowserSet = (
  partial: Partial<SpaceBrowserState> | ((state: SpaceBrowserState) => Partial<SpaceBrowserState>),
) => void;

/** 移除某个 Space 的目录展开记录（对象 rest 拷贝，避免动态 delete）。 */
function withoutExpandedSpace(map: Record<string, string[]>, spaceId: string | null): Record<string, string[]> {
  if (!spaceId || !(spaceId in map)) return map;
  const { [spaceId]: _removed, ...rest } = map;
  return rest;
}

function toggledExpandedDirs(map: Record<string, string[]>, spaceId: string, path: string): Record<string, string[]> {
  const next = new Set(map[spaceId] ?? [""]);
  if (next.has(path)) next.delete(path);
  else next.add(path);
  return { ...map, [spaceId]: [...next] };
}

export function createSpaceBrowserActions(set: SpaceBrowserSet): SpaceBrowserActions {
  return {
    openSpaceBrowser: (browsingSpaceId) => set((state) => ({
      browsingSpaceId,
      browsingFilePath: null,
      spaceExpandedDirs: state.browsingSpaceId && state.browsingSpaceId !== browsingSpaceId
        ? withoutExpandedSpace(state.spaceExpandedDirs, state.browsingSpaceId)
        : state.spaceExpandedDirs,
    })),
    closeSpaceBrowser: () => set((state) => ({
      browsingSpaceId: null,
      browsingFilePath: null,
      spaceExpandedDirs: withoutExpandedSpace(state.spaceExpandedDirs, state.browsingSpaceId),
    })),
    openSpaceFile: (browsingFilePath) => set({ browsingFilePath }),
    closeSpaceFile: () => set({ browsingFilePath: null }),
    toggleSpaceExplorerDir: (spaceId, path) => set((state) => ({
      spaceExpandedDirs: toggledExpandedDirs(state.spaceExpandedDirs, spaceId, path),
    })),
  };
}
