/** E2E mock：笔记读写与目录树（note_tree / wiki 索引）的内存实现，写入即登记待提交变更。 */
import { markWorkspaceDirty, type DirtyTrackedStore } from "./dirty";

export type E2eNoteMap = Map<string, { content: string; kind: string }>;

/** 笔记命令依赖「笔记表 + 待提交记账」，与 backend 的完整 mock store 解耦。 */
export interface NoteStore extends DirtyTrackedStore {
  notes: E2eNoteMap;
  moveNoteDelayMs: number;
}

interface NoteCommandContext {
  store: NoteStore;
}

type NoteCommandHandler = (args: Record<string, unknown>, ctx: NoteCommandContext) => unknown;

function noteError(message: string): { code: string; kind: string; message: string; retriable: boolean } {
  return { code: "NOTE_1001", kind: "Note", message, retriable: false };
}

export function needNote(map: E2eNoteMap, path: string) {
  const note = map.get(path);
  if (!note) throw noteError(`note not found: ${path}`);
  return note;
}

function titleOf(content: string, fallback: string): string {
  if (!content.startsWith("---\n") && !content.startsWith("---\r\n")) return fallback;
  for (const line of content.split("\n").slice(1)) {
    if (line.trimEnd() === "---") break;
    const match = /^title:\s*(.+)$/.exec(line);
    if (!match) continue;
    const value = (match[1] ?? "").trim();
    return value.replace(/^["']|["']$/g, "") || fallback;
  }
  return fallback;
}

function fileName(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

function displayName(path: string): string {
  return fileName(path).replace(/\.(md|gitnote)$/i, "");
}

export function metaOf(path: string, note: { content: string; kind: string }) {
  return { path, kind: note.kind, title: titleOf(note.content, displayName(path)), updatedAt: Math.floor(Date.now() / 1000) };
}

function readNoteContent(path: string, note: { content: string; kind: string }) {
  return { path, kind: note.kind, content: note.content };
}

function writeNoteContent(note: { content: string; kind: string }, content: string): void {
  note.content = content;
}

interface E2eTreeNode {
  name: string;
  path: string;
  nodeType: "file" | "dir";
  children: E2eTreeNode[];
}

function treeOf(notes: E2eNoteMap): E2eTreeNode {
  const root: E2eTreeNode = { name: "", path: "", nodeType: "dir", children: [] };
  for (const path of notes.keys()) {
    const segments = path.split("/");
    let folder = root.children;
    segments.forEach((segment, index) => {
      const isFile = index === segments.length - 1;
      const existing = folder.find((item) => item.name === segment);
      if (existing) { folder = existing.children; return; }
      const node: E2eTreeNode = isFile
        ? { name: segment, path, nodeType: "file", children: [] }
        : { name: segment, path: segments.slice(0, index + 1).join("/"), nodeType: "dir", children: [] };
      folder.push(node);
      folder = node.children;
    });
  }
  return root;
}

export const noteCommandHandlers: Record<string, NoteCommandHandler> = {
  list_notes: (_args, ctx) => [...ctx.store.notes.entries()].map(([path, note]) => metaOf(path, note)),
  read_note: (args, ctx) => {
    const path = String(args.path ?? "");
    return readNoteContent(path, needNote(ctx.store.notes, path));
  },
  update_note: (args, ctx) => {
    const path = String(args.path ?? "");
    writeNoteContent(needNote(ctx.store.notes, path), String(args.content ?? ""));
    markWorkspaceDirty(ctx.store, path);
    return null;
  },
  move_note: async (args, ctx) => {
    const from = String(args.from ?? "");
    const to = String(args.to ?? "");
    const note = needNote(ctx.store.notes, from);
    if (from === to) return null;
    if (ctx.store.notes.has(to)) throw noteError(`note already exists: ${to}`);
    ctx.store.notes.delete(from);
    ctx.store.notes.set(to, note);
    markWorkspaceDirty(ctx.store, from, "deleted");
    markWorkspaceDirty(ctx.store, to, "added");
    if (ctx.store.moveNoteDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, ctx.store.moveNoteDelayMs));
    }
    return null;
  },
  delete_note: (args, ctx) => {
    const path = String(args.path ?? "");
    needNote(ctx.store.notes, path);
    ctx.store.notes.delete(path);
    markWorkspaceDirty(ctx.store, path, "deleted");
    return null;
  },
  delete_folder: (args, ctx) => {
    const dir = String(args.path ?? "");
    let removed = 0;
    for (const path of [...ctx.store.notes.keys()]) {
      if (path === dir || path.startsWith(`${dir}/`)) {
        ctx.store.notes.delete(path);
        markWorkspaceDirty(ctx.store, path, "deleted");
        removed += 1;
      }
    }
    if (removed === 0) throw noteError(`folder not found: ${dir}`);
    return null;
  },
  create_note: (args, ctx) => {
    const path = String(args.path ?? "");
    const kind = String(args.kind ?? "markdown") as "markdown" | "richText";
    const hasContent = args.content !== null && args.content !== undefined;
    const content = hasContent
      ? String(args.content)
      : kind === "markdown"
        ? "---\ntags: []\n---\n\n# 未命名\n"
        : "";
    ctx.store.notes.set(path, { content, kind });
    markWorkspaceDirty(ctx.store, path, "added");
    return metaOf(path, { content, kind });
  },
  note_tree: (_args, ctx) => treeOf(ctx.store.notes),
};
