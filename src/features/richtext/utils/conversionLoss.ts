/** 富文本转换「内容损失」静态检测的纯函数：转换确认对话框据此逐项列出将丢失的内容。 */

export type ConversionLoss = "frontmatter" | "callout" | "footnote" | "wikiLink" | "inlineStyle";

export const CONVERSION_LOSSES: readonly ConversionLoss[] = ["frontmatter", "callout", "footnote", "wikiLink", "inlineStyle"];

/** 原始 HTML 内联样式：`<mark>` / `<font>` 或任意带 style 属性的标签（如 `<span style="color:…">`）。
 * 富文本只认自有 `rt-*` class，转换后这些字体 / 字号 / 颜色 / 高亮不会被带入。
 * 注意 `<b>` / `<i>` 不带 style 时由 Markdown 解析为粗体 / 斜体，不算损失，故不列入。 */
const INLINE_STYLE_RE = /<(?:mark|font)\b|<[a-z][a-z0-9]*\b[^>]*\bstyle\s*=/i;

/** YAML frontmatter 块（文件头 --- ... ---） */
const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

/** Callout / 标注块：`> [!note]` / `> [!warning] 标题` */
const CALLOUT_RE = /^[ \t]*>\s*\[![A-Za-z]+\][^\n]*$/m;

/** 脚注引用 `[^id]` 或脚注定义 `[^id]: ...` */
const FOOTNOTE_RE = /\[\^[^\]\n]+\]/;

/** 双链 `[[目标]]` / `[[目标|别名]]`（与 Rust wiki_service 的扫描约定一致） */
const WIKI_LINK_RE = /\[\[[^\]\n]+\]\]/;

/** 静态检测 Markdown 源码转换为富文本后将丢失的内容种类（按固定顺序返回，供 UI 稳定展示）。 */
export function detectConversionLosses(markdown: string): ConversionLoss[] {
  const losses: ConversionLoss[] = [];
  if (FRONTMATTER_RE.test(markdown)) losses.push("frontmatter");
  if (CALLOUT_RE.test(markdown)) losses.push("callout");
  if (FOOTNOTE_RE.test(markdown)) losses.push("footnote");
  if (WIKI_LINK_RE.test(markdown)) losses.push("wikiLink");
  if (INLINE_STYLE_RE.test(markdown)) losses.push("inlineStyle");
  return losses;
}
