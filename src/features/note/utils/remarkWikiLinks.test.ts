import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import { remarkWikiLinks } from "./remarkWikiLinks";

interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
}

function transform(markdown: string): MdNode {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkWikiLinks);
  const tree = processor.parse(markdown);
  processor.runSync(tree);
  return tree as unknown as MdNode;
}

function links(tree: MdNode): MdNode[] {
  const out: MdNode[] = [];
  const walk = (node: MdNode) => {
    if (node.type === "link") out.push(node);
    node.children?.forEach(walk);
  };
  walk(tree);
  return out;
}

function texts(tree: MdNode): string[] {
  const out: string[] = [];
  const walk = (node: MdNode) => {
    if (node.type === "text" && node.value) out.push(node.value);
    node.children?.forEach(walk);
  };
  walk(tree);
  return out;
}

describe("remarkWikiLinks", () => {
  it("把 [[目标]] 与 [[目标|别名]] 转成 wiki: 链接", () => {
    const tree = transform("见 [[项目计划]] 与 [[Note#标题|显示]]");
    const result = links(tree);
    expect(result).toHaveLength(2);
    expect(result[0]?.url).toBe("wiki:%E9%A1%B9%E7%9B%AE%E8%AE%A1%E5%88%92");
    expect(result[0]?.children?.[0]?.value).toBe("项目计划");
    expect(result[1]?.url).toBe(`wiki:${encodeURIComponent("Note#标题")}`);
    expect(result[1]?.children?.[0]?.value).toBe("显示");
  });

  it("不转换代码块、行内代码、已有链接与 ![[嵌入]]", () => {
    const md = "`[[Inline]]`\n\n```\n[[Fenced]]\n```\n\n[文档](https://x) ![[嵌入]] [[真实]]";
    const tree = transform(md);
    const wikiLinks = links(tree).filter((link) => link.url?.startsWith("wiki:"));
    expect(wikiLinks).toHaveLength(1);
    expect(wikiLinks[0]?.children?.[0]?.value).toBe("真实");
    expect(texts(tree).join("")).toContain("![[嵌入]]");
  });

  it("表格转义竖线 [[目标\\|显示]] 可解析", () => {
    const tree = transform("| 列 |\n| --- |\n| [[Note\\|显示]] |");
    const result = links(tree);
    expect(result).toHaveLength(1);
    expect(result[0]?.children?.[0]?.value).toBe("显示");
  });
});
