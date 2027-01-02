import { useState } from "react";
import { MobileWorkspaceShell } from "@/features/mobile-shell/components/MobileWorkspaceShell";
import { WorkspaceSidebar } from "@/pages/workspace/WorkspaceSidebar";
import { NoteEditor } from "@/features/note/components/NoteEditor";
import { SpaceFileViewer } from "@/features/space-browser/components/SpaceFileViewer";
import { getDirectoryPath } from "@/features/file-tree/utils/path";
import { useSessionStore } from "@/stores/session.store";
import { useUiStore } from "@/stores/ui.store";
import type { WorkspaceContentProps } from "@/pages/workspace/WorkspaceLayout";
import type { NoteNavigationTarget } from "@/stores/session.store";

/** 移动单栏壳组装：桌面侧栏与共享编辑器作为插槽注入 MobileWorkspaceShell。 */
export function MobileWorkspaceContent({ repoPath, currentNotePath, editorRef, actions, onSelect }: WorkspaceContentProps) {
  const [selectionEpoch, setSelectionEpoch] = useState(0);
  const openNote = useSessionStore((s) => s.openNote);
  const browsingSpaceId = useUiStore((s) => s.browsingSpaceId);
  const browsingFilePath = useUiStore((s) => s.browsingFilePath);
  const openMobileEditor = () => {
    useUiStore.getState().closeSpaceBrowser();
    setSelectionEpoch((epoch) => epoch + 1);
  };
  const sidebar = <WorkspaceSidebar repoPath={repoPath} onSelect={(path) => { void onSelect(path); openMobileEditor(); }} onRequestNew={actions.requestNew} onRequestFolder={actions.requestNewFolder} onRequestImport={actions.importFiles} onRequestImportNotes={actions.importNotes} createDir={currentNotePath ? getDirectoryPath(currentNotePath) : ""} onRequestMove={actions.setMoveTarget} onRequestRename={actions.setRenameTarget} sidebarWidth={320} />;
  const editor = (
    <div className="relative h-full">
      {/* 打开同步文件夹文件时保持编辑器挂载，避免丢失外部写盘触发的重载令牌。 */}
      <div className="h-full" aria-hidden={browsingSpaceId !== null || undefined} inert={browsingSpaceId !== null || undefined}>
        <NoteEditor ref={editorRef} repoPath={repoPath} notePath={currentNotePath} onMove={actions.setMoveTarget} onOpenNote={(path, target?: NoteNavigationTarget) => { void onSelect(path, target); openMobileEditor(); }} onOpenTag={(tag) => { useUiStore.getState().openTagIndex(tag); openNote(null); useUiStore.getState().closeSpaceBrowser(); }} createdPath={actions.createdPath} focusTitleOnLoad={currentNotePath === actions.createdPath} />
      </div>
      {browsingSpaceId && browsingFilePath ? (
        <div className="absolute inset-0 z-10 bg-bg-primary">
          <SpaceFileViewer spaceId={browsingSpaceId} />
        </div>
      ) : null}
    </div>
  );
  // 同步文件夹文件详情返回时只关闭文件，回到左侧文件树；其它情况回到笔记列表。
  const handleBackToList = () => {
    const ui = useUiStore.getState();
    if (ui.browsingSpaceId !== null && ui.browsingFilePath !== null) {
      ui.closeSpaceFile();
      return;
    }
    openNote(null);
    ui.closeSpaceBrowser();
  };
  return <MobileWorkspaceShell repoPath={repoPath} currentNotePath={currentNotePath} editorRef={editorRef} openEditorSignal={selectionEpoch} sidebar={sidebar} editor={editor} onBackToList={handleBackToList} />;
}
