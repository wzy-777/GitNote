import { Editor } from "@tiptap/core";
import { splitMarkdownFrontmatter } from "@/features/wiki/utils/aliases";
import { appendTagToContent, extractTagsFromContent, readMarkdownTags, stripTagTextFromRichText, writeMarkdownTags } from "@/features/wiki/utils/tagContent";
import { replaceInlineTag } from "@/features/wiki/utils/tagSyntax";
import { createRichTextExtensions } from "./extensions";
import { parseRichTextContent } from "./richText";

/** 把 Markdown 文本转换为 TipTap JSON 字符串（`.md` → `.gitnote` 互转用）。
 * tiptap-markdown 只接收 frontmatter 之后的正文；标签来自 frontmatter（或旧版正文 #tag），
 * 转换后写成带 tag mark 的段落，不会把 YAML 当正文渲染；历史正文 #tag 原位移除避免重复显示。 */
export function markdownToRichTextJson(markdown: string): string {
  const state = readMarkdownTags(markdown);
  let body = splitMarkdownFrontmatter(markdown).body;
  if (!state.canonical) {
    for (const tag of state.tags) body = replaceInlineTag(body, tag, "").value;
  }
  const editor = new Editor({ extensions: createRichTextExtensions(null), content: body });
  let json = JSON.stringify(editor.getJSON());
  editor.destroy();
  for (const tag of state.tags) json = appendTagToContent(json, tag, "richText");
  return json;
}

/** 把 TipTap JSON 字符串序列化为 Markdown 文本（富文本「导出 Markdown」用）。
 * 标签只写入 frontmatter tags，正文里的 tag mark 文本会被移除，保证往返不重复。 */
export function richTextJsonToMarkdown(json: string): string {
  try {
    JSON.parse(json);
  } catch {
    return "";
  }
  const tags = extractTagsFromContent(json, "richText");
  const bodyJson = stripTagTextFromRichText(json);
  const editor = new Editor({ extensions: createRichTextExtensions(null), content: parseRichTextContent(bodyJson) });
  const storage = editor.storage as unknown as { markdown: { getMarkdown: () => string } };
  const markdown = storage.markdown.getMarkdown();
  editor.destroy();
  return writeMarkdownTags(markdown, tags);
}
