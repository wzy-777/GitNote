import { Hash } from "lucide-react";
import { useTranslation } from "@/i18n";
import type { NoteWikiDto } from "@/api/types";
import type { TagCloudItem } from "../utils/wiki";

export function TagNoteList({
  notes,
  updatedAtByPath,
  onSelect,
}: {
  notes: NoteWikiDto[];
  updatedAtByPath: Map<string, number>;
  onSelect: (path: string) => void;
}) {
  return (
    <div className="ml-4 border-l border-border pl-2">
      {notes.map((note) => (
        <button
          key={note.path}
          type="button"
          onClick={() => onSelect(note.path)}
          className="flex min-h-11 w-full min-w-0 flex-col items-start justify-center rounded px-2 py-1 text-left text-sm text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary"
        >
          <span className="w-full truncate">{note.title}</span>
          <span className="w-full truncate text-[11px] text-text-tertiary">
            {note.path}{updatedAtByPath.has(note.path) ? ` · ${formatTime(updatedAtByPath.get(note.path) ?? 0)}` : ""}
          </span>
        </button>
      ))}
    </div>
  );
}

export function TagRow({
  tag,
  notes,
  updatedAtByPath,
  expanded,
  focused,
  onToggle,
  onSelect,
}: {
  tag: TagCloudItem;
  notes: NoteWikiDto[];
  updatedAtByPath: Map<string, number>;
  expanded: boolean;
  focused: boolean;
  onToggle: () => void;
  onSelect: (path: string) => void;
}) {
  const trimmed = notes
    .filter((note) => note.tags.includes(tag.name))
    .sort((a, b) => (updatedAtByPath.get(b.path) ?? 0) - (updatedAtByPath.get(a.path) ?? 0) || a.path.localeCompare(b.path));
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-current={focused && expanded ? "true" : undefined}
        className={`flex min-h-11 w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-bg-secondary ${focused ? "bg-accent/10 text-accent" : "text-text-primary"}`}
      >
        <Hash size={13} className="shrink-0 text-text-tertiary" />
        <span className="truncate">{tag.name}</span>
        <span className="ml-auto text-xs text-text-tertiary">{tag.count}</span>
      </button>
      {expanded ? <TagNoteList notes={trimmed} updatedAtByPath={updatedAtByPath} onSelect={onSelect} /> : null}
    </div>
  );
}

export function TagSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  return (
    <label className="shrink-0 border-b border-border px-3 py-2">
      <span className="sr-only">{t("wiki.searchTags")}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t("wiki.searchTags")}
        aria-label={t("wiki.searchTags")}
        className="min-h-9 w-full rounded-md border border-border bg-bg-primary px-2.5 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-accent"
      />
    </label>
  );
}

function formatTime(timestamp: number): string {
  if (!timestamp) return "";
  const millis = timestamp < 1e12 ? timestamp * 1000 : timestamp;
  const date = new Date(millis);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString();
}
