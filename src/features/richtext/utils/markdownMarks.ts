import { parseWikiLink } from "./wikiLink";

/** markdown-it 内联规则接入的最小结构类型：tiptap-markdown 内部持有 markdown-it 实例，
 *  该包未作为直接依赖暴露类型，故按实际用到的 API 做结构化类型约束。 */

export interface MarkdownToken {
  attrs: [string, string][] | null;
  content: string;
  markup: string;
  info: string;
  attrGet(name: string): string | null;
}

export interface MarkdownInlineState {
  src: string;
  pos: number;
  posMax: number;
  push(type: string, tag: string, nesting: number): MarkdownToken;
}

export type MarkdownInlineRule = (state: MarkdownInlineState, silent: boolean) => boolean;

export type MarkdownRendererRule = (tokens: MarkdownToken[], index: number) => string;

export interface MarkdownItLike {
  inline: { ruler: { before(beforeName: string, ruleName: string, rule: MarkdownInlineRule): void } };
  renderer: { rules: Record<string, MarkdownRendererRule | undefined> };
}

export interface WikiLinkMatch {
  raw: string;
  target: string;
  alias: string | null;
}

/** 匹配 `[[目标]]` / `[[目标|别名]]`；内部不允许换行与方括号（与 Rust wiki_service 扫描一致）。 */
export function matchWikiLink(src: string, pos: number): WikiLinkMatch | null {
  if (src.charCodeAt(pos) !== 0x5b /* [ */ || src.charCodeAt(pos + 1) !== 0x5b) return null;
  const close = src.indexOf("]]", pos + 2);
  if (close === -1) return null;
  const inner = src.slice(pos + 2, close);
  if (inner.length === 0 || /[[\]\n\r]/.test(inner)) return null;
  const { target, alias } = parseWikiLink(inner);
  if (!target) return null;
  return { raw: src.slice(pos, close + 2), target, alias };
}

/** HTML 转义（渲染 token 时替代 markdown-it 默认转义，保证属性与文本安全）。 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** 注册 `[[双链]]` 内联规则：渲染为 `<span data-wiki-target ...>`，由 WikiLink.parseHTML 接收为 mark。 */
export function registerWikiLinkMarkdown(markdownit: MarkdownItLike): void {
  markdownit.inline.ruler.before("emphasis", "gitnote_wiki_link", (state, silent) => {
    const match = matchWikiLink(state.src, state.pos);
    if (!match || state.pos + match.raw.length > state.posMax) return false;
    if (silent) return true;
    const token = state.push("gitnote_wiki_link", "span", 0);
    token.markup = "[[";
    token.content = match.raw;
    token.info = "";
    token.attrs = [["data-wiki-target", match.target]];
    if (match.alias) token.attrs.push(["data-wiki-alias", match.alias]);
    state.pos += match.raw.length;
    return true;
  });
  markdownit.renderer.rules.gitnote_wiki_link = (tokens, index) => {
    const token = tokens[index];
    if (!token) return "";
    const target = escapeHtml(token.attrGet("data-wiki-target") ?? "");
    const alias = token.attrGet("data-wiki-alias");
    const aliasAttr = alias ? ` data-wiki-alias="${escapeHtml(alias)}"` : "";
    return `<span data-wiki-target="${target}"${aliasAttr}>${escapeHtml(token.content)}</span>`;
  };
}
