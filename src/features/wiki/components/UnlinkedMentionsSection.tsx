import { CornerDownRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "@/i18n";
import type { UnlinkedMention, UnlinkedMentionRef, UnlinkedMentionsResult } from "@/api/types";
import { SectionBlock } from "./WikiSections";

type OpenSourceHandler = (path: string, line: number, term: string) => void;

interface Props {
  result?: UnlinkedMentionsResult | undefined;
  loading: boolean;
  error?: string | null | undefined;
  converting: boolean;
  onConvert: (refs: UnlinkedMentionRef[]) => Promise<void>;
  onRefresh: () => void;
  onOpenSource: OpenSourceHandler;
}

/** 未链接提及：逐条转换，批量转换需二次确认；支持筛选与错误/截断提示。 */
export function UnlinkedMentionsSection({ result, loading, error, converting, onConvert, onRefresh, onOpenSource }: Props) {
  const { t } = useTranslation();
  if (loading) return <SectionBlock title={t("wiki.unlinkedMentions")} empty={t("common.loading")} />;
  if (error) return <MentionsError message={error} onRefresh={onRefresh} />;
  const mentions = result?.items ?? [];
  if (mentions.length === 0) return <SectionBlock title={t("wiki.unlinkedMentions")} empty={t("wiki.noUnlinkedMentions")} />;
  return (
    <UnlinkedMentionsBody
      truncated={result?.truncated ?? false}
      mentions={mentions}
      converting={converting}
      onConvert={onConvert}
      onOpenSource={onOpenSource}
    />
  );
}

function MentionsError({ message, onRefresh }: { message: string; onRefresh: () => void }) {
  const { t } = useTranslation();
  return (
    <SectionBlock title={t("wiki.unlinkedMentions")}>
      <div className="flex items-center justify-between gap-2 rounded-md border border-danger/40 px-3 py-2 text-xs text-danger">
        <span className="min-w-0 truncate">{t("wiki.mentionsFailed", { message })}</span>
        <button type="button" className="shrink-0 rounded border border-border px-2 py-1 text-text-secondary" onClick={onRefresh}>{t("wiki.refresh")}</button>
      </div>
    </SectionBlock>
  );
}

interface BodyProps {
  truncated: boolean;
  mentions: UnlinkedMention[];
  converting: boolean;
  onConvert: (refs: UnlinkedMentionRef[]) => Promise<void>;
  onOpenSource: OpenSourceHandler;
}

function UnlinkedMentionsBody({ truncated, mentions, converting, onConvert, onOpenSource }: BodyProps) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLocaleLowerCase();
  const visible = needle
    ? mentions.filter((item) => `${item.sourceTitle}\n${item.term}\n${item.snippet}`.toLocaleLowerCase().includes(needle))
    : mentions;
  const refs = visible.map(({ sourcePath, term, occurrence }) => ({ sourcePath, term, occurrence }));

  async function convertAll() {
    await onConvert(refs);
    setConfirming(false);
  }

  return (
    <SectionBlock title={`${t("wiki.unlinkedMentions")} (${mentions.length})`}>
      {truncated ? <p className="mb-2 text-xs text-warning">{t("wiki.truncatedMentions")}</p> : null}
      <MentionsToolbar
        filter={filter}
        onFilterChange={setFilter}
        confirming={confirming}
        converting={converting}
        count={refs.length}
        onCancelConfirm={() => setConfirming(false)}
        onRequestConfirm={() => setConfirming(true)}
        onConfirmAll={() => void convertAll()}
      />
      {visible.length === 0 ? (
        <p className="text-sm text-text-tertiary">{t("wiki.noUnlinkedMentions")}</p>
      ) : (
        <MentionList
          mentions={visible}
          converting={converting}
          onConvertOne={onConvert}
          onOpenSource={onOpenSource}
        />
      )}
    </SectionBlock>
  );
}

interface ToolbarProps {
  filter: string;
  onFilterChange: (value: string) => void;
  confirming: boolean;
  converting: boolean;
  count: number;
  onCancelConfirm: () => void;
  onRequestConfirm: () => void;
  onConfirmAll: () => void;
}

function MentionsToolbar({ filter, onFilterChange, confirming, converting, count, onCancelConfirm, onRequestConfirm, onConfirmAll }: ToolbarProps) {
  const { t } = useTranslation();
  const disabled = converting || count === 0;
  return (
    <div className="mb-2 flex items-center gap-2">
      <input
        value={filter}
        onChange={(event) => onFilterChange(event.target.value)}
        placeholder={t("wiki.filterMentions")}
        aria-label={t("wiki.filterMentions")}
        className="min-h-9 min-w-0 flex-1 rounded-md border border-border bg-bg-primary px-2 text-xs text-text-primary outline-none focus:border-accent"
      />
      {confirming ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <button type="button" disabled={disabled} onClick={onConfirmAll} className="min-h-9 rounded-md bg-accent px-2 py-1 text-xs text-white disabled:opacity-50">{t("wiki.confirmConvertAll")}</button>
          <button type="button" onClick={onCancelConfirm} className="min-h-9 rounded-md border border-border px-2 py-1 text-xs">{t("common.cancel")}</button>
        </span>
      ) : (
        <button type="button" disabled={disabled} onClick={onRequestConfirm} className="min-h-9 shrink-0 rounded-md border border-accent/40 px-2 py-1 text-xs text-accent hover:bg-accent-soft disabled:opacity-50">{t("wiki.convertAll")}</button>
      )}
    </div>
  );
}

interface ListProps {
  mentions: UnlinkedMention[];
  converting: boolean;
  onConvertOne: (refs: UnlinkedMentionRef[]) => Promise<void>;
  onOpenSource: OpenSourceHandler;
}

function MentionList({ mentions, converting, onConvertOne, onOpenSource }: ListProps) {
  const { t } = useTranslation();
  return (
    <ul className="space-y-2">
      {mentions.map((mention) => (
        <li key={`${mention.sourcePath}:${mention.term}:${mention.occurrence}`} className="rounded-lg border border-border/70 bg-bg-secondary/60 p-2">
          <div className="flex items-start justify-between gap-2">
            <button type="button" onClick={() => onOpenSource(mention.sourcePath, mention.line, mention.term)} className="min-w-0 text-left text-xs font-medium text-accent hover:underline">{mention.sourceTitle}</button>
            <button
              type="button"
              disabled={converting}
              onClick={() => void onConvertOne([{ sourcePath: mention.sourcePath, term: mention.term, occurrence: mention.occurrence }])}
              className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-accent/40 px-2 py-0.5 text-[11px] text-accent hover:bg-accent-soft disabled:opacity-50"
            >
              <CornerDownRight size={11} /> {t("wiki.convert")}
            </button>
          </div>
          <p className="mt-1 truncate text-xs text-text-secondary">
            <span className="mr-1 rounded bg-bg-tertiary px-1 font-mono text-[10px] text-text-tertiary">L{mention.line}</span>
            {mention.snippet}
          </p>
        </li>
      ))}
    </ul>
  );
}
