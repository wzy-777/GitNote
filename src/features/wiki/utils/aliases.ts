import { parse, parseDocument } from "yaml";

interface MarkdownParts {
  frontmatter: string | null;
  body: string;
  eol: "\n" | "\r\n";
}

/** 拆分 Markdown frontmatter 与正文；支持 BOM、闭合行尾空白与 CRLF。 */
export function splitMarkdownFrontmatter(markdown: string): MarkdownParts {
  const opening = /^(?:\uFEFF)?---(\r\n|\n)/.exec(markdown);
  if (!opening) return { frontmatter: null, body: markdown, eol: detectEol(markdown) };
  const eol: "\n" | "\r\n" = opening[1] === "\r\n" ? "\r\n" : "\n";
  const contentStart = opening[0].length;
  let lineStart = contentStart;
  while (lineStart <= markdown.length) {
    const lineEnd = markdown.indexOf(eol, lineStart);
    const line = lineEnd === -1 ? markdown.slice(lineStart) : markdown.slice(lineStart, lineEnd);
    if (line.trim() === "---") {
      const body = lineEnd === -1 ? "" : markdown.slice(lineEnd + eol.length);
      return { frontmatter: markdown.slice(contentStart, lineStart), body, eol };
    }
    if (lineEnd === -1) break;
    lineStart = lineEnd + eol.length;
  }
  return { frontmatter: null, body: markdown, eol };
}

function detectEol(markdown: string): "\n" | "\r\n" {
  return markdown.includes("\r\n") ? "\r\n" : "\n";
}

/** 解析 frontmatter YAML；供 aliases / tags 等元数据复用。 */
export function frontmatterData(frontmatter: string | null): { data: Record<string, unknown>; valid: boolean } {
  if (frontmatter === null || !frontmatter.trim()) return { data: {}, valid: true };
  try {
    const parsed = parse(frontmatter);
    if (parsed === null) return { data: {}, valid: true };
    return typeof parsed === "object" && !Array.isArray(parsed)
      ? { data: parsed as Record<string, unknown>, valid: true }
      : { data: {}, valid: false };
  } catch {
    return { data: {}, valid: false };
  }
}

/** 从 Markdown frontmatter 读取 aliases（支持字符串数组与单个字符串）。 */
export function parseMarkdownAliases(markdown: string): string[] {
  const value = frontmatterData(splitMarkdownFrontmatter(markdown).frontmatter).data.aliases;
  const values = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return values
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 写入标准 aliases frontmatter；保留注释/其它字段；非法 YAML 保持原文不变。 */
export function writeMarkdownAliases(markdown: string, aliases: string[]): string {
  const { frontmatter, body, eol } = splitMarkdownFrontmatter(markdown);
  const data = frontmatterData(frontmatter);
  if (frontmatter !== null && !data.valid) return markdown;
  const doc = parseDocument(frontmatter ?? "");
  if (doc.errors.length > 0) return markdown;
  if (doc.contents === null) doc.contents = doc.createNode({}) as unknown as typeof doc.contents;
  const normalized = [...new Set(aliases.map((alias) => alias.trim()).filter(Boolean))];
  if (normalized.length > 0) doc.set("aliases", normalized);
  else doc.delete("aliases");
  const rendered = doc.toString({ lineWidth: 0 }).replace(/\n/g, eol).trim();
  if (!rendered) return body.replace(/^(?:\r?\n)/, "");
  return `---${eol}${rendered}${eol}---${eol}${eol}${body.replace(/^(?:\r?\n)/, "")}`;
}

export function addMarkdownAlias(markdown: string, alias: string): string {
  return writeMarkdownAliases(markdown, [...parseMarkdownAliases(markdown), alias]);
}

export function removeMarkdownAlias(markdown: string, alias: string): string {
  return writeMarkdownAliases(markdown, parseMarkdownAliases(markdown).filter((item) => item !== alias));
}
