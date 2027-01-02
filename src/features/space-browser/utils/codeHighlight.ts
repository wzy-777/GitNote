import type { Root, RootContent } from "hast";
import type { createLowlight } from "lowlight";

/** 单次最多展示的行数：与提交 diff 预览同口径，避免大文本一次挂载过多 DOM。 */
export const MAX_VIEW_LINES = 4000;
/** 单行最多展示的字符数：压缩后的单行大文件不做百万级 token 渲染。 */
export const MAX_LINE_CHARS = 4000;
/** 单次最多展示的总字符预算：高亮与渲染规模随预算有界，而不是随 2 MiB 文件增长。 */
export const MAX_VIEW_CHARS = 200_000;

/** 高亮后的单个文本片段；className 为 highlight.js 的 `hljs-*` 语义类。 */
export interface HighlightToken {
  text: string;
  className: string | null;
}

export type HighlightLine = HighlightToken[];

export interface CappedSource {
  text: string;
  truncated: boolean;
}

type Lowlight = ReturnType<typeof createLowlight>;

let lowlightPromise: Promise<Lowlight> | null = null;

function loadLowlight(): Promise<Lowlight> {
  lowlightPromise ??= import("lowlight").then(({ createLowlight, common }) => createLowlight(common));
  return lowlightPromise;
}

/** 统一换行符，避免 CRLF 在逐行渲染时残留 `\\r` 产生额外断行。 */
export function normalizeLineEndings(source: string): string {
  return source.replace(/\r\n?/g, "\n");
}

/**
 * 在纯文本 / 语法高亮之前先按行数、单行长度与总字符预算裁剪源码：
 * 高亮开销与 DOM 规模只见裁剪后的文本，不会因 2 MiB 文件或压缩单行卡死主线程。
 */
export function capSource(source: string): CappedSource {
  const lines = normalizeLineEndings(source).split("\n");
  let truncated = lines.length > MAX_VIEW_LINES;
  const kept = lines.slice(0, MAX_VIEW_LINES).map((line) => {
    if (line.length <= MAX_LINE_CHARS) return line;
    truncated = true;
    return `${line.slice(0, MAX_LINE_CHARS)}…`;
  });
  let text = kept.join("\n");
  if (text.length > MAX_VIEW_CHARS) {
    text = text.slice(0, MAX_VIEW_CHARS);
    truncated = true;
  }
  return { text, truncated };
}

/** 纯文本按行切分；空行保留为空数组，保证行号与源码一致。 */
export function plainLines(source: string): HighlightLine[] {
  return normalizeLineEndings(source).split("\n").map((line) => (line ? [{ text: line, className: null }] : []));
}

function classNameOf(value: unknown): string {
  if (Array.isArray(value)) return value.join(" ");
  return typeof value === "string" ? value : "";
}

/** 把 lowlight 的 hast 树按换行拆成逐行 token，供带行号的只读代码视图渲染。 */
export function hastToLines(root: Root): HighlightLine[] {
  const lines: HighlightLine[] = [[]];
  const pushText = (text: string, className: string | null) => {
    text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      const current = lines[lines.length - 1];
      if (part && current) current.push({ text: part, className });
    });
  };
  const visit = (node: RootContent, className: string | null) => {
    if (node.type === "text") {
      pushText(node.value, className);
      return;
    }
    if (node.type !== "element") return;
    const own = classNameOf(node.properties?.className);
    const next = [className, own].filter(Boolean).join(" ") || null;
    node.children.forEach((child) => visit(child, next));
  };
  root.children.forEach((child) => visit(child, null));
  return lines;
}

/** 使用 lowlight 高亮源码并拆行；未指定语言 / 语言不受支持 / 解析失败时回退纯文本。 */
export async function highlightSource(source: string, language: string | null): Promise<HighlightLine[]> {
  const normalized = normalizeLineEndings(source);
  if (!language) return plainLines(normalized);
  try {
    const lowlight = await loadLowlight();
    if (!lowlight.listLanguages().includes(language)) return plainLines(normalized);
    const tree = lowlight.highlight(language, normalized);
    if (tree.children.length === 0) return plainLines(normalized);
    return hastToLines(tree);
  } catch {
    return plainLines(normalized);
  }
}
