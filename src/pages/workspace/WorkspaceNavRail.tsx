import { lazy, Suspense } from "react";
import { Clock3, Layers, Settings, Star, Tags } from "lucide-react";
import { Tooltip } from "@/components/atoms/Tooltip";
import type { SyncController } from "@/features/sync/hooks/useSync";
import {
  deriveSyncFailure,
  deriveWorkbenchSyncView,
  type SyncOperation,
  type SyncTone,
  type WorkbenchSyncView,
} from "@/features/sync/utils/status";
import { useUiStore } from "@/stores/ui.store";
import { useTranslation } from "@/i18n";

const LazyConflictMergeDialog = lazy(() => import("@/features/sync/components/ConflictMergeDialog").then(({ ConflictMergeDialog }) => ({ default: ConflictMergeDialog })));

interface WorkspaceNavRailProps {
  repoPath: string | null;
  startupSyncing: boolean;
  sync: SyncController;
}

const NAV_ITEMS = [
  { key: "app.recent", icon: Clock3, sidebarTab: "recent" },
  { key: "app.favorites", icon: Star, sidebarTab: "favorites" },
  { key: "wiki.tags", icon: Tags, sidebarTab: "tags" },
] as const;

const SYNC_DOT_COLOR: Record<SyncTone, string> = {
  synced: "bg-success",
  pending: "bg-warning",
  conflict: "bg-danger",
  offline: "bg-text-tertiary",
};
const NAV_BUTTON_CLASS = "group relative grid h-10 w-10 shrink-0 place-items-center rounded-lg text-text-tertiary transition-colors hover:bg-bg-primary/70 hover:text-text-secondary focus-visible:text-text-secondary";
const ACTIVE_BUTTON_CLASS = "bg-bg-primary text-accent shadow-sm";
const SYNC_DOT_CLASS = "absolute -right-1 -top-1 h-2 w-2 rounded-full ring-2 ring-bg-tertiary";

/** 独立于 App Shell 主体的功能导航轨道；工作台按钮兼作同步状态入口。 */
export function WorkspaceNavRail({ repoPath, startupSyncing, sync }: WorkspaceNavRailProps) {
  const { t } = useTranslation();
  return (
    <nav className="workspace-nav-rail flex w-[72px] shrink-0 flex-col items-center gap-1.5 border-r border-border bg-bg-tertiary px-2 pb-3" aria-label={t("app.workspaceNavigation")}>
      <div data-tauri-drag-region className="h-11 w-full shrink-0" aria-hidden="true" />
      <WorkbenchNavButton repoPath={repoPath} startupSyncing={startupSyncing} sync={sync} />
      <NavigationItems />
      <SettingsNavButton />
    </nav>
  );
}

function WorkbenchNavButton({ repoPath, startupSyncing, sync }: WorkspaceNavRailProps) {
  const { locale, t } = useTranslation();
  const sidebarTab = useUiStore((state) => state.sidebarTab);
  const setSidebarTab = useUiStore((state) => state.setSidebarTab);
  const conflictOpen = useUiStore((state) => state.conflictDialogOpen);
  const closeConflictDialog = useUiStore((state) => state.closeConflictDialog);
  const { online, syncNow, isSyncing, status, resolving } = sync;
  const failure = deriveSyncFailure(syncNow.error, locale);
  const noRepoView: WorkbenchSyncView = {
    label: t("sync.noLibrary"),
    tip: t("sync.noLibrary"),
    dotTone: "offline",
    busy: false,
    syncOnClick: false,
    conflict: false,
  };
  const view = repoPath === null
    ? noRepoView
    : deriveWorkbenchSyncView(status, online, resolveSyncOperation(startupSyncing, isSyncing, resolving), failure, locale);
  const active = sidebarTab === "tree";

  function activate() {
    if (view.conflict) {
      if (!view.busy) useUiStore.getState().openConflictDialog();
      return;
    }
    setSidebarTab("tree");
    if (view.syncOnClick) syncNow.mutate();
  }

  return (
    <>
      <Tooltip content={view.tip} placement="right">
        <button
          type="button"
          aria-label={view.label}
          aria-current={active ? "page" : undefined}
          onClick={activate}
          className={`${NAV_BUTTON_CLASS} ${active ? ACTIVE_BUTTON_CLASS : ""}`}
        >
          <span className="relative inline-grid place-items-center">
            <Layers size={18} strokeWidth={active ? 2.3 : 1.9} className={view.busy ? "animate-spin" : ""} />
            <span aria-hidden="true" data-sync-tone={view.dotTone} className={`${SYNC_DOT_CLASS} ${SYNC_DOT_COLOR[view.dotTone]}`} />
          </span>
        </button>
      </Tooltip>
      {conflictOpen ? <Suspense fallback={null}><LazyConflictMergeDialog repoPath={repoPath} open onClose={closeConflictDialog} /></Suspense> : null}
    </>
  );
}

function NavigationItems() {
  const { t } = useTranslation();
  const sidebarTab = useUiStore((state) => state.sidebarTab);
  const setSidebarTab = useUiStore((state) => state.setSidebarTab);
  return (
    <>
      {NAV_ITEMS.map(({ key, icon: Icon, sidebarTab: targetTab }) => {
        const label = t(key);
        const active = sidebarTab === targetTab;
        return (
          <Tooltip key={key} content={label} placement="right">
            <button type="button" aria-label={label} aria-current={active ? "page" : undefined} onClick={() => setSidebarTab(targetTab)} className={`${NAV_BUTTON_CLASS} ${active ? ACTIVE_BUTTON_CLASS : ""}`}>
              <Icon size={18} strokeWidth={active ? 2.3 : 1.9} />
            </button>
          </Tooltip>
        );
      })}
    </>
  );
}

function SettingsNavButton() {
  const { t } = useTranslation();
  return (
    // mt-auto 必须落在 Tooltip 外层 span 上：它才是导航轨的 flex item，
    // 加在按钮上只会被包一层外壳吞掉，系统组不会贴底。
    <Tooltip content={t("settings.title")} placement="right" className="mt-auto">
      <button type="button" aria-label={t("settings.title")} onClick={() => useUiStore.getState().openSettings()} className={NAV_BUTTON_CLASS}>
        <Settings size={18} />
      </button>
    </Tooltip>
  );
}

function resolveSyncOperation(startupSyncing: boolean, isSyncing: boolean, resolving: boolean): SyncOperation {
  if (startupSyncing) return "startup";
  if (isSyncing) return "syncing";
  if (resolving) return "resolving";
  return null;
}
