import { describe, expect, it } from "vitest";
import { detectConversionLosses } from "./conversionLoss";

describe("detectConversionLosses", () => {
  it("普通正文不报告任何损失", () => {
    expect(detectConversionLosses("# 标题\n\n正文段落，无任何特殊语法。")).toEqual([]);
  });

  it("检测 frontmatter 块", () => {
    const losses = detectConversionLosses("---\ntitle: 测试\ntags: [a]\n---\n# 标题");
    expect(losses).toContain("frontmatter");
    expect(losses).not.toContain("callout");
  });

  it("正文中的 --- 分隔线不算 frontmatter", () => {
    expect(detectConversionLosses("# 标题\n\n---\n\n正文")).toEqual([]);
  });

  it("检测 callout 标注块", () => {
    expect(detectConversionLosses("> [!note]\n> 提示内容")).toContain("callout");
    expect(detectConversionLosses("> [!warning] 小心\n> 内容")).toContain("callout");
  });

  it("普通引用不算 callout", () => {
    expect(detectConversionLosses("> 只是引用")).toEqual([]);
  });

  it("检测脚注引用与定义", () => {
    expect(detectConversionLosses("正文[^1]\n\n[^1]: 脚注内容")).toContain("footnote");
  });

  it("双链会随转换保留（wikiLink mark），不计入损失", () => {
    expect(detectConversionLosses("见 [[项目计划]] 和 [[A|别名]]")).not.toContain("wikiLink");
  });

  it("标签会随转换保留，不计入损失；仅含 tags 的 frontmatter 不提示丢失", () => {
    expect(detectConversionLosses("#项目 正文 #bug")).toEqual([]);
    expect(detectConversionLosses("# 一级标题\n正文")).toEqual([]);
    expect(detectConversionLosses("---\ntags: [工作]\n---\n\n正文")).toEqual([]);
    expect(detectConversionLosses("---\naliases: [计划]\n---\n\n正文")).toContain("frontmatter");
  });

  it("多类损失按固定顺序全部列出", () => {
    const md = "---\nt: 1\n---\n> [!note]\n> x\n\n[^1]\n\n[[a]] #b";
    expect(detectConversionLosses(md)).toEqual(["frontmatter", "callout", "footnote"]);
  });

  it("检测原始 HTML 内联样式（字体 / 字号 / 颜色 / 高亮）", () => {
    expect(detectConversionLosses('正文 <span style="color:#f00">红字</span>')).toContain("inlineStyle");
    expect(detectConversionLosses("正文 <mark>高亮</mark>")).toContain("inlineStyle");
    expect(detectConversionLosses('<font color="red">字</font>')).toContain("inlineStyle");
  });

  it("普通 Markdown 强调语法不算样式损失", () => {
    expect(detectConversionLosses("**粗体** 与 *斜体* 与 `代码`")).not.toContain("inlineStyle");
    expect(detectConversionLosses("<b>粗体</b>")).not.toContain("inlineStyle");
  });

  it("多类损失含内联样式时顺序稳定", () => {
    const md = "---\nt: 1\n---\n#tag <mark>高亮</mark>";
    expect(detectConversionLosses(md)).toEqual(["frontmatter", "inlineStyle"]);
  });
});
