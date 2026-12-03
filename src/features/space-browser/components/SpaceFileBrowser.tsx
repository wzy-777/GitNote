import { useState } from "react";
import { File, FileText, Folder, X } from "lucide-react";
import type { SpaceEntry, SpaceInfo } from "@/api/types";
import { messageOf } from "@/api";
import { useSpaceEntriesQuery, useSpaceFileQuery } from "@/queries/space.queries";
import { useTranslation } from "@/i18n";

/** 同步文件夹只读浏览：目录列表 + 文本预览，不创建笔记对象。 */
export function SpaceFileBrowser({ space }: { space: SpaceInfo }) {
  const { t } = useTranslation();
  const [currentPath, setCurrentPath] = useState("");
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const entries = useSpaceEntriesQuery(space.spaceId, currentPath);
  const preview = useSpaceFileQuery(space.spaceId, openFile);

  if (!space.spaceId) {
    return <p className="p-4 text-sm text-text-secondary">{t("spaces.selectSyncFolder")}</p>;
  }

  function openEntry(entry: SpaceEntry) {
    setNotice(null);
    if (entry.kind === "dir") {
      setCurrentPath(entry.path);
      setOpenFile(null);
    } else if (entry.isText) {
      setOpenFile(entry.path);
    } else {
      setNotice(t("spaces.previewUnavailable"));
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Breadcrumb path={currentPath} onNavigate={(path) => { setCurrentPath(path); setOpenFile(null); }} />
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-h-0 overflow-y-auto overscroll-contain p-2">
          {entries.isLoading ? <Hint>{t("spaces.loadingEntries")}</Hint> : null}
          {entries.error ? <Hint tone="danger">{t("spaces.entriesFailed", { message: messageOf(entries.error) })}</Hint> : null}
          {entries.data?.length === 0 ? <Hint>{t("spaces.emptyDir")}</Hint> : null}
          {notice ? <Hint tone="warning">{notice}</Hint> : null}
          <ul className="space-y-0.5">
            {entries.data?.map((entry) => (
              <EntryRow key={entry.path} entry={entry} active={openFile === entry.path} onOpen={openEntry} />
            ))}
          </ul>
        </div>
        {openFile ? (
          <div className="flex min-h-0 flex-col border-t border-border lg:border-l lg:border-t-0">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <FileText size={14} className="shrink-0 text-text-tertiary" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-xs font-medium">{openFile}</span>
              <button type="button" onClick={() => setOpenFile(null)} aria-label={t("spaces.closePreview")} className="rounded p-1 text-text-tertiary hover:text-text-primary max-md:min-h-9 max-md:min-w-9">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-3">
              {preview.isLoading ? <Hint>{t("spaces.previewLoading")}</Hint> : null}
              {preview.error ? <Hint tone="danger">{t("spaces.previewFailed", { message: messageOf(preview.error) })}</Hint> : null}
              {preview.data !== undefined ? (
                <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-5 text-text-secondary">{preview.data}</pre>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Breadcrumb({ path, onNavigate }: { path: string; onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const segments = path ? path.split("/") : [];
  return (
    <nav aria-label={t("spaces.syncFolder")} className="flex min-w-0 items-center gap-1 overflow-x-auto border-b border-border px-3 py-2 text-xs text-text-secondary">
      <button type="button" onClick={() => onNavigate("")} className="shrink-0 rounded px-1 py-0.5 hover:text-accent">
        {t("spaces.root")}
      </button>
      {segments.map((segment, index) => (
        <span key={`${segment}-${index}`} className="flex shrink-0 items-center gap-1">
          <span className="text-text-tertiary">/</span>
          <button type="button" onClick={() => onNavigate(segments.slice(0, index + 1).join("/"))} className="rounded px-1 py-0.5 hover:text-accent">
            {segment}
          </button>
        </span>
      ))}
    </nav>
  );
}

function EntryRow({ entry, active, onOpen }: { entry: SpaceEntry; active: boolean; onOpen: (entry: SpaceEntry) => void }) {
  const Icon = entry.kind === "dir" ? Folder : entry.isText ? FileText : File;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(entry)}
        className={`flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors max-md:min-h-10 ${
          active ? "bg-bg-secondary text-accent" : "text-text-secondary hover:bg-bg-secondary/70"
        }`}
      >
        <Icon size={15} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
        {entry.kind === "file" ? <span className="shrink-0 text-[11px] text-text-tertiary">{humanSize(entry.size)}</span> : null}
      </button>
    </li>
  );
}

function Hint({ children, tone = "muted" }: { children: string; tone?: "muted" | "warning" | "danger" }) {
  const color = tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-text-tertiary";
  return <p className={`px-2 py-3 text-xs leading-5 ${color}`}>{children}</p>;
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
