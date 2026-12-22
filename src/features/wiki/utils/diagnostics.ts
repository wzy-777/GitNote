import type { NoteWikiDto } from "@/api/types";
import { buildWikiNameIndex, resolveWikiTargetByIndex } from "./wiki";

export interface UnresolvedRef {
  sourcePath: string;
  sourceTitle: string;
  target: string;
  line: number;
  snippet: string;
}

export interface DuplicateTitle {
  title: string;
  paths: string[];
}

export interface WikiDiagnostics {
  unresolved: UnresolvedRef[];
  duplicateTitles: DuplicateTitle[];
  orphans: Array<{ path: string; title: string }>;
}

/** 全库链接健康：未解析双链、重复标题、孤立笔记（只读聚合，不写仓库）。 */
export function diagnoseWiki(notes: NoteWikiDto[]): WikiDiagnostics {
  const index = buildWikiNameIndex(notes);
  const unresolved: UnresolvedRef[] = [];
  const linkedPaths = new Set<string>();
  for (const note of notes) {
    const contexts = note.linkContexts ?? [];
    const indexed = new Set(contexts.map((context) => context.target));
    const extra = note.links
      .filter((target) => !indexed.has(target))
      .map((target) => ({ target, line: 1, snippet: "" }));
    const seen = new Set<string>();
    for (const context of [...contexts, ...extra]) {
      const resolved = resolveWikiTargetByIndex(index, context.target);
      if (resolved) {
        linkedPaths.add(resolved);
        if (resolved !== note.path) linkedPaths.add(note.path);
        continue;
      }
      const key = `${context.target}:${context.line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unresolved.push({
        sourcePath: note.path,
        sourceTitle: note.title,
        target: context.target,
        line: context.line,
        snippet: context.snippet ?? "",
      });
    }
  }
  const byTitle = new Map<string, NoteWikiDto[]>();
  for (const note of notes) {
    const key = note.title.trim().toLocaleLowerCase();
    if (!key) continue;
    byTitle.set(key, [...(byTitle.get(key) ?? []), note]);
  }
  const duplicateTitles = [...byTitle.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([, items]) => ({ title: items[0]?.title ?? "", paths: items.map((item) => item.path) }));
  const orphans = notes
    .filter((note) => !linkedPaths.has(note.path) && (note.linkContexts ?? note.links).length === 0)
    .map((note) => ({ path: note.path, title: note.title }));
  return { unresolved, duplicateTitles, orphans };
}
