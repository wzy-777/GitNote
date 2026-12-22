import type { SearchResult } from "@/api/types";
import { extractTagsFromContent } from "@/features/wiki/utils/tagContent";
import { metaOf, type NoteStore } from "./notes";

const MAX_RESULTS = 30;
const MAX_QUERY_CHARS = 100;
const SNIPPET_MAX_CHARS = 80;

export interface E2eSearchFilters {
  kind?: string | undefined;
  directory?: string | undefined;
  tags?: string[] | undefined;
}

/** E2E 搜索 mock：与 Rust 搜索同口径（tag: 语法、类型/目录/标签过滤、标题与正文命中）。 */
export function searchNotes(store: NoteStore, query: string, filters: E2eSearchFilters = {}): SearchResult[] {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length > MAX_QUERY_CHARS) return [];
  const parsed = parseQuery(trimmed);
  const tagFilters = mergeTagFilters(parsed.tags, filters.tags);
  const kindFilter = parseKind(filters.kind);
  const directory = normalizeDirectory(filters.directory);
  const results = [...store.notes.entries()].flatMap(([path, note]) => {
    const kind = note.kind === "richText" ? "richText" : "markdown";
    if (kindFilter && kindFilter !== kind) return [];
    if (directory && !inDirectory(path, directory)) return [];
    const tags = extractTagsFromContent(note.content, kind);
    if (!tagFilters.every((tag) => tags.some((noteTag) => tagMatches(noteTag, tag)))) return [];
    const meta = metaOf(path, note);
    const searchable = searchableContent(note);
    const matched = parsed.text
      ? matchText(path, meta.title, searchable, parsed.text)
      : { snippet: meta.title, line: 1 };
    if (!matched) return [];
    return [{ path, title: meta.title, ...matched, updatedAt: meta.updatedAt, tags }];
  });
  results.sort((a, b) => compareResults(a, b, parsed.text));
  return results.slice(0, MAX_RESULTS);
}

function parseQuery(query: string): { text: string; tags: string[] } {
  const words: string[] = [];
  const tags: string[] = [];
  for (const token of query.split(/\s+/)) {
    if (!token) continue;
    if (token.slice(0, 4).toLowerCase() === "tag:") {
      const tag = normalizeTag(token.slice(4));
      if (tag && !tags.includes(tag)) tags.push(tag);
      continue;
    }
    words.push(token);
  }
  return { text: words.join(" "), tags };
}

function mergeTagFilters(parsed: string[], filters: string[] | undefined): string[] {
  const merged = [...parsed];
  for (const raw of filters ?? []) {
    const tag = normalizeTag(raw);
    if (tag && !merged.includes(tag)) merged.push(tag);
  }
  return merged;
}

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#+/, "").trim().toLocaleLowerCase();
}

function tagMatches(noteTag: string, filter: string): boolean {
  const normalized = noteTag.toLocaleLowerCase();
  return normalized === filter || normalized.startsWith(`${filter}/`);
}

function parseKind(raw: string | undefined): "markdown" | "richText" | null {
  const value = raw?.trim().toLocaleLowerCase().replace(/_/g, "");
  if (value === "markdown" || value === "md") return "markdown";
  if (value === "richtext" || value === "gitnote") return "richText";
  return null;
}

function normalizeDirectory(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function inDirectory(path: string, directory: string): boolean {
  return path === directory || path.startsWith(`${directory}/`);
}

function matchText(
  path: string,
  title: string,
  searchable: { text: string; lineOffset: number },
  text: string,
): { snippet: string; line: number } | null {
  const needle = text.toLocaleLowerCase();
  const { text: content, lineOffset } = searchable;
  const contentIndex = content.toLocaleLowerCase().indexOf(needle);
  const metadataHit = path.toLocaleLowerCase().includes(needle) || title.toLocaleLowerCase().includes(needle);
  if (contentIndex < 0 && !metadataHit) return null;
  if (contentIndex < 0) return { snippet: title, line: 1 };
  const relativeLine = content.slice(0, contentIndex).split("\n").length;
  return { snippet: lineSnippet(content, relativeLine), line: relativeLine + lineOffset };
}

function compareResults(
  a: { title: string; path: string },
  b: { title: string; path: string },
  text: string,
): number {
  const needle = text.toLocaleLowerCase();
  const titleHit = Number(b.title.toLocaleLowerCase().includes(needle)) - Number(a.title.toLocaleLowerCase().includes(needle));
  return titleHit || a.path.localeCompare(b.path);
}

function searchableContent(note: { content: string; kind: string }): { text: string; lineOffset: number } {
  if (note.kind !== "richText") return splitMarkdownFrontmatter(note.content);
  try {
    return { text: collectText(JSON.parse(note.content) as unknown), lineOffset: 0 };
  } catch {
    return { text: note.content, lineOffset: 0 };
  }
}

/** 与 Rust 搜索一致：frontmatter 不参与正文命中，仅把其行数计入结果行号。 */
function splitMarkdownFrontmatter(content: string): { text: string; lineOffset: number } {
  const lines = content.split("\n");
  const firstLine = (lines[0] ?? "").replace(/^\ufeff/, "").replace(/\r$/, "").trim();
  if (firstLine !== "---") return { text: content, lineOffset: 0 };
  for (let index = 1; index < lines.length; index += 1) {
    if ((lines[index] ?? "").replace(/\r$/, "").trim() !== "---") continue;
    const rawBody = lines.slice(index + 1).join("\n");
    const body = rawBody.replace(/^\r?\n/, "");
    return { text: body, lineOffset: index + 1 + (body === rawBody ? 0 : 1) };
  }
  return { text: content, lineOffset: 0 };
}

function collectText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) return value.map(collectText).filter(Boolean).join("\n");
  const record = value as { type?: unknown; text?: unknown; content?: unknown };
  if (record.type === "text" && typeof record.text === "string") return record.text;
  return collectText(record.content);
}

function lineSnippet(content: string, line: number): string {
  const text = (content.split("\n")[line - 1] ?? "").trim();
  return text.length <= SNIPPET_MAX_CHARS ? text : `${text.slice(0, SNIPPET_MAX_CHARS - 1)}…`;
}
