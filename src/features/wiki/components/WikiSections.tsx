import { Hash, Link2, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "@/i18n";
import type { NoteWikiDto } from "@/api/types";
import type { NoteNavigationTarget } from "@/stores/session.store";
import { backlinkContextsByIndex, type WikiNameIndex } from "../utils/wiki";
import type { OutgoingLink } from "../hooks/useWikiPanel";

export function SectionBlock({ title, empty, children }: { title: string; empty?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-tertiary">{title}</h3>
      {children ?? <p className="text-sm text-text-tertiary">{empty ?? t("common.loading")}</p>}
    </section>
  );
}

/** 只读标签展示：编辑页工具栏的「标签」窗口是添加 / 移除标签的唯一入口。 */
export function TagsSection({ tags }: { tags: string[] }) {
  const { t } = useTranslation();
  return (
    <SectionBlock title={t("wiki.tags")} empty={t("wiki.tagsEmpty")}>
      {tags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span key={tag} className="inline-flex min-h-7 items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs text-accent">
              <Hash size={11} aria-hidden="true" /> {tag}
            </span>
          ))}
        </div>
      ) : undefined}
    </SectionBlock>
  );
}

interface OutgoingSectionProps {
  links: OutgoingLink[];
  creating: boolean;
  onOpen: (path: string, target?: NoteNavigationTarget) => void;
  onCreate: (name: string) => void;
}

export function OutgoingSection({ links, creating, onOpen, onCreate }: OutgoingSectionProps) {
  const { t } = useTranslation();
  if (links.length === 0) return <SectionBlock title={t("wiki.links")} empty={t("wiki.linksEmpty")} />;
  return (
    <SectionBlock title={t("wiki.links")}>
      <ul className="space-y-1">
        {links.map((link) => (
          <li key={`${link.name}-${link.heading ?? ""}-${link.line ?? ""}`} className="flex items-center gap-2 text-sm">
            {link.target ? (
              <button
                type="button"
                onClick={() => onOpen(link.target as string, {
                  path: link.target as string,
                  ...(link.heading ? { heading: link.heading } : {}),
                  ...(link.line ? { line: link.line } : {}),
                })}
                className="inline-flex items-center gap-1.5 text-accent hover:underline"
              >
                <Link2 size={13} /> {link.heading ? `${link.name.split("#")[0]}#${link.heading}` : link.name}
              </button>
            ) : (
              <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-text-tertiary">
                  <Link2 size={13} className="shrink-0" />
                  <span className="truncate">{link.heading ? `${link.name}#${link.heading}` : link.name}</span>
                  <span className="shrink-0 rounded bg-bg-tertiary px-1.5 py-0.5 text-[11px]">{t("wiki.notCreated")}</span>
                </span>
                <button type="button" disabled={creating} onClick={() => onCreate(link.name)} className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-accent/40 px-2 py-0.5 text-xs text-accent transition-colors hover:bg-accent-soft disabled:opacity-50">
                  <Plus size={12} /> {t("wiki.createNote")}
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </SectionBlock>
  );
}

interface BacklinksSectionProps {
  backlinks: NoteWikiDto[];
  nameIndex: WikiNameIndex;
  targetPath: string;
  onOpen: (path: string, target?: NoteNavigationTarget) => void;
}

export function BacklinksSection({ backlinks, nameIndex, targetPath, onOpen }: BacklinksSectionProps) {
  const { t } = useTranslation();
  if (backlinks.length === 0) return <SectionBlock title={t("wiki.backlinks")} empty={t("wiki.noBacklinks")} />;
  return (
    <SectionBlock title={t("wiki.backlinks")}>
      <ul className="space-y-2">
        {backlinks.map((note) => {
          const contexts = backlinkContextsByIndex(note, nameIndex, targetPath);
          const rich = note.path.endsWith(".gitnote");
          return (
            <li key={note.path} className="rounded-lg border border-border/70 bg-bg-secondary/60 p-2">
              <button type="button" onClick={() => onOpen(note.path, { path: note.path })} className="text-sm font-medium text-accent hover:underline">{note.title}</button>
              <span className="ml-2 text-[11px] text-text-tertiary">{note.path}</span>
              {contexts.map((context) => (
                <button
                  key={`${context.line}-${context.snippet}`}
                  type="button"
                  onClick={() => onOpen(note.path, rich
                    ? { path: note.path, quote: context.snippet }
                    : { path: note.path, line: context.line })}
                  className="mt-0.5 block w-full truncate text-left text-xs text-text-secondary hover:text-text-primary"
                >
                  <span className="mr-1 inline-block rounded bg-bg-tertiary px-1 font-mono text-[10px] text-text-tertiary">L{context.line}</span>
                  {context.heading ? <span className="mr-1 text-accent">{context.heading}</span> : null}
                  {context.snippet}
                </button>
              ))}
            </li>
          );
        })}
      </ul>
    </SectionBlock>
  );
}
