/** E2E mock：双链索引、未链接提及扫描与转换（仅覆盖测试所需语义）。 */
import type { NoteWikiDto, UnlinkedMention, UnlinkedMentionRef, UnlinkedMentionsResult, WikiHeading, WikiLinkContext } from "@/api/types";
import { extractTagsFromContent } from "@/features/wiki/utils/tagContent";
import { markWorkspaceDirty, type DirtyTrackedStore } from "./dirty";
import { metaOf, type E2eNoteMap } from "./notes";

export interface WikiStore extends DirtyTrackedStore {
  notes: E2eNoteMap;
}

interface WikiContext {
  store: WikiStore;
}

type WikiHandler = (args: Record<string, unknown>, ctx: WikiContext) => unknown;

function wikiError(message: string) {
  return { code: "WIKI_10001", kind: "Conflict", message, retriable: true };
}

function stem(path: string): string {
  return (path.split("/").at(-1) ?? path).replace(/\.(md|gitnote)$/i, "");
}

function frontmatter(content: string): string | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
  return match?.[1] ?? null;
}

function aliasesOf(content: string, kind: string): string[] {
  if (kind !== "markdown") return [];
  const body = frontmatter(content);
  if (!body) return [];
  const inline = /^aliases:\s*(.+)$/m.exec(body)?.[1]?.trim();
  if (inline) {
    return inline.replace(/^\[|\]$/g, "").split(",").map((item) => item.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  }
  const block = /^aliases:\s*\n((?:\s*-\s*.+\n?)+)/m.exec(body)?.[1] ?? "";
  return block.split("\n").map((line) => line.trim().replace(/^-\s*/, "").replace(/^["']|["']$/g, "")).filter(Boolean);
}

/** 与前端 / Rust 保持同一标签语义：Markdown frontmatter（历史正文回退）、富文本 tag mark。 */
function tagsOf(content: string, kind: string): string[] {
  return extractTagsFromContent(content, kind === "richText" ? "richText" : "markdown");
}

function headingsOf(content: string, kind: string): WikiHeading[] {
  if (kind === "richText") {
    try {
      return richHeadings(JSON.parse(content) as unknown);
    } catch {
      return [];
    }
  }
  const headings: WikiHeading[] = [];
  let inFrontmatter = false;
  let inFence = false;
  content.split("\n").forEach((raw, index) => {
    const line = raw.trim();
    if (index === 0 && line === "---") { inFrontmatter = true; return; }
    if (inFrontmatter) { if (line === "---") inFrontmatter = false; return; }
    if (line.startsWith("```") || line.startsWith("~~~")) { inFence = !inFence; return; }
    if (inFence) return;
    const matched = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (matched) headings.push({ text: (matched[2] ?? "").replace(/[`*_~[\]]/g, ""), level: matched[1]?.length ?? 1, line: index + 1 });
  });
  return headings;
}

function richHeadings(node: unknown): WikiHeading[] {
  const out: WikiHeading[] = [];
  const walk = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    const object = value as { type?: string; attrs?: { level?: number }; content?: unknown[]; text?: string };
    if (object.type === "heading") {
      const text = textOf(object.content ?? []);
      if (text) out.push({ text, level: object.attrs?.level ?? 1, line: out.length + 1 });
    }
    for (const child of object.content ?? []) walk(child);
  };
  walk(node);
  return out;
}

function textOf(content: unknown[]): string {
  return content.map((item) => {
    if (!item || typeof item !== "object") return "";
    const node = item as { type?: string; text?: string; content?: unknown[] };
    return node.type === "text" ? node.text ?? "" : textOf(node.content ?? []);
  }).join("");
}

function plainText(content: string, kind: string): string {
  if (kind !== "richText") return content;
  try {
    const collected: string[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      const object = node as { type?: string; text?: string; content?: unknown[] };
      if (object.type === "text" && object.text) collected.push(object.text);
      for (const child of object.content ?? []) walk(child);
    };
    walk(JSON.parse(content) as unknown);
    return collected.join("\n");
  } catch {
    return "";
  }
}

function linksOf(content: string): { links: string[]; linkContexts: WikiLinkContext[] } {
  const links: string[] = [];
  const linkContexts: WikiLinkContext[] = [];
  content.split("\n").forEach((line, index) => {
    for (const match of line.matchAll(/\[\[([^\]]+)\]\]/g)) {
      const target = (match[1] ?? "").split("|")[0]?.split("#")[0]?.trim() ?? "";
      if (!target) continue;
      if (!links.includes(target)) links.push(target);
      linkContexts.push({ target, line: index + 1, snippet: line.trim() });
    }
  });
  return { links, linkContexts };
}

function noteWiki(path: string, note: { content: string; kind: string }): NoteWikiDto {
  const links = linksOf(plainText(note.content, note.kind));
  return {
    path,
    title: metaOf(path, note).title,
    aliases: aliasesOf(note.content, note.kind),
    tags: tagsOf(note.content, note.kind),
    headings: headingsOf(note.content, note.kind),
    ...links,
  };
}

function targetInfo(store: WikiStore, path: string) {
  const note = store.notes.get(path);
  if (!note) throw wikiError("目标笔记不存在");
  const title = metaOf(path, note).title;
  const terms = [...new Set([title, stem(path), ...aliasesOf(note.content, note.kind)].filter((term) => term.length >= 2))]
    .sort((left, right) => right.length - left.length);
  return { path, title, terms };
}

const PER_SOURCE_LIMIT = 100;

function scanMentions(store: WikiStore, targetPath: string): UnlinkedMentionsResult {
  const target = targetInfo(store, targetPath);
  const items: UnlinkedMention[] = [];
  let truncated = false;
  for (const [sourcePath, note] of store.notes) {
    if (sourcePath === targetPath) continue;
    const sourceItems = scanSourceMentions(sourcePath, note, target.terms, PER_SOURCE_LIMIT + 1);
    if (sourceItems.length > PER_SOURCE_LIMIT) truncated = true;
    items.push(...sourceItems.slice(0, PER_SOURCE_LIMIT));
  }
  return { items, truncated };
}

function scanSourceMentions(
  sourcePath: string,
  note: { content: string; kind: string },
  terms: string[],
  limit: number,
): UnlinkedMention[] {
  const sourceTitle = metaOf(sourcePath, note).title;
  const items: UnlinkedMention[] = [];
  const counts = new Map<string, number>();
  const lines = plainText(note.content, note.kind).split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    if (items.length >= limit) break;
    const line = lines[index] ?? "";
    const visible = line.replace(/\[\[[^\]]+\]\]/g, " ");
    for (const term of terms) {
      const matched = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      for (const _match of visible.matchAll(matched)) {
        if (items.length >= limit) break;
        const key = term.toLowerCase();
        const occurrence = counts.get(key) ?? 0;
        counts.set(key, occurrence + 1);
        items.push({ sourcePath, sourceTitle, term, line: index + 1, snippet: line.trim(), occurrence });
      }
    }
  }
  return items;
}

function occurrenceIndex(content: string, term: string, occurrence: number): number {
  const hay = content.toLowerCase();
  const needle = term.toLowerCase();
  let from = 0;
  let index = -1;
  for (let count = 0; count <= occurrence; count += 1) {
    index = hay.indexOf(needle, from);
    if (index < 0) return -1;
    from = index + needle.length;
  }
  return index;
}

export const wikiCommandHandlers: Record<string, WikiHandler> = {
  wiki_index: (_args, ctx) => [...ctx.store.notes.entries()].map(([path, note]) => noteWiki(path, note)),
  wiki_unlinked_mentions: (args, ctx) => scanMentions(ctx.store, String(args.path ?? "")),
  batch_update_notes: (args, ctx) => {
    const updates = Array.isArray(args.updates) ? args.updates as { path: string; content: string }[] : [];
    for (const update of updates) {
      if (!ctx.store.notes.has(update.path)) throw wikiError("来源笔记不存在");
    }
    for (const update of updates) {
      const note = ctx.store.notes.get(update.path);
      if (!note) continue;
      note.content = update.content;
      markWorkspaceDirty(ctx.store, update.path);
    }
    return null;
  },
  wiki_rewrite_references: (args, ctx) => {
    const oldNames = (Array.isArray(args.oldNames) ? args.oldNames as string[] : [])
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean);
    const newName = String(args.newName ?? "").trim();
    if (oldNames.length === 0 || !newName) return 0;
    let count = 0;
    for (const [path, note] of ctx.store.notes) {
      let hits = 0;
      const next = note.content.replace(/\[\[([^\]\r\n|]+)(\|[^\]\r\n]+)?\]\]/g, (full, target: string, alias?: string) => {
        const [notePart, heading] = target.split("#");
        const clean = (notePart ?? "").trim().replace(/\\+$/, "").trim().toLowerCase();
        if (!oldNames.includes(clean)) return full;
        hits += 1;
        return `[[${newName}${heading !== undefined ? `#${heading}` : ""}${alias ?? ""}]]`;
      });
      if (hits > 0) {
        note.content = next;
        markWorkspaceDirty(ctx.store, path);
        count += hits;
      }
    }
    return count;
  },
  wiki_convert_mentions: (args, ctx) => {
    const targetPath = String(args.targetPath ?? "");
    const target = targetInfo(ctx.store, targetPath);
    const refs = Array.isArray(args.mentions) ? args.mentions as UnlinkedMentionRef[] : [];
    const grouped = new Map<string, UnlinkedMentionRef[]>();
    for (const ref of refs) grouped.set(ref.sourcePath, [...(grouped.get(ref.sourcePath) ?? []), ref]);
    const updates = new Map<string, string>();
    let count = 0;
    for (const [sourcePath, items] of grouped) {
      const note = ctx.store.notes.get(sourcePath);
      if (!note) throw wikiError("来源笔记不存在");
      const ranges = new Map<string, { start: number; end: number }>();
      for (const item of items) {
        const start = occurrenceIndex(note.content, item.term, item.occurrence);
        if (start < 0) throw wikiError("未链接提及已变化，请刷新后重试");
        ranges.set(`${start}:${start + item.term.length}`, { start, end: start + item.term.length });
      }
      let next = note.content;
      for (const range of [...ranges.values()].sort((left, right) => right.start - left.start)) {
        next = `${next.slice(0, range.start)}[[${target.title}]]${next.slice(range.end)}`;
      }
      updates.set(sourcePath, next);
      count += ranges.size;
    }
    for (const [path, content] of updates) {
      const note = ctx.store.notes.get(path);
      if (note) note.content = content;
      markWorkspaceDirty(ctx.store, path);
    }
    return count;
  },
};
