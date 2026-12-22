import type { NoteKind } from "@/api/types";
import { frontmatterData, parseMarkdownAliases, splitMarkdownFrontmatter } from "./aliases";

export interface RenameRefInput {
  oldPath: string;
  draft: string;
  kind: NoteKind;
  newPath: string;
  newTitle: string;
  /** 仅改文件名（不改标题/H1）时，新引用统一指向新文件名 stem。 */
  preferStem?: boolean;
}

export interface RenameRefPlan {
  oldNames: string[];
  newName: string;
}

/** 重命名笔记时计算应改写的旧名称集合与新名称：覆盖旧文件名、frontmatter title/aliases 与富文本 H1。 */
export function computeRenameRefs(input: RenameRefInput): RenameRefPlan {
  const oldStem = stemOf(input.oldPath);
  const newStem = stemOf(input.newPath);
  const oldNames = [oldStem];
  let markdownHasTitle = false;
  if (input.kind === "markdown") {
    const { frontmatter } = splitMarkdownFrontmatter(input.draft);
    const { data } = frontmatterData(frontmatter);
    if (typeof data.title === "string" && data.title.trim()) {
      markdownHasTitle = true;
      oldNames.push(data.title);
    }
    oldNames.push(...parseMarkdownAliases(input.draft));
  } else {
    const heading = firstHeadingText(input.draft);
    if (heading) oldNames.push(heading);
  }
  const desired = input.preferStem
    ? newStem
    : input.kind === "markdown" && !markdownHasTitle
      ? newStem
      : safeName(input.newTitle, newStem);
  const newName = desired || newStem;
  const seen = new Set<string>([newName.toLocaleLowerCase()]);
  const filtered: string[] = [];
  for (const name of oldNames) {
    const trimmed = name.trim();
    const key = trimmed.toLocaleLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    filtered.push(trimmed);
  }
  return { oldNames: filtered, newName };
}

const INVALID_NAME_CHARS = ["#", "|", "[", "]", "\r", "\n"];

function safeName(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed || INVALID_NAME_CHARS.some((ch) => trimmed.includes(ch))) return fallback;
  return trimmed;
}

/** 仅目录移动（文件名/标题不变）：只改写带目录的路径双链，名称类链接继续按文件名解析。 */
export function computeMoveRefs(oldPath: string, newPath: string): RenameRefPlan {
  const oldKey = pathKey(oldPath);
  const newKey = pathKey(newPath);
  if (!oldKey || !newKey || oldKey.toLocaleLowerCase() === newKey.toLocaleLowerCase()) {
    return { oldNames: [], newName: "" };
  }
  return { oldNames: [oldKey, oldPath.replace(/\\/g, "/")], newName: newKey };
}

function pathKey(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\.(md|gitnote)$/i, "");
}

function stemOf(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  return base.replace(/\.(md|gitnote)$/i, "");
}

function firstHeadingText(json: string): string | null {
  try {
    const value = JSON.parse(json) as { content?: Array<{ type?: string; attrs?: { level?: number }; content?: Array<{ type?: string; text?: string }> }> };
    const headings = (value.content ?? []).filter((node) => node?.type === "heading");
    const chosen = headings.find((node) => node.attrs?.level === 1) ?? headings[0];
    const text = (chosen?.content ?? []).map((node) => (node?.type === "text" ? node.text ?? "" : "")).join("").trim();
    return text || null;
  } catch {
    return null;
  }
}
