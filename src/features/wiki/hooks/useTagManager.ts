import { useState } from "react";
import { noteApi } from "@/api";
import type { NoteKind } from "@/api/types";
import { useBatchUpdateNotesMutation } from "@/queries/note.queries";
import { useWikiIndexQuery } from "@/queries/wiki.queries";
import { deleteTagInContent, renameTagInContent } from "../utils/tagOps";

export interface TagAction {
  kind: "rename" | "merge" | "delete";
  from: string;
  to?: string;
}

/** 全局标签治理：重命名 / 合并 / 删除，读取受影响笔记后批量写回。 */
export function useTagManager(repoPath: string | null) {
  const { data: notes = [] } = useWikiIndexQuery(repoPath, { refetchOnMount: "always" });
  const batch = useBatchUpdateNotesMutation();
  const [pending, setPending] = useState(false);

  const affectedOf = (tag: string) => notes.filter((note) => note.tags.includes(tag));

  async function apply(action: TagAction): Promise<number> {
    const affected = affectedOf(action.from);
    if (affected.length === 0) return 0;
    setPending(true);
    try {
      const updates: { path: string; content: string }[] = [];
      for (const note of affected) {
        const current = await noteApi.read(note.path);
        const kind: NoteKind = current.kind ?? (note.path.endsWith(".gitnote") ? "richText" : "markdown");
        const next = action.kind === "delete"
          ? deleteTagInContent(current.content, kind, action.from)
          : renameTagInContent(current.content, kind, action.from, action.to ?? "");
        if (next !== current.content) updates.push({ path: note.path, content: next });
      }
      if (updates.length === 0) return 0;
      await batch.mutateAsync(updates);
      return updates.length;
    } finally {
      setPending(false);
    }
  }

  return { notes, pending, apply, affectedOf };
}
