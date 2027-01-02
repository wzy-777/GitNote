import { FileTree } from "@/features/file-tree/components/FileTree";
import { RecentPanel } from "@/features/recent/components/RecentPanel";
import { FavoritePanel } from "@/features/favorites/components/FavoritePanel";
import { TagIndex } from "@/features/wiki/components/TagIndex";
import { RepoSwitcher } from "@/features/file-tree/components/RepoSwitcher";
import { SpaceExplorer } from "@/features/space-browser/components/SpaceExplorer";
import { SpaceSidebarSections } from "@/features/space-browser/components/SpaceSidebarSections";
import { useUiStore } from "@/stores/ui.store";
import type { NoteKind } from "@/api/types";

interface WorkspaceSidebarProps {
  repoPath: string | null;
  onSelect: (path: string) => void;
  onRequestNew: (dir: string, kind?: NoteKind) => void;
  onRequestFolder: (dir: string) => void;
  onRequestImport: (files: File[]) => Promise<void>;
  onRequestImportNotes: (dir: string, files: File[]) => Promise<void>;
  createDir?: string;
  onRequestMove: (path: string) => void;
  onRequestRename: (path: string) => void;
  sidebarWidth: number;
}

/** 侧边栏内容区；内容切换入口统一位于工作区导航轨道（P0-3 / P1-5 / P2-1）。 */
export function WorkspaceSidebar({
  repoPath,
  onSelect,
  onRequestNew,
  onRequestFolder,
  onRequestImport,
  onRequestImportNotes,
  createDir = "",
  onRequestMove,
  onRequestRename,
  sidebarWidth,
}: WorkspaceSidebarProps) {
  const tab = useUiStore((s) => s.sidebarTab);
  const browsingSpaceId = useUiStore((s) => s.browsingSpaceId);

  return (
    <div className="workspace-sidebar flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-bg-secondary" style={{ width: sidebarWidth }}>
      {/* 同步文件夹浏览时左侧改为该空间的文件树；仓库标识只属于当前笔记仓库 */}
      {browsingSpaceId === null ? <RepoSwitcher /> : null}
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {browsingSpaceId !== null ? (
          <div className="flex h-full min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-hidden">
              <SpaceExplorer key={browsingSpaceId} spaceId={browsingSpaceId} />
            </div>
            <SpaceSidebarSections />
          </div>
        ) : tab === "tree" ? (
          <div className="flex h-full min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-hidden">
              <FileTree repoPath={repoPath} onSelect={onSelect} onRequestNew={onRequestNew} onRequestFolder={onRequestFolder} onRequestImport={onRequestImport} onRequestImportNotes={onRequestImportNotes} createDir={createDir} onRequestMove={onRequestMove} onRequestRename={onRequestRename} />
            </div>
            <SpaceSidebarSections />
          </div>
        ) : tab === "recent" ? (
          <RecentPanel repoPath={repoPath} onSelect={onSelect} />
        ) : tab === "favorites" ? (
          <FavoritePanel repoPath={repoPath} onSelect={onSelect} />
        ) : tab === "tags" ? (
          <TagIndex repoPath={repoPath} onSelect={onSelect} />
        ) : null}
      </div>
    </div>
  );
}
