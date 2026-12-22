import type { Mark, MarkType } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";

interface AttrsChange {
  from: number;
  to: number;
  mark: Mark | null;
}

/** tag / wikiLink mark 的可见文本与属性保持一致：文本被编辑后同步 attrs，非法则摘除 mark。 */
export function markSyncPlugin(name: "tag" | "wikiLink"): Plugin {
  return new Plugin({
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      const markType = newState.schema.marks[name];
      if (!markType) return null;
      const changes: AttrsChange[] = [];
      newState.doc.descendants((node, pos) => {
        if (!node.isText) return;
        for (const mark of node.marks) {
          if (mark.type !== markType) continue;
          const next = nextMark(name, markType, mark, node.text ?? "");
          if (next !== mark) {
            changes.push({ from: pos, to: pos + node.nodeSize, mark: next });
          }
        }
      });
      if (changes.length === 0) return null;
      const tr = newState.tr;
      for (const change of changes) {
        tr.removeMark(change.from, change.to, markType);
        if (change.mark) tr.addMark(change.from, change.to, change.mark);
      }
      return tr;
    },
  });
}

function nextMark(name: "tag" | "wikiLink", markType: MarkType, current: Mark, text: string): Mark | null {
  return name === "tag" ? nextTagMark(markType, current, text) : nextWikiLinkMark(markType, current, text);
}

function nextTagMark(markType: MarkType, current: Mark, text: string): Mark | null {
  const match = /#([\p{L}\p{N}_\-/]+)/u.exec(text);
  if (!match) return null;
  const tag = (match[1] ?? "").toLocaleLowerCase();
  if (!tag) return null;
  if (current.attrs.tag === tag) return current;
  return markType.create({ ...current.attrs, tag });
}

function nextWikiLinkMark(markType: MarkType, current: Mark, text: string): Mark | null {
  const match = /\[\[([^\]\n]+)\]\]/.exec(text);
  if (!match) return null;
  const inner = match[1] ?? "";
  const [targetPart, aliasPart] = inner.split("|");
  const target = (targetPart ?? "").trim().replace(/\\+$/, "").trim();
  if (!target) return null;
  const alias = (aliasPart ?? "").trim().replace(/\\+$/, "").trim() || null;
  if (current.attrs.target === target && (current.attrs.alias ?? null) === alias) return current;
  return markType.create({ ...current.attrs, target, alias });
}
