import type { NoteKind } from "@/api/types";
import { readMarkdownTags, removeTagFromContent, writeMarkdownTags } from "./tagContent";
import { replaceInlineTag } from "./tagSyntax";
import { splitMarkdownFrontmatter } from "./aliases";

export function normalizeTagKey(value: string): string {
  return value.trim().replace(/^#+/, "").trim().toLocaleLowerCase();
}

/** 重命名/合并标签：Markdown 改 frontmatter 或 legacy 行内；富文本改 tag mark 属性与可见文本。 */
export function renameTagInContent(content: string, kind: NoteKind, from: string, to: string): string {
  const source = normalizeTagKey(from);
  const target = normalizeTagKey(to);
  if (!source || !target || source === target) return content;
  if (kind === "markdown") return renameMarkdownTag(content, source, target);
  return renameRichTextTag(content, source, target);
}

function renameMarkdownTag(content: string, source: string, target: string): string {
  const state = readMarkdownTags(content);
  if (!state.tags.includes(source)) return content;
  if (state.canonical) {
    const nextTags = [...new Set(state.tags.map((tag) => (tag === source ? target : tag)))];
    return writeMarkdownTags(content, nextTags);
  }
  const { body } = splitMarkdownFrontmatter(content);
  const prefix = content.slice(0, content.length - body.length);
  return prefix + replaceInlineTag(body, source, target).value;
}

function renameRichTextTag(content: string, source: string, target: string): string {
  try {
    const doc = JSON.parse(content) as RichDoc;
    let changed = false;
    const next = renameTagNodes(doc.content ?? [], source, target, () => { changed = true; });
    return changed ? JSON.stringify({ ...doc, content: next }) : content;
  } catch {
    return content;
  }
}

function renameTagNodes(nodes: RichNode[], source: string, target: string, markChanged: () => void): RichNode[] {
  return nodes.map((node) => {
    if (node.type === "text" && typeof node.text === "string") {
      const marks = node.marks ?? [];
      const matching = marks.filter((mark) => mark.type === "tag" && normalizeTagKey(String(mark.attrs?.tag ?? "")) === source);
      if (matching.length === 0) return node;
      markChanged();
      const nextMarks = marks.map((mark) =>
        mark.type === "tag" && normalizeTagKey(String(mark.attrs?.tag ?? "")) === source
          ? { ...mark, attrs: { ...(mark.attrs ?? {}), tag: target } }
          : mark,
      );
      const replaced = replaceInlineTag(node.text, source, target);
      const nextText = replaced.count > 0 ? replaced.value : `#${target}`;
      return { ...node, text: nextText, marks: nextMarks };
    }
    if (!node.content) return node;
    return { ...node, content: renameTagNodes(node.content, source, target, markChanged) };
  });
}

/** 删除标签：Markdown 改 frontmatter 或删除 legacy 行内 #tag；富文本移除 tag mark 与文本。 */
export function deleteTagInContent(content: string, kind: NoteKind, tag: string): string {
  const target = normalizeTagKey(tag);
  if (!target) return content;
  if (kind === "richText") return removeTagFromContent(content, target, "richText");
  const state = readMarkdownTags(content);
  if (!state.tags.includes(target)) return content;
  if (state.canonical) return writeMarkdownTags(content, state.tags.filter((item) => item !== target));
  const { body } = splitMarkdownFrontmatter(content);
  const prefix = content.slice(0, content.length - body.length);
  return prefix + replaceInlineTag(body, target, "").value;
}

interface RichDoc {
  type?: string;
  content?: RichNode[];
}

interface RichMark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface RichNode {
  type?: string;
  text?: string;
  content?: RichNode[];
  marks?: RichMark[];
}
