import { describe, expect, it } from "vitest";
import { extractInlineTagValues, maskMarkdownForTags, replaceInlineTag } from "./tagSyntax";

function extract(text: string): string[] {
  return extractInlineTagValues(maskMarkdownForTags(text));
}

describe("tagSyntax 历史行内标签规则", () => {
  it("中文标点截断、允许符号与斜杠、跳过纯数字与代码/链接/URL", () => {
    expect(extract("正文 #项目，灵感 #bug")).toEqual(["项目", "bug"]);
    expect(extract("正文。#标签")).toEqual(["标签"]);
    expect(extract("C++#x 正文，#好 #a/b #c-d_e")).toEqual(["好", "a/b", "c-d_e"]);
    expect(extract("年份 #2024 颜色 #fff")).toEqual(["fff"]);
    expect(extract("```\n#fenced\n```\n`#inline`\n[#link](https://x) https://x/#frag 正文 #real")).toEqual(["real"]);
  });

  it("替换与删除行内标签仅作用于可见文本", () => {
    const text = "正文 #旧 与 `#旧` 与 #旧";
    const renamed = replaceInlineTag(text, "旧", "新");
    expect(renamed.value).toBe("正文 #新 与 `#旧` 与 #新");
    expect(renamed.count).toBe(2);
    const removed = replaceInlineTag(text, "旧", "");
    expect(removed.value).toBe("正文  与 `#旧` 与 ");
  });
});
