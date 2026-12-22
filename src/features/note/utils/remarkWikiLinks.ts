import type { Root } from "mdast";
import { parseWikiTarget, WIKI_PROTOCOL } from "@/features/wiki/utils/wiki";

interface MdNode {
  type: string;
  value?: string;
  url?: string;
  title?: string | null;
  children?: MdNode[];
}

const SKIP_TYPES = new Set([
  "code",
  "inlineCode",
  "yaml",
  "toml",
  "link",
  "linkReference",
  "definition",
  "image",
  "imageReference",
  "html",
  "math",
  "inlineMath",
]);

const WIKI_RE = /\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g;

/** remark 插件：把正文 text 节点中的 [[双链]] 转成 wiki: 链接；代码/公式/frontmatter/既有链接不参与。 */
export function remarkWikiLinks() {
  return (tree: Root): void => {
    const root = tree as unknown as MdNode;
    if (root.children) root.children = rewriteChildren(root.children);
  };
}

function rewriteChildren(children: MdNode[]): MdNode[] {
  return children.flatMap((node) => {
    if (SKIP_TYPES.has(node.type)) return [node];
    if (node.type === "text" && typeof node.value === "string") return splitText(node.value);
    if (node.children) return [{ ...node, children: rewriteChildren(node.children) }];
    return [node];
  });
}

function splitText(value: string): MdNode[] {
  const out: MdNode[] = [];
  const regex = new RegExp(WIKI_RE.source, WIKI_RE.flags);
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(value)) !== null) {
    const start = match.index;
    // 保留 Obsidian 式嵌入 ![[...]] 原样（当前不提供嵌入渲染）。
    if (start > 0 && value[start - 1] === "!") continue;
    const parsed = parseWikiTarget((match[1] ?? "").trim());
    out.push({ type: "text", value: value.slice(last, start) });
    if (parsed.name) {
      const label = (match[2] ?? "").trim() || parsed.name;
      const hrefTarget = parsed.heading ? `${parsed.name}#${parsed.heading}` : parsed.name;
      out.push({
        type: "link",
        url: `${WIKI_PROTOCOL}${encodeURIComponent(hrefTarget)}`,
        title: null,
        children: [{ type: "text", value: label }],
      });
    } else {
      out.push({ type: "text", value: match[0] });
    }
    last = start + match[0].length;
  }
  if (last === 0) return [{ type: "text", value }];
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out.filter((node) => node.type !== "text" || (node.value ?? "").length > 0);
}
