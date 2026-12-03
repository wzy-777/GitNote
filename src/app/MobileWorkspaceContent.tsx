import { useState } from "react";
import { MobileWorkspaceShell } from "@/features/mobile-shell/components/MobileWorkspaceShell";
import { WorkspaceSidebar } from "@/pages/workspace/WorkspaceSidebar";
import { NoteEditor } from "@/features/note/components/NoteEditor";
import { SpaceBrowserPane } from "@/features/space-browser/components/SpaceBrowserPane";
import { getDirectoryPath } from "@/features/file-tree/utils/path";
import { useSessionStore } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";
import type { WorkspaceContentProps } from "@/pages/workspace/WorkspaceLayout";
import type { NoteNavigationTarget } from "@/stores/session.store";

/** 移动单栏壳组装：桌面侧栏与共享编辑器作为插槽注入 MobileWorkspaceShell。 */
export function MobileWorkspaceContent({ repoPath, currentNotePath, editorRef, actions, onSelect, historyRequestPath, setHistoryRequestPath }: WorkspaceContentProps) {
  const [selectionEpoch, setSelectionEpoch] = useState(0);
  const openNote = useSessionStore((s) => s.openNote);
  const browsingSpaceId = useUiStore((s) => s.browsingSpaceId);
  const openMobileEditor = () => {
    useUiStore.getState().closeSpaceBrowser();
    setSelectionEpoch((epoch) => epoch + 1);
  };
  const sidebar = <WorkspaceSidebar repoPath={repoPath} onSelect={(path) => { void onSelect(path); openMobileEditor(); }} onRequestNew={actions.requestNew} onRequestFolder={actions.requestNewFolder} onRequestImport={actions.importFiles} onRequestImportNotes={actions.importNotes} createDir={currentNotePath ? getDirectoryPath(currentNotePath) : ""} onRequestMove={actions.setMoveTarget} onRequestRename={actions.setRenameTarget} onRequestHistory={(path) => { setHistoryRequestPath(path); onSelect(path); }} sidebarWidth={320} />;
  const editor = (
    <div className="relative h-full">
      {/* 浏览同步文件夹时保持编辑器挂载，避免丢失外部写盘触发的重载令牌。 */}
      <div className="h-full" aria-hidden={browsingSpaceId !== null || undefined} inert={browsingSpaceId !== null || undefined}>
        <NoteEditor ref={editorRef} repoPath={repoPath} notePath={currentNotePath} onMove={actions.setMoveTarget} onOpenNote={(path, target?: NoteNavigationTarget) => { void onSelect(path, target); openMobileEditor(); }} createdPath={actions.createdPath} historyRequestPath={historyRequestPath} onHistoryRequestHandled={() => setHistoryRequestPath(null)} focusTitleOnLoad={currentNotePath === actions.createdPath} />
      </div>
      {browsingSpaceId ? (
        <div className="absolute inset-0 z-10 bg-bg-primary">
          <SpaceBrowserPane spaceId={browsingSpaceId} />
        </div>
      ) : null}
    </div>
  );
  return <MobileWorkspaceShell repoPath={repoPath} currentNotePath={currentNotePath} editorRef={editorRef} openEditorSignal={selectionEpoch} sidebar={sidebar} editor={editor} onBackToList={() => { openNote(null); useUiStore.getState().closeSpaceBrowser(); }} />;
}
