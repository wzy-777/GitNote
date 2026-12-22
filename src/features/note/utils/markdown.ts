import { parseDocument } from "yaml";
import { frontmatterData, splitMarkdownFrontmatter } from "@/features/wiki/utils/aliases";

/** 从 Markdown 源码中提取标题：取第一个 ATX 标题，否则回退到文件名 */
export function extractTitle(markdown: string, fallback: string): string {
  for (const line of markdown.split("\n")) {
    const match = /^#{1,6}\s+(.+)$/.exec(line.trim());
    if (match?.[1]) return match[1].trim();
  }
  return fallback;
}

/** 提取 [[wiki-link]] 双链（P1-5 预留） */
export function extractWikiLinks(markdown: string): string[] {
  const links: string[] = [];
  for (const match of markdown.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
    if (match[1]) links.push(match[1].trim());
  }
  return links;
}

/** 顶部 frontmatter 块结束后的偏移；没有 frontmatter 时为 0。 */
function frontmatterEnd(markdown: string): number {
  const match = /^(?:\uFEFF)?---(?:\r?\n)[\s\S]*?(?:\r?\n)---[ \t]*(?:\r?\n|$)/.exec(markdown);
  return match ? match[0].length : 0;
}

/** 重命名时若 frontmatter 存在显式 title，同步更新以保持展示标题与入链解析一致。 */
function syncFrontmatterTitle(markdown: string, title: string): string {
  const { frontmatter, body, eol } = splitMarkdownFrontmatter(markdown);
  if (frontmatter === null) return markdown;
  const { data, valid } = frontmatterData(frontmatter);
  if (!valid || !Object.prototype.hasOwnProperty.call(data, "title")) return markdown;
  const doc = parseDocument(frontmatter);
  if (doc.errors.length > 0) return markdown;
  doc.set("title", title);
  const rendered = doc.toString({ lineWidth: 0 }).replace(/\n/g, eol).trimEnd();
  return `---${eol}${rendered}${eol}---${eol}${body}`;
}

/** 返回「光标定位到正文首行标题文字处」的插入点：跳过 frontmatter 与前导空行。 */
export function findTitleCursorIndex(markdown: string): number {
  let start = frontmatterEnd(markdown);
  let rest = markdown.slice(start);
  while (rest.length > 0) {
    const lineEnd = rest.indexOf("\n");
    const line = (lineEnd === -1 ? rest : rest.slice(0, lineEnd)).replace(/\r$/, "");
    if (line.trim().length > 0) return line.startsWith("# ") ? start + 2 : start;
    if (lineEnd === -1) return start;
    start += lineEnd + 1;
    rest = rest.slice(lineEnd + 1);
  }
  return start;
}

/** 仅用输入值替换正文首个一级标题（并同步 frontmatter title）；没有一级标题时在 frontmatter 之后插入 `# 标题`。 */
export function applyMarkdownTitle(markdown: string, title: string): string {
  const synced = syncFrontmatterTitle(markdown, title);
  const eol = synced.includes("\r\n") ? "\r\n" : "\n";
  const offset = frontmatterEnd(synced);
  const head = synced.slice(0, offset);
  const body = synced.slice(offset);
  const lines = body.split("\n");
  const index = lines.findIndex((line) => line.startsWith("# "));
  if (index !== -1) {
    lines[index] = `# ${title}`;
    return `${head}${lines.join("\n")}`;
  }
  if (!title) return synced;
  const prefix = head ? (head.endsWith("\n") ? head : `${head}${eol}`) : "";
  return `${prefix}# ${title}${eol}${eol}${body.replace(/^(?:\r?\n)+/, "")}`;
}
