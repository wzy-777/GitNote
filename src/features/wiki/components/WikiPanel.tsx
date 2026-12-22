import { useEffect } from "react";
import { X } from "lucide-react";
import { Tooltip } from "@/components/atoms/Tooltip";
import { useTranslation } from "@/i18n";
import { useBackHandler } from "@/platform/back-navigation";
import type { NoteNavigationTarget } from "@/stores/session.store";
import { useWikiPanel } from "../hooks/useWikiPanel";
import { WikiAliasesSection } from "./WikiAliasesSection";
import { BacklinksSection, OutgoingSection, TagsSection } from "./WikiSections";
import { WikiDiagnosticsSection } from "./WikiDiagnosticsSection";
import { UnlinkedMentionsSection } from "./UnlinkedMentionsSection";

interface WikiPanelProps {
  repoPath: string | null;
  path: string | null;
  open: boolean;
  onClose: () => void;
  onOpenNote: (path: string, target?: NoteNavigationTarget) => void;
  draft: string;
  kind: "markdown" | "richText";
  onChange: (value: string) => void;
}

/** 双链与标签面板：标签 / 别名 / 出链 / 反链 / 未链接提及 / 链接健康。 */
export function WikiPanel({ repoPath, path, open, onClose, onOpenNote, draft, kind, onChange }: WikiPanelProps) {
  const { t } = useTranslation();
  const closeThenOpen = (targetPath: string, target?: NoteNavigationTarget) => {
    onClose();
    if (target) onOpenNote(targetPath, target);
    else onOpenNote(targetPath);
  };
  const panel = useWikiPanel(repoPath, path, draft, kind, open, onChange, closeThenOpen);
  useBackHandler(open, onClose);
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);
  if (!open || !path) return null;

  return (
    <div data-mobile-overlay="wiki" className="fixed inset-0 z-50 bg-black/40" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={t("wiki.title")} className="mx-auto mt-16 flex h-[70vh] w-[min(680px,90vw)] flex-col overflow-hidden rounded-xl bg-bg-primary shadow-2xl">
        <PanelHeader path={path} onClose={onClose} />
        <div className="wiki-panel-body min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          {panel.indexLoading ? <p className="text-xs text-text-tertiary">{t("common.loading")}</p> : null}
          {panel.indexError ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-danger/40 px-3 py-2 text-xs text-danger">
              <span className="min-w-0 truncate">{t("wiki.loadFailed", { message: panel.indexError })}</span>
              <button type="button" className="shrink-0 rounded border border-border px-2 py-1 text-text-secondary" onClick={() => void panel.refetchIndex()}>{t("wiki.refresh")}</button>
            </div>
          ) : null}
          <TagsSection tags={panel.tags} />
          {kind === "markdown" ? <WikiAliasesSection aliases={panel.aliases} onAdd={panel.addAlias} onRemove={panel.removeAlias} /> : null}
          <OutgoingSection links={panel.outgoing} creating={panel.creating} onOpen={panel.handleOpen} onCreate={panel.handleCreate} />
          <BacklinksSection backlinks={panel.backlinks} nameIndex={panel.nameIndex} targetPath={path} onOpen={panel.handleOpen} />
          <UnlinkedMentionsSection
            result={panel.mentions}
            loading={panel.mentionsLoading}
            error={panel.mentionsError}
            converting={panel.converting}
            onConvert={panel.handleConvert}
            onRefresh={() => void panel.refetchMentions()}
            onOpenSource={(sourcePath, line, term) => {
              onClose();
              onOpenNote(sourcePath, sourcePath.endsWith(".gitnote")
                ? { path: sourcePath, quote: term }
                : { path: sourcePath, line });
            }}
          />
          <WikiDiagnosticsSection diagnostics={panel.diagnostics} onOpen={panel.handleOpen} />
        </div>
      </div>
    </div>
  );
}

function PanelHeader({ path, onClose }: { path: string; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">{t("wiki.title")}</h2>
        <p className="truncate text-[11px] text-text-tertiary">{path}</p>
      </div>
      <Tooltip content={t("common.close")}>
        <button type="button" aria-label={t("common.close")} onClick={onClose} className="grid min-h-9 min-w-9 shrink-0 place-items-center rounded text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary"><X size={16} /></button>
      </Tooltip>
    </div>
  );
}
