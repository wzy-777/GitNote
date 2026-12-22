/** 富文本转换「内容损失」静态检测的纯函数：转换确认对话框据此逐项列出将丢失的内容。 */

import { frontmatterData, splitMarkdownFrontmatter } from "@/features/wiki/utils/aliases";

export type ConversionLoss = "frontmatter" | "callout" | "footnote" | "wikiLink" | "inlineStyle";

export const CONVERSION_LOSSES: readonly ConversionLoss[] = ["frontmatter", "callout", "footnote", "wikiLink", "inlineStyle"];

/** 原始 HTML 内联样式：`<mark>` / `<font>` 或任意带 style 属性的标签（如 `<span style="color:…">`）。 */
const INLINE_STYLE_RE = /<(?:mark|font)\b|<[a-z][a-z0-9]*\b[^>]*\bstyle\s*=/i;

/** Callout / 标注块：`> [!note]` / `> [!warning] 标题` */
const CALLOUT_RE = /^[ \t]*>\s*\[![A-Za-z]+\][^\n]*$/m;

/** 脚注引用 `[^id]` 或脚注定义 `[^id]: ...` */
const FOOTNOTE_RE = /\[\^[^\]\n]+\]/;

/** 静态检测 Markdown 源码转换为富文本后将丢失的内容种类（按固定顺序返回，供 UI 稳定展示）。
 * 双链已由 wikiLink mark 完整保留，不再列为损失；frontmatter 仅在 tags 之外还有元数据时提示。 */
export function detectConversionLosses(markdown: string): ConversionLoss[] {
  const losses: ConversionLoss[] = [];
  if (hasLostFrontmatter(markdown)) losses.push("frontmatter");
  if (CALLOUT_RE.test(markdown)) losses.push("callout");
  if (FOOTNOTE_RE.test(markdown)) losses.push("footnote");
  if (INLINE_STYLE_RE.test(markdown)) losses.push("inlineStyle");
  return losses;
}

function hasLostFrontmatter(markdown: string): boolean {
  const { frontmatter } = splitMarkdownFrontmatter(markdown);
  if (frontmatter === null) return false;
  const { data, valid } = frontmatterData(frontmatter);
  if (!valid) return frontmatter.trim().length > 0;
  return Object.keys(data).some((key) => key !== "tags");
}
