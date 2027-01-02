import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { ChevronRight, RefreshCw, X } from "lucide-react";
import { messageOf } from "@/api";
import type { SpaceEntry } from "@/api/types";
import { useSpaceEntriesQuery, useSpaceListQuery } from "@/queries/space.queries";
import { useUiStore } from "@/stores/ui.store";
import { useTranslation } from "@/i18n";
import { clearExplorerScroll, getExplorerScroll, setExplorerScroll } from "../utils/explorerScroll";
import { SpaceFolderIcon } from "./SpaceFileIcon";
import { SpaceTreeNodes } from "./SpaceTreeNodes";

const ROOT_KEY = "";

/** 工作台侧边栏的同步文件夹资源管理器（VS Code 风格）：左边文件树，点击文件在右侧打开。 */
export function SpaceExplorer({ spaceId }: { spaceId: string }) {
  const { t } = useTranslation();
  const { data: spaces = [], isLoading } = useSpaceListQuery();
  const space = spaces.find((item) => item.id === spaceId || item.spaceId === spaceId) ?? null;
  if (!space?.spaceId) {
    return (
      <p className="p-4 text-xs leading-5 text-text-tertiary">
        {isLoading ? t("common.loading") : t("spaces.browserUnavailable")}
      </p>
    );
  }
  return <ExplorerTree spaceId={space.spaceId} spaceName={space.name} />;
}

function ExplorerTree({ spaceId, spaceName }: { spaceId: string; spaceName: string }) {
  const close = useUiStore((state) => state.closeSpaceBrowser);
  const openFile = useUiStore((state) => state.openSpaceFile);
  const activeFilePath = useUiStore((state) => state.browsingFilePath);
  const expandedPaths = useUiStore((state) => state.spaceExpandedDirs[spaceId]);
  const toggleSpaceExplorerDir = useUiStore((state) => state.toggleSpaceExplorerDir);
  const expanded = useMemo(() => new Set(expandedPaths ?? [ROOT_KEY]), [expandedPaths]);
  const root = useSpaceEntriesQuery(spaceId, ROOT_KEY);
  const navRef = useRef<HTMLElement | null>(null);
  const rootOpen = expanded.has(ROOT_KEY);
  useExplorerScroll(spaceId, navRef, Boolean(root.data), rootOpen);
  const toggle = (path: string) => toggleSpaceExplorerDir(spaceId, path);
  const selectFile = (entry: SpaceEntry) => openFile(entry.path);
  const exit = () => {
    clearExplorerScroll(spaceId);
    close();
  };

  return (
    <div className="space-explorer flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <ExplorerHeader spaceName={spaceName} open={rootOpen} onToggle={() => toggle(ROOT_KEY)} onExit={exit} />
      {rootOpen ? (
        <nav
          ref={navRef}
          aria-label={spaceName}
          onScroll={(event) => setExplorerScroll(spaceId, event.currentTarget.scrollTop)}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1"
        >
          <RootEntries
            spaceId={spaceId}
            loading={root.isLoading}
            error={root.error}
            entries={root.data}
            expanded={expanded}
            activeFilePath={activeFilePath}
            onRetry={() => void root.refetch()}
            onToggle={toggle}
            onSelectFile={selectFile}
          />
        </nav>
      ) : null}
    </div>
  );
}

/** 从文件详情返回文件树时恢复滚动位置；非打开文件导致的卸载（退出 / 切换空间）清理缓存。 */
function useExplorerScroll(spaceId: string, navRef: RefObject<HTMLElement | null>, ready: boolean, open: boolean) {
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !ready || !open || !navRef.current) return;
    restored.current = true;
    navRef.current.scrollTop = getExplorerScroll(spaceId);
  }, [navRef, open, ready, spaceId]);

  useEffect(() => () => {
    if (useUiStore.getState().browsingFilePath === null) clearExplorerScroll(spaceId);
  }, [spaceId]);
}

function ExplorerHeader({ spaceName, open, onToggle, onExit }: { spaceName: string; open: boolean; onToggle: () => void; onExit: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-7 min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-1 text-left transition-colors hover:bg-bg-tertiary max-md:min-h-11"
      >
        <ChevronRight
          size={14}
          strokeWidth={1.8}
          className={`shrink-0 text-text-tertiary transition-transform duration-100 ${open ? "rotate-90" : ""}`}
          aria-hidden="true"
        />
        <SpaceFolderIcon open={open} />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-text-primary">{spaceName}</span>
      </button>
      <button
        type="button"
        onClick={onExit}
        aria-label={t("spaces.exitBrowser")}
        title={t("spaces.exitBrowser")}
        className="grid h-7 w-7 shrink-0 place-items-center rounded text-text-tertiary transition-colors hover:bg-bg-tertiary hover:text-text-primary max-md:h-11 max-md:w-11"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

interface RootEntriesProps {
  spaceId: string;
  loading: boolean;
  error: unknown;
  entries: SpaceEntry[] | undefined;
  expanded: Set<string>;
  activeFilePath: string | null;
  onRetry: () => void;
  onToggle: (path: string) => void;
  onSelectFile: (entry: SpaceEntry) => void;
}

function RootEntries({ spaceId, loading, error, entries, expanded, activeFilePath, onRetry, onToggle, onSelectFile }: RootEntriesProps) {
  const { t } = useTranslation();
  if (loading) return <ExplorerHint>{t("spaces.loadingEntries")}</ExplorerHint>;
  if (error) {
    return (
      <ExplorerHint tone="danger">
        <span>{t("spaces.entriesFailed", { message: messageOf(error) })}</span>
        <button type="button" onClick={onRetry} className="ml-1 inline-flex items-center gap-0.5 text-accent hover:underline">
          <RefreshCw size={11} aria-hidden="true" />
          {t("common.retry")}
        </button>
      </ExplorerHint>
    );
  }
  if (!entries || entries.length === 0) return <ExplorerHint>{t("spaces.emptyDir")}</ExplorerHint>;
  return (
    <SpaceTreeNodes
      entries={entries}
      spaceId={spaceId}
      depth={0}
      expanded={expanded}
      activeFilePath={activeFilePath}
      onToggle={onToggle}
      onSelectFile={onSelectFile}
    />
  );
}

function ExplorerHint({ tone = "muted", children }: { tone?: "muted" | "danger"; children: ReactNode }) {
  const color = tone === "danger" ? "text-danger" : "text-text-tertiary";
  return <p className={`px-3 py-2 text-xs leading-5 ${color}`}>{children}</p>;
}
