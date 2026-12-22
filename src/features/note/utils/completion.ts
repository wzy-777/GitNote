import type { EditorState } from "@codemirror/state";
import type { NoteWikiDto } from "@/api/types";

export type CompletionKind = "wiki";

export interface CompletionContextInfo {
  kind: CompletionKind;
  query: string;
  from: number;
  /** `[[笔记#` 场景下的目标笔记名；普通双链为空。 */
  wikiNote?: string;
}

export interface WikiCompletion {
  label: string;
  detail: string;
  type: "text";
  apply: string;
}

interface Candidate extends WikiCompletion {
  searchable: string;
}

/** 判断光标前是否正在输入 [[双链]]。标签补全已移除：标签只能由编辑页「标签」窗口添加。 */
export function getCompletionContext(state: EditorState, pos = state.selection.main.head): CompletionContextInfo | null {
  const currentLine = state.doc.lineAt(pos);
  const line = currentLine.text.slice(0, pos - currentLine.from);
  const wikiStart = line.lastIndexOf("[[");
  if (wikiStart < 0 || line.slice(wikiStart + 2).includes("]")) return null;
  const raw = line.slice(wikiStart + 2);
  const hash = raw.indexOf("#");
  if (hash >= 0) {
    const query = raw.slice(hash + 1);
    return { kind: "wiki", query, from: pos - query.length, wikiNote: raw.slice(0, hash).trim() };
  }
  return { kind: "wiki", query: raw, from: pos - raw.length };
}

export function buildCompletions(
  notes: NoteWikiDto[],
  context: CompletionContextInfo,
  currentPath: string | null = null,
): WikiCompletion[] {
  const query = context.query.toLocaleLowerCase();
  return wikiCompletions(notes, context, currentPath)
    .filter((item) => item.searchable.includes(query))
    .map(({ searchable: _searchable, ...item }) => item);
}

function wikiCompletions(notes: NoteWikiDto[], context: CompletionContextInfo, currentPath: string | null): Candidate[] {
  if (context.wikiNote !== undefined) {
    const note = findNote(notes, context.wikiNote, currentPath);
    return (note?.headings ?? []).map((heading) => ({
      label: heading.text,
      detail: note?.path ?? "",
      type: "text",
      apply: `${heading.text}]]`,
      searchable: heading.text.toLocaleLowerCase(),
    }));
  }
  const titleCounts = new Map<string, number>();
  for (const note of notes) {
    const key = note.title.toLocaleLowerCase();
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }
  return notes
    .filter((note) => note.path !== currentPath)
    .map((note) => {
      const stem = basenameStem(note.path);
      const titleKey = note.title.toLocaleLowerCase();
      const duplicate = (titleCounts.get(titleKey) ?? 0) > 1 || /[#|[\]]/.test(note.title);
      const target = duplicate ? stripNoteExt(note.path) : note.title;
      const aliases = note.aliases ?? [];
      const detail = aliases.length > 0 ? `${note.path} · ${aliases.join(", ")}` : note.path;
      const searchable = [note.title, note.path, stem, ...aliases].join("\n").toLocaleLowerCase();
      return { label: note.title, detail, type: "text" as const, apply: `${target}]]`, searchable };
    });
}

function findNote(notes: NoteWikiDto[], raw: string, currentPath: string | null): NoteWikiDto | undefined {
  const needle = raw.trim().replace(/\\+$/, "").toLocaleLowerCase();
  const candidates = notes.filter((note) => note.path !== currentPath);
  if (needle.includes("/") || /\.(md|gitnote)$/i.test(needle)) {
    const key = stripNoteExt(needle);
    const byPath = candidates.find((note) => {
      const noteKey = stripNoteExt(note.path).toLocaleLowerCase();
      return noteKey === key || noteKey.endsWith(`/${key}`);
    });
    if (byPath) return byPath;
  }
  return candidates.find((note) => note.title.toLocaleLowerCase() === needle)
    ?? candidates.find((note) => (note.aliases ?? []).some((alias) => alias.toLocaleLowerCase() === needle))
    ?? candidates.find((note) => basenameStem(note.path).toLocaleLowerCase() === needle);
}

function stripNoteExt(path: string): string {
  return path.replace(/\\/g, "/").replace(/\.(md|gitnote)$/i, "");
}

function basenameStem(path: string): string {
  const normalized = stripNoteExt(path);
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}
