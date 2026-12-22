/** 软渲染前导 frontmatter 检测（与预览 remark-frontmatter 口径对齐）。 */

export interface FrontmatterBlock {
  /** 起始偏移（含可选的 BOM 之后） */
  from: number;
  /** 结束偏移（闭合行连同换行） */
  to: number;
  summary: string;
}

export function detectFrontmatter(doc: string): FrontmatterBlock | null {
  const from = doc.startsWith("\uFEFF") ? 1 : 0;
  const openEnd = doc.indexOf("\n", from);
  if (openEnd < 0) return null;
  const firstLine = doc.slice(from, openEnd).replace(/\r$/, "");
  if (firstLine.trim() !== "---") return null;
  let pos = openEnd + 1;
  const lines: string[] = [];
  while (pos <= doc.length) {
    const newline = doc.indexOf("\n", pos);
    const lineEnd = newline < 0 ? doc.length : newline;
    const raw = doc.slice(pos, lineEnd).replace(/\r$/, "");
    if (raw.trim() === "---") {
      const to = newline < 0 ? doc.length : newline + 1;
      return { from, to, summary: summarizeFrontmatter(lines) };
    }
    lines.push(raw);
    if (newline < 0) break;
    pos = newline + 1;
  }
  return null;
}

function summarizeFrontmatter(lines: string[]): string {
  const parts: string[] = [];
  for (const line of lines) {
    const matched = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!matched) continue;
    const key = matched[1] ?? "";
    if (key !== "title" && key !== "tags" && key !== "aliases") continue;
    const value = (matched[2] ?? "").trim();
    parts.push(`${key}: ${value || "…"}`);
  }
  if (parts.length > 0) return parts.join(" · ");
  const count = lines.filter((line) => line.trim().length > 0).length;
  return count > 0 ? `${count} 项属性` : "空属性";
}
