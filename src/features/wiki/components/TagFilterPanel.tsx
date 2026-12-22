import { useState } from "react";
import { useTranslation } from "@/i18n";
import type { NoteWikiDto } from "@/api/types";
import { filterNotesByTagSelection, type TagMatchMode } from "../utils/tagFilter";
import type { TagCloudItem } from "../utils/wiki";
import { TagNoteList } from "./TagIndexRows";

interface TagFilterPanelProps {
  tags: TagCloudItem[];
  notes: NoteWikiDto[];
  updatedAtByPath: Map<string, number>;
  onSelect: (path: string) => void;
}

/** 多标签筛选：AND/OR 与未标记视图。 */
export function TagFilterPanel({ tags, notes, updatedAtByPath, onSelect }: TagFilterPanelProps) {
  const { t } = useTranslation();
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [mode, setMode] = useState<TagMatchMode>("all");
  const [untaggedOnly, setUntaggedOnly] = useState(false);
  const hasSelection = selectedTags.length > 0 || untaggedOnly;

  function toggleTag(tag: string) {
    setUntaggedOnly(false);
    setSelectedTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]);
  }

  function clear() {
    setSelectedTags([]);
    setUntaggedOnly(false);
  }

  const filtered = filterNotesByTagSelection(notes, { tags: selectedTags, mode, untaggedOnly })
    .sort((a, b) => (updatedAtByPath.get(b.path) ?? 0) - (updatedAtByPath.get(a.path) ?? 0) || a.path.localeCompare(b.path));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap gap-1.5 px-3 py-2">
        <button
          type="button"
          aria-pressed={untaggedOnly}
          onClick={() => { setUntaggedOnly((value) => !value); setSelectedTags([]); }}
          className={`min-h-9 rounded-full border px-2.5 text-xs ${untaggedOnly ? "border-accent bg-accent-soft text-accent" : "border-border text-text-secondary"}`}
        >
          {t("wiki.untagged")}
        </button>
        {tags.map((tag) => {
          const active = selectedTags.includes(tag.name);
          return (
            <button
              key={tag.name}
              type="button"
              aria-pressed={active}
              onClick={() => toggleTag(tag.name)}
              className={`min-h-9 rounded-full border px-2.5 text-xs ${active ? "border-accent bg-accent-soft text-accent" : "border-border text-text-secondary"}`}
            >
              #{tag.name} <span className="opacity-70">{tag.count}</span>
            </button>
          );
        })}
      </div>
      {selectedTags.length > 1 ? <MatchModeSwitch mode={mode} onChange={setMode} /> : null}
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5 text-xs text-text-tertiary">
        <span>{hasSelection ? t("wiki.filterResultCount", { count: filtered.length }) : t("wiki.filterMode")}</span>
        {hasSelection ? <button type="button" className="text-accent hover:underline" onClick={clear}>{t("wiki.clearFilters")}</button> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1">
        {hasSelection && filtered.length === 0 ? (
          <p className="p-3 text-sm text-text-tertiary">{t("wiki.noFilterResults")}</p>
        ) : hasSelection ? (
          <TagNoteList notes={filtered} updatedAtByPath={updatedAtByPath} onSelect={onSelect} />
        ) : null}
      </div>
    </div>
  );
}

function MatchModeSwitch({ mode, onChange }: { mode: TagMatchMode; onChange: (mode: TagMatchMode) => void }) {
  const { t } = useTranslation();
  const buttonClass = (active: boolean) =>
    `min-h-8 rounded-md border px-2 ${active ? "border-accent text-accent" : "border-border text-text-secondary"}`;
  return (
    <div className="flex items-center gap-1.5 px-3 pb-2 text-xs">
      <button type="button" onClick={() => onChange("all")} className={buttonClass(mode === "all")}>{t("wiki.tagMatchAll")}</button>
      <button type="button" onClick={() => onChange("any")} className={buttonClass(mode === "any")}>{t("wiki.tagMatchAny")}</button>
    </div>
  );
}
