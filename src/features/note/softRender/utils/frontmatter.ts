import { parse } from "yaml";

/** 软渲染前导 frontmatter 检测（与预览 remark-frontmatter 口径对齐）。 */

export interface FrontmatterBlock {
  /** 起始偏移（含可选的 BOM 之后） */
  from: number;
  /** 结束偏移（闭合行末尾，不含换行，避免吞掉紧随的源码空行） */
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
      const to = newline < 0 ? doc.length : newline;
      return { from, to, summary: summarizeFrontmatter(lines) };
    }
    lines.push(raw);
    if (newline < 0) break;
    pos = newline + 1;
  }
  return null;
}

const SUMMARY_KEYS = ["title", "tags", "aliases"] as const;

function summarizeFrontmatter(lines: string[]): string {
  const data = parseFrontmatterObject(lines.join("\n"));
  const parts = data
    ? SUMMARY_KEYS
      .filter((key) => Object.prototype.hasOwnProperty.call(data, key))
      .map((key) => `${key}: ${formatSummaryValue(data[key])}`)
    : summarizeByLine(lines);
  if (parts.length > 0) return parts.join(" · ");
  const count = lines.filter((line) => line.trim().length > 0).length;
  return count > 0 ? `${count} 项属性` : "空属性";
}

/** 解析 YAML 映射；非法 YAML 返回 null，交给逐行兜底。 */
function parseFrontmatterObject(yaml: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = parse(yaml);
    if (parsed === null) return {};
    return typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** 块状列表（`tags:\n  - a`）与内联写法（`tags: [a]`）统一展示为 `[a, b]`。 */
function formatSummaryValue(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.filter((item): item is string | number | boolean =>
      typeof item === "string" || typeof item === "number" || typeof item === "boolean");
    return items.length === 0 ? "[]" : `[${items.map((item) => String(item).trim()).filter(Boolean).join(", ")}]`;
  }
  if (typeof value === "string") return value.trim() || "…";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "…";
}

function summarizeByLine(lines: string[]): string[] {
  const parts: string[] = [];
  for (const line of lines) {
    const matched = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!matched) continue;
    const key = matched[1] ?? "";
    if (!(SUMMARY_KEYS as readonly string[]).includes(key)) continue;
    const value = (matched[2] ?? "").trim();
    parts.push(`${key}: ${value || "…"}`);
  }
  return parts;
}
