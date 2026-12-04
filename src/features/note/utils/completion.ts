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

export function buildCompletions(notes: NoteWikiDto[], context: CompletionContextInfo) {
  const query = context.query.toLocaleLowerCase();
  return wikiCompletions(notes, context).filter((item) => item.label.toLocaleLowerCase().includes(query));
}

function wikiCompletions(notes: NoteWikiDto[], context: CompletionContextInfo) {
  if (context.wikiNote !== undefined) {
    const note = findNote(notes, context.wikiNote);
    return (note?.headings ?? []).map((heading) => ({
      label: heading.text,
      detail: note?.path ?? "",
      type: "text",
      apply: `${heading.text}]]`,
    }));
  }
  return notes.map((note) => ({ label: note.title, detail: note.path, type: "text", apply: `${note.title}]]` }));
}

function findNote(notes: NoteWikiDto[], raw: string): NoteWikiDto | undefined {
  const needle = raw.trim().toLocaleLowerCase();
  return notes.find((note) => note.title.toLocaleLowerCase() === needle)
    ?? notes.find((note) => (note.aliases ?? []).some((alias) => alias.toLocaleLowerCase() === needle))
    ?? notes.find((note) => (note.path.split("/").at(-1) ?? "").replace(/\.(md|gitnote)$/i, "").toLocaleLowerCase() === needle);
}
