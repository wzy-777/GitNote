import { describe, expect, it } from "vitest";
import { computeRenameRefs } from "./renameRefs";

describe("computeRenameRefs", () => {
  it("Markdown 收集旧 stem、frontmatter title 与 aliases，新名使用新 stem", () => {
    const plan = computeRenameRefs({
      oldPath: "docs/roadmap.md",
      draft: "---\ntitle: 路线图\naliases: [规划, Roadmap]\n---\n# Roadmap\n",
      kind: "markdown",
      newPath: "docs/q3-plan.md",
      newTitle: "q3-plan",
    });
    expect(plan.newName).toBe("q3-plan");
    expect(plan.oldNames).toEqual(expect.arrayContaining(["roadmap", "路线图", "规划"]));
  });

  it("富文本使用新 H1 作为新名，含特殊字符时回退 stem", () => {
    const draft = JSON.stringify({ type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "旧标题" }] }] });
    const plan = computeRenameRefs({ oldPath: "a.gitnote", draft, kind: "richText", newPath: "b.gitnote", newTitle: "新标题" });
    expect(plan.newName).toBe("新标题");
    expect(plan.oldNames).toContain("旧标题");
    expect(plan.oldNames).toContain("a");
    const special = computeRenameRefs({ oldPath: "a.gitnote", draft, kind: "richText", newPath: "b.gitnote", newTitle: "含|竖线" });
    expect(special.newName).toBe("b");
  });

  it("仅文件名重命名优先使用新 stem，并排除新旧同名", () => {
    const plan = computeRenameRefs({ oldPath: "docs/plan.md", draft: "---\ntitle: Plan\n---\n正文", kind: "markdown", newPath: "docs/roadmap.md", newTitle: "roadmap", preferStem: true });
    expect(plan.newName).toBe("roadmap");
    expect(plan.oldNames).toEqual(["plan"]);
    const same = computeRenameRefs({ oldPath: "plan.md", draft: "正文", kind: "markdown", newPath: "plan.md", newTitle: "plan" });
    expect(same.oldNames).toEqual([]);
  });
});
