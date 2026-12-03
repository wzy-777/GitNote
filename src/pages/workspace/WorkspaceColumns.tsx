import type { RefObject } from "react";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
import { useSidebarResizer, type SidebarResizeHandleProps } from "./useSidebarResizer";
import { NoteEditor, type NoteEditorHandle } from "@/features/note/components/NoteEditor";
import { SpaceBrowserPane } from "@/features/space-browser/components/SpaceBrowserPane";
import type { NoteKind } from "@/api/types";
import { useUiStore } from "@/stores/ui.store";
import { useTranslation } from "@/i18n";
import { getDirectoryPath } from "@/features/file-tree/utils/path";
import type { NoteNavigationTarget } from "@/stores/session.store";

export interface WorkspaceColumnsProps {
  repoPath: string | null;
  currentNotePath: string | null;
  createdPath: string | null;
  editorRef: RefObject<NoteEditorHandle | null>;
  onSelect: (path: string, target?: NoteNavigationTarget) => void;
  onRequestHistory: (path: string) => void;
  historyRequestPath: string | null;
  onHistoryRequestHandled: () => void;
  onRequestNew: (dir: string, kind?: NoteKind) => void;
  onRequestFolder: (dir: string) => void;
  onRequestImport: (files: File[]) => Promise<void>;
  onRequestImportNotes: (dir: string, files: File[]) => Promise<void>;
  onSetMove: (path: string | null) => void;
  onSetRename: (path: string | null) => void;
}

export function WorkspaceColumns({ repoPath, currentNotePath, createdPath, editorRef, onSelect, onRequestHistory, historyRequestPath, onHistoryRequestHandled, onRequestNew, onRequestFolder, onRequestImport, onRequestImportNotes, onSetMove, onSetRename }: WorkspaceColumnsProps) {
  const { t } = useTranslation();
  const { sidebarWidth, isResizing, resizeHandleProps } = useSidebarResizer();
  const browsingSpaceId = useUiStore((state) => state.browsingSpaceId);
  const focusMode = useUiStore((state) => state.focusMode && Boolean(currentNotePath) && !state.browsingSpaceId);

  return (
    <div className="workspace-columns flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
      {focusMode ? null : <WorkspaceSidebar
        repoPath={repoPath}
        onSelect={onSelect}
        onRequestNew={onRequestNew}
        onRequestFolder={onRequestFolder}
        onRequestImport={onRequestImport}
        onRequestImportNotes={onRequestImportNotes}
        createDir={currentNotePath ? getDirectoryPath(currentNotePath) : ""}
        onRequestMove={onSetMove}
        onRequestRename={onSetRename}
        onRequestHistory={onRequestHistory}
        sidebarWidth={sidebarWidth}
      />}
      {focusMode ? null : <SidebarDivider label={t("sidebar.resize")} isResizing={isResizing} resizeHandleProps={resizeHandleProps} />}
      <section className={`relative ${focusMode ? "focus-mode-editor" : ""} min-h-0 min-w-0 flex-1 overflow-hidden bg-bg-primary`} aria-label={browsingSpaceId ? t("spaces.syncFolder") : t("app.noteContent")}>
        {/* 浏览同步文件夹时保持编辑器挂载：卸载会吞掉外部写盘的重载令牌，关闭浏览后可能回填旧内容。 */}
        <div className="h-full" aria-hidden={browsingSpaceId !== null || undefined} inert={browsingSpaceId !== null || undefined}>
          <NoteEditor
            ref={editorRef}
            repoPath={repoPath}
            notePath={currentNotePath}
            onMove={onSetMove}
            onOpenNote={onSelect}
            createdPath={createdPath}
            historyRequestPath={historyRequestPath}
            onHistoryRequestHandled={onHistoryRequestHandled}
            focusTitleOnLoad={currentNotePath === createdPath}
          />
        </div>
        {browsingSpaceId ? (
          <div className="absolute inset-0 z-10 bg-bg-primary">
            <SpaceBrowserPane spaceId={browsingSpaceId} />
          </div>
        ) : null}
      </section>
    </div>
  );
}

function SidebarDivider({ label, isResizing, resizeHandleProps }: { label: string; isResizing: boolean; resizeHandleProps: SidebarResizeHandleProps }) {
  return <div {...resizeHandleProps} aria-label={label} className={`sidebar-resizer -ml-1 -mr-1 shrink-0 ${isResizing ? "is-resizing" : ""}`} />;
}
