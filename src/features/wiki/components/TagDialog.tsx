import { useMemo, useState } from "react";
import { Hash, Plus, X } from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { Modal } from "@/components/molecules/Modal";
import { useTranslation } from "@/i18n";
import { useWikiIndexQuery } from "@/queries/wiki.queries";
import type { NoteKind } from "@/api/types";
import { appendTagToContent, extractTagsFromContent, parseTagInput, removeTagFromContent } from "../utils/tagContent";
import { buildTagSuggestions } from "../utils/wiki";

interface TagDialogProps {
  open: boolean;
  repoPath: string | null;
  draft: string;
  kind: NoteKind;
  noteTheme: string;
  onChange: (value: string) => void;
  onClose: () => void;
}

/** 编辑页标签窗口：添加标签的唯一入口，同时负责移除当前笔记标签。 */
export function TagDialog({ open, repoPath, draft, kind, noteTheme, onChange, onClose }: TagDialogProps) {
  const { t } = useTranslation();
  const { data: notes = [] } = useWikiIndexQuery(repoPath);
  const [input, setInput] = useState("");
  const tags = useMemo(() => extractTagsFromContent(draft, kind), [draft, kind]);
  const suggestions = useMemo(() => buildTagSuggestions(notes, tags), [notes, tags]);

  const addTags = (raw: string) => {
    const next = parseTagInput(raw);
    if (next.length === 0) return;
    let content = draft;
    for (const tag of next) content = appendTagToContent(content, tag, kind);
    if (content !== draft) onChange(content);
    setInput("");
  };

  return (
    <Modal open={open} title={t("wiki.tagDialogTitle")} onClose={onClose} noteTheme={noteTheme} className="note-theme-surface">
      <div className="space-y-5">
        <CurrentTags tags={tags} onRemove={(tag) => onChange(removeTagFromContent(draft, tag, kind))} />
        <section>
          <div className="flex gap-2">
            <input
              autoFocus
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                addTags(input);
              }}
              placeholder={t("wiki.addTag")}
              aria-label={t("wiki.addTag")}
              className="min-w-0 flex-1 rounded-md border border-border bg-bg-primary px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
            />
            <Button onClick={() => addTags(input)} disabled={input.trim().length === 0}>{t("wiki.addTagAction")}</Button>
          </div>
          <p className="mt-1.5 text-xs text-text-tertiary">{t("wiki.tagDialogHint")}</p>
          <TagSuggestions suggestions={filterSuggestions(suggestions, input)} onAdd={addTags} />
        </section>
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>{t("common.close")}</Button>
        </div>
      </div>
    </Modal>
  );
}

function CurrentTags({ tags, onRemove }: { tags: string[]; onRemove: (tag: string) => void }) {
  const { t } = useTranslation();
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-tertiary">{t("wiki.currentTags")}</h3>
      {tags.length === 0 ? (
        <p className="text-sm text-text-tertiary">{t("wiki.tagsEmpty")}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs text-accent">
              <Hash size={11} aria-hidden="true" /> {tag}
              <button type="button" aria-label={`${t("wiki.removeTag")} ${tag}`} onClick={() => onRemove(tag)} className="ml-1 rounded-full text-accent/70 transition-colors hover:text-danger">
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function TagSuggestions({ suggestions, onAdd }: { suggestions: string[]; onAdd: (tag: string) => void }) {
  if (suggestions.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {suggestions.map((tag) => (
        <button key={tag} type="button" onClick={() => onAdd(tag)} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-text-secondary transition-colors hover:border-accent hover:text-accent">
          <Plus size={10} aria-hidden="true" /> {tag}
        </button>
      ))}
    </div>
  );
}

/** 建议过滤只看输入框最后一段，兼容逗号分隔的多标签输入。 */
function filterSuggestions(suggestions: string[], value: string): string[] {
  const parts = value.split(/[\s,，#]+/u);
  const query = (parts.at(-1) ?? "").toLocaleLowerCase();
  return suggestions.filter((tag) => tag.includes(query)).slice(0, 12);
}
