import type { NoteKind } from "@/api/types";
import { stringify } from "yaml";
import { frontmatterData, splitMarkdownFrontmatter } from "./aliases";

/** Markdown 标签元数据：tags 为 frontmatter 权威值；无 tags 字段时回退正文行内 #tag（旧数据）。 */
export interface MarkdownTagState {
  tags: string[];
  canonical: boolean;
}

/** 从输入中解析标签：去掉 `#`，按空白 / 逗号拆分，去重并小写归一化。 */
export function parseTagInput(value: string): string[] {
  return [...new Set(value
    .split(/[\s,，#]+/u)
    .map(normalizeTag)
    .filter(Boolean))];
}

/** 读取 Markdown 标签：frontmatter 存在 tags 字段时以它为准，否则回退旧版正文 #tag。 */
export function readMarkdownTags(markdown: string): MarkdownTagState {
  const { data, valid } = frontmatterData(splitMarkdownFrontmatter(markdown).frontmatter);
  if (valid && Object.prototype.hasOwnProperty.call(data, "tags")) {
    return { tags: normalizeTagValues(data.tags), canonical: true };
  }
  return { tags: [...extractInlineTags(markdown)], canonical: false };
}

/** 写入 Markdown 标签到 frontmatter；空列表也保留 `tags: []`，避免回退到正文行内标签。 */
export function writeMarkdownTags(markdown: string, tags: string[]): string {
  const { frontmatter, body, eol } = splitMarkdownFrontmatter(markdown);
  const { data, valid } = frontmatterData(frontmatter);
  if (frontmatter !== null && !valid) return markdown;
  // 保留原有非字符串项（如未加引号的年份），避免一次标签编辑静默删除用户数据。
  const existing = Array.isArray(data.tags) ? data.tags : [];
  const preserved = existing.filter((item) => item !== null && typeof item !== "string");
  data.tags = [...preserved, ...normalizeTagValues(tags)];
  const yaml = stringify(data).replace(/\n/g, eol).trimEnd();
  return `---${eol}${yaml}${eol}---${eol}${eol}${body.replace(/^(?:\r?\n)/, "")}`;
}

/** 从 Markdown 或富文本 JSON 中提取标签（仅权威来源）。 */
export function extractTagsFromContent(content: string, kind: NoteKind): string[] {
  return kind === "markdown" ? readMarkdownTags(content).tags : extractTagsFromRichText(content);
}

/** 在笔记中加入标签：Markdown 写 frontmatter，富文本追加带 tag mark 的段落。 */
export function appendTagToContent(content: string, tag: string, kind: NoteKind): string {
  const normalized = normalizeTag(tag);
  if (!normalized) return content;
  if (kind === "richText") return appendTagToRichText(content, normalized);
  const state = readMarkdownTags(content);
  if (state.tags.includes(normalized)) return content;
  return writeMarkdownTags(content, [...state.tags, normalized]);
}

/** 从笔记中移除标签；没有匹配时保持内容不变。 */
export function removeTagFromContent(content: string, tag: string, kind: NoteKind): string {
  const normalized = normalizeTag(tag);
  if (!normalized) return content;
  if (kind === "richText") return removeTagFromRichText(content, normalized);
  const state = readMarkdownTags(content);
  if (!state.tags.includes(normalized)) return content;
  return writeMarkdownTags(content, state.tags.filter((item) => item !== normalized));
}

/** 旧版正文行内 #tag 提取：仅用于无 frontmatter tags 字段的历史笔记。 */
function extractInlineTags(value: string): Set<string> {
  const matches = value.matchAll(/(?:^|[\s，。、；])#([^\s#，。、；]+)/gu);
  return new Set([...matches].map((match) => normalizeTag(match[1] ?? "")).filter(Boolean));
}

function normalizeTag(value: string): string {
  return value.trim().replace(/^#+/, "").toLocaleLowerCase();
}

function normalizeTagValues(value: unknown): string[] {
  const values = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value.split(/[\s,，#]+/u)
      : [];
  return [...new Set(values.map(normalizeTag).filter(Boolean))];
}

function appendTagToRichText(content: string, tag: string): string {
  let doc: RichTextDoc;
  if (content.trim().length === 0) {
    // 新建富文本笔记草稿为空串：先补合法文档骨架，否则加标签会静默失败。
    doc = { type: "doc", content: [] };
  } else {
    try {
      doc = JSON.parse(content) as RichTextDoc;
    } catch {
      return content;
    }
  }
  const nodes = doc.content ?? [];
  if (richTextHasTag(nodes, tag)) return content;
  return JSON.stringify({
    ...doc,
    content: [
      ...nodes,
      {
        type: "paragraph",
        content: [{ type: "text", text: `#${tag}`, marks: [{ type: "tag", attrs: { tag } }] }],
      },
    ],
  });
}

/** 移除富文本中所有 tag mark 文本；导出 Markdown 时标签只保留在 frontmatter。 */
export function stripTagTextFromRichText(content: string): string {
  try {
    const doc = JSON.parse(content) as RichTextDoc;
    return JSON.stringify({ ...doc, content: stripTagTextNodes(doc.content ?? []) });
  } catch {
    return content;
  }
}

function stripTagTextNodes(nodes: RichTextNode[]): RichTextNode[] {
  return nodes.flatMap((node): RichTextNode[] => {
    if (node.type === "text" && (node.marks ?? []).some((mark) => mark.type === "tag")) return [];
    if (!node.content) return [node];
    return [{ ...node, content: stripTagTextNodes(node.content) }];
  }).filter((node) => node.type !== "paragraph" || (node.content?.length ?? 0) > 0);
}

function extractTagsFromRichText(content: string): string[] {
  try {
    const doc = JSON.parse(content) as RichTextDoc;
    const tags = new Set<string>();
    collectMarkedTags(doc.content ?? [], tags);
    return [...tags];
  } catch {
    return [];
  }
}

function collectMarkedTags(nodes: RichTextNode[], tags: Set<string>): void {
  for (const node of nodes) {
    if (node.type === "text" && typeof node.text === "string") {
      for (const mark of node.marks ?? []) {
        if (mark.type !== "tag") continue;
        const tag = normalizeTag(String(mark.attrs?.tag ?? ""));
        if (tag) tags.add(tag);
      }
      continue;
    }
    if (node.content) collectMarkedTags(node.content, tags);
  }
}

function richTextHasTag(nodes: RichTextNode[], tag: string): boolean {
  return nodes.some((node) =>
    node.type === "text" ? hasTagMark(node, tag) : richTextHasTag(node.content ?? [], tag),
  );
}

function hasTagMark(node: RichTextNode, tag: string): boolean {
  return (node.marks ?? []).some((mark) => mark.type === "tag" && normalizeTag(String(mark.attrs?.tag ?? "")) === tag);
}

function removeTagFromRichText(content: string, tag: string): string {
  try {
    const doc = JSON.parse(content) as RichTextDoc;
    return JSON.stringify({ ...doc, content: removeTagNodes(doc.content ?? [], tag) });
  } catch {
    return content;
  }
}

function removeTagNodes(nodes: RichTextNode[], tag: string): RichTextNode[] {
  return nodes.flatMap((node): RichTextNode[] => {
    if (node.type === "text" && typeof node.text === "string" && hasTagMark(node, tag)) {
      const next = stripTag(node.text, tag, "giu");
      if (next.trim().length === 0) return [];
      const nextNode: RichTextNode = { ...node, text: next };
      const marks = withoutTagMark(node.marks, tag);
      if (marks) nextNode.marks = marks;
      else delete nextNode.marks;
      return [nextNode];
    }
    if (!node.content) return [node];
    return [{ ...node, content: removeTagNodes(node.content, tag) }];
  }).filter((node) => node.type !== "paragraph" || (node.content?.length ?? 0) > 0);
}

function withoutTagMark(marks: RichTextMark[] | undefined, tag: string): RichTextMark[] | undefined {
  const next = (marks ?? []).filter((mark) => !(mark.type === "tag" && normalizeTag(String(mark.attrs?.tag ?? "")) === tag));
  return next.length > 0 ? next : undefined;
}

function stripTag(text: string, tag: string, flags: string): string {
  return text.replace(tagPattern(tag, flags), (_match, boundary: string) => (/^[ \t]$/.test(boundary) ? "" : boundary));
}

function tagPattern(tag: string, flags: string): RegExp {
  return new RegExp(`(^|[\\s，。、；])[\\t ]*#${escapeRegExp(tag)}(?=$|[\\s，。、；])`, flags);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface RichTextDoc {
  type?: string;
  content?: RichTextNode[];
}

interface RichTextMark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface RichTextNode {
  type?: string;
  text?: string;
  content?: RichTextNode[];
  marks?: RichTextMark[];
}
