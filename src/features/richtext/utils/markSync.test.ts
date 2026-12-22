import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { createRichTextExtensions } from "./extensions";

interface JsonNode {
  type?: string;
  text?: string;
  marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>;
  content?: JsonNode[];
}

function create(mark: { type: string; attrs: Record<string, unknown> }, text: string): Editor {
  return new Editor({
    element: document.createElement("div"),
    extensions: createRichTextExtensions(null),
    content: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text, marks: [mark] }] }],
    },
  });
}

function marksOf(editor: Editor): Array<{ type?: string; attrs?: Record<string, unknown> }> {
  const json = editor.getJSON() as JsonNode;
  return json.content?.[0]?.content?.[0]?.marks ?? [];
}

describe("富文本 mark 文本与属性同步", () => {
  it("编辑 tag 文本后同步 attrs.tag", () => {
    const editor = create({ type: "tag", attrs: { tag: "工作" } }, "#工作");
    editor.commands.setTextSelection({ from: 2, to: 3 });
    editor.commands.insertContent("项");
    expect(editor.getText()).toBe("#项作");
    expect(marksOf(editor).find((mark) => mark.type === "tag")?.attrs?.tag).toBe("项作");
    editor.destroy();
  });

  it("编辑双链文本后同步 target/alias", () => {
    const editor = create({ type: "wikiLink", attrs: { target: "A", alias: null } }, "[[A]]");
    editor.commands.setTextSelection({ from: 3, to: 4 });
    editor.commands.insertContent("B");
    expect(editor.getText()).toBe("[[B]]");
    expect(marksOf(editor).find((mark) => mark.type === "wikiLink")?.attrs?.target).toBe("B");
    editor.destroy();
  });

  it("删掉 # 或方括号导致非法时移除对应 mark，保留文本", () => {
    const tagEditor = create({ type: "tag", attrs: { tag: "工作" } }, "#工作");
    tagEditor.commands.setTextSelection({ from: 1, to: 2 });
    tagEditor.commands.deleteRange({ from: 1, to: 2 });
    expect(tagEditor.getText()).toBe("工作");
    expect(marksOf(tagEditor).some((mark) => mark.type === "tag")).toBe(false);
    tagEditor.destroy();

    const wikiEditor = create({ type: "wikiLink", attrs: { target: "A", alias: null } }, "[[A]]");
    wikiEditor.commands.deleteRange({ from: 4, to: 6 });
    expect(wikiEditor.getText()).toBe("[[A");
    expect(marksOf(wikiEditor).some((mark) => mark.type === "wikiLink")).toBe(false);
    wikiEditor.destroy();
  });
});
