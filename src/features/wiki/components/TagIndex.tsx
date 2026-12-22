import { useMemo, useState } from "react";
import { ArrowLeft, ListFilter, Settings2 } from "lucide-react";
import { useTranslation } from "@/i18n";
import { useWikiIndexQuery } from "@/queries/wiki.queries";
import { useNoteListQuery } from "@/queries/note.queries";
import { messageOf } from "@/api";
import { useUiStore } from "@/stores/ui.store";
import type { NoteWikiDto } from "@/api/types";
import { buildTagCloud, filterTagCloud, type TagCloudItem } from "../utils/wiki";
import { TagRow, TagSearch } from "./TagIndexRows";
import { TagFilterPanel } from "./TagFilterPanel";
import { TagManagerDialog } from "./TagManagerDialog";

interface TagIndexProps {
  repoPath: string | null;
  onSelect: (path: string) => void;
}

const EMPTY_NOTES: NoteWikiDto[] = [];

/** 侧边栏标签索引：标签云 + 搜索/展开定位 + 多标签筛选与全局治理入口（P1-5）。 */
export function TagIndex({ repoPath, onSelect }: TagIndexProps) {
  const { t } = useTranslation();
  const { data: notes = EMPTY_NOTES, isLoading, isError, error, refetch } = useWikiIndexQuery(repoPath, { refetchOnMount: "always" });
  const { data: noteMetas = [] } = useNoteListQuery(repoPath);
  const focusedTag = useUiStore((s) => s.focusedTag);
  const setFocusedTag = useUiStore((s) => s.setFocusedTag);
  const selection = useTagIndexSelection(focusedTag, setFocusedTag);
  const [managerOpen, setManagerOpen] = useState(false);
  const allTags = buildTagCloud(notes);
  const tags = filterTagCloud(allTags, selection.query);
  const updatedAtByPath = useMemo(() => new Map(noteMetas.map((note) => [note.path, note.updatedAt])), [noteMetas]);

  if (isLoading) return <div className="p-4 text-sm text-text-secondary">{t("common.loading")}</div>;
  if (isError) return <TagIndexError message={messageOf(error)} onRefresh={() => void refetch()} />;
  if (allTags.length === 0) return <div className="p-4 text-sm text-text-secondary">{t("wiki.noTags")}</div>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TagIndexToolbar filterMode={selection.filterMode} onToggleFilter={selection.toggleFilterMode} onManage={() => setManagerOpen(true)} />
      <TagSearch value={selection.query} onChange={selection.setQuery} />
      <TagIndexContent
        filterMode={selection.filterMode}
        tags={tags}
        notes={notes}
        updatedAtByPath={updatedAtByPath}
        selection={selection}
        focusedTag={focusedTag}
        onSelect={onSelect}
      />
      {managerOpen ? <TagManagerDialog open repoPath={repoPath} onClose={() => setManagerOpen(false)} /> : null}
    </div>
  );
}

interface TagIndexSelection {
  query: string;
  setQuery: (value: string) => void;
  selected: string | null;
  filterMode: boolean;
  toggleFilterMode: () => void;
  toggleTag: (name: string) => void;
}

/** 标签索引本地选择态：focusedTag 从外部变化时同步展开对应标签并退出筛选。 */
function useTagIndexSelection(focusedTag: string | null, setFocusedTag: (tag: string | null) => void): TagIndexSelection {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(focusedTag);
  const [prevFocused, setPrevFocused] = useState<string | null>(focusedTag);
  const [filterMode, setFilterMode] = useState(false);
  if (focusedTag !== prevFocused) {
    setPrevFocused(focusedTag);
    if (focusedTag) {
      setSelected(focusedTag);
      setFilterMode(false);
    }
  }

  function toggleTag(name: string) {
    const next = selected === name ? null : name;
    setSelected(next);
    setFocusedTag(next);
  }

  return { query, setQuery, selected, filterMode, toggleFilterMode: () => setFilterMode((value) => !value), toggleTag };
}

function TagIndexToolbar({ filterMode, onToggleFilter, onManage }: { filterMode: boolean; onToggleFilter: () => void; onManage: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2">
      <span className="text-xs font-medium uppercase tracking-wide text-text-tertiary">{t("wiki.tags")}</span>
      <button type="button" aria-label={t("wiki.manageTags")} title={t("wiki.manageTags")} onClick={onManage} className="ml-auto grid min-h-9 min-w-9 place-items-center rounded-md text-text-secondary hover:bg-bg-tertiary hover:text-text-primary">
        <Settings2 size={14} aria-hidden="true" />
      </button>
      <button type="button" aria-pressed={filterMode} onClick={onToggleFilter} className={`inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-xs ${filterMode ? "bg-accent-soft text-accent" : "text-text-secondary hover:bg-bg-tertiary"}`}>
        {filterMode ? <ArrowLeft size={13} aria-hidden="true" /> : <ListFilter size={13} aria-hidden="true" />}
        {filterMode ? t("wiki.filterModeExit") : t("wiki.filterMode")}
      </button>
    </div>
  );
}

function TagIndexError({ message, onRefresh }: { message: string; onRefresh: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2 p-4 text-sm text-text-secondary">
      <p className="text-danger">{t("wiki.tagIndexFailed", { message })}</p>
      <button type="button" className="rounded-md border border-border px-2 py-1 text-xs text-accent" onClick={onRefresh}>{t("wiki.refresh")}</button>
    </div>
  );
}

interface TagIndexContentProps {
  filterMode: boolean;
  tags: TagCloudItem[];
  notes: NoteWikiDto[];
  updatedAtByPath: Map<string, number>;
  selection: TagIndexSelection;
  focusedTag: string | null;
  onSelect: (path: string) => void;
}

function TagIndexContent({ filterMode, tags, notes, updatedAtByPath, selection, focusedTag, onSelect }: TagIndexContentProps) {
  const { t } = useTranslation();
  if (filterMode) {
    return <TagFilterPanel tags={tags} notes={notes} updatedAtByPath={updatedAtByPath} onSelect={onSelect} />;
  }
  if (tags.length === 0) return <p className="p-4 text-sm text-text-tertiary">{t("wiki.tagSearchEmpty")}</p>;
  return (
    <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label={t("wiki.tags")}>
      {tags.map((tag) => (
        <TagRow
          key={tag.name}
          tag={tag}
          notes={notes}
          updatedAtByPath={updatedAtByPath}
          expanded={selection.selected === tag.name}
          focused={focusedTag === tag.name}
          onToggle={() => selection.toggleTag(tag.name)}
          onSelect={onSelect}
        />
      ))}
    </nav>
  );
}
