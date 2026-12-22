import type { NoteWikiDto } from "@/api/types";

export type TagMatchMode = "all" | "any";

export interface TagFilterSelection {
  tags: string[];
  mode: TagMatchMode;
  untaggedOnly: boolean;
}

/** 多标签筛选：全部满足 / 任一满足；未标记模式只看没有任何标签的笔记。 */
export function filterNotesByTagSelection(notes: NoteWikiDto[], selection: TagFilterSelection): NoteWikiDto[] {
  if (selection.untaggedOnly) return notes.filter((note) => note.tags.length === 0);
  const selected = selection.tags.filter(Boolean);
  if (selected.length === 0) return notes;
  return notes.filter((note) => {
    const matched = selected.map((tag) => note.tags.includes(tag));
    return selection.mode === "all" ? matched.every(Boolean) : matched.some(Boolean);
  });
}
