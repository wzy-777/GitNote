import { useCallback, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { messageOf } from "@/api";
import { useCreateNoteMutation } from "@/queries/note.queries";
import { useConvertMentionsMutation, useUnlinkedMentionsQuery, useWikiIndexQuery } from "@/queries/wiki.queries";
import { useToastStore } from "@/stores/toast.store";
import type { NoteKind, NoteWikiDto, UnlinkedMentionRef } from "@/api/types";
import type { NoteNavigationTarget } from "@/stores/session.store";
import { EMPTY_MARKDOWN_TAGS } from "@/features/note/utils/template";
import { useTranslation } from "@/i18n";
import { addMarkdownAlias, parseMarkdownAliases, removeMarkdownAlias } from "../utils/aliases";
import { diagnoseWiki, type WikiDiagnostics } from "../utils/diagnostics";
import { extractTagsFromContent } from "../utils/tagContent";
import {
  buildWikiNameIndex,
  findBacklinksByIndex,
  parseWikiTarget,
  resolveWikiTargetByIndex,
  wikiCreatePath,
} from "../utils/wiki";

export interface OutgoingLink {
  name: string;
  target: string | null;
  heading: string | null;
  line: number | null;
}

export interface WikiPanelModel {
  tags: string[];
  aliases: string[];
  outgoing: OutgoingLink[];
  backlinks: NoteWikiDto[];
  nameIndex: ReturnType<typeof buildWikiNameIndex>;
  diagnostics: WikiDiagnostics;
  mentions: ReturnType<typeof useUnlinkedMentionsQuery>["data"];
  mentionsLoading: boolean;
  mentionsError: string | null;
  mentionsTruncated: boolean;
  indexLoading: boolean;
  indexError: string | null;
  creating: boolean;
  converting: boolean;
  refetchIndex: () => Promise<unknown>;
  refetchMentions: () => Promise<unknown>;
  addAlias: (alias: string) => void;
  removeAlias: (alias: string) => void;
  handleCreate: (name: string) => Promise<void>;
  handleOpen: (targetPath: string, target?: NoteNavigationTarget) => void;
  handleConvert: (refs: UnlinkedMentionRef[]) => Promise<void>;
}

const EMPTY_NOTES: NoteWikiDto[] = [];

/** WikiPanel 数据编排：索引随 notes 预建，面板打开时刷新；提及只在打开时按需加载。 */
export function useWikiPanel(
  repoPath: string | null,
  path: string | null,
  draft: string,
  kind: NoteKind,
  open: boolean,
  onChange: (value: string) => void,
  onOpenNote: (targetPath: string, target?: NoteNavigationTarget) => void,
): WikiPanelModel {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const indexQuery = useWikiIndexQuery(repoPath);
  const notes = indexQuery.data ?? EMPTY_NOTES;
  const createNote = useCreateNoteMutation();
  const mentionsQuery = useUnlinkedMentionsQuery(repoPath, path, open);
  const convert = useConvertMentionsMutation(repoPath, path);
  const { refetch: refetchIndex } = indexQuery;
  const { refetch: refetchMentions } = mentionsQuery;

  useEffect(() => {
    if (!open || !path) return;
    void refetchIndex();
    void refetchMentions();
  }, [open, path, refetchIndex, refetchMentions]);

  const derived = useWikiPanelDerived(notes, path, draft, kind);
  const actions = useWikiPanelActions({ draft, onChange, onOpenNote, refetchMentions, queryClient, createNote, convert, t });

  return {
    ...derived,
    mentions: mentionsQuery.data,
    mentionsLoading: mentionsQuery.isLoading,
    mentionsError: mentionsQuery.isError ? messageOf(mentionsQuery.error) : null,
    mentionsTruncated: mentionsQuery.data?.truncated ?? false,
    indexLoading: indexQuery.isLoading,
    indexError: indexQuery.isError ? messageOf(indexQuery.error) : null,
    creating: createNote.isPending,
    converting: convert.isPending,
    refetchIndex: () => refetchIndex(),
    refetchMentions: () => refetchMentions(),
    ...actions,
  };
}

interface WikiPanelDerived {
  tags: string[];
  aliases: string[];
  outgoing: OutgoingLink[];
  backlinks: NoteWikiDto[];
  nameIndex: ReturnType<typeof buildWikiNameIndex>;
  diagnostics: WikiDiagnostics;
}

function useWikiPanelDerived(notes: NoteWikiDto[], path: string | null, draft: string, kind: NoteKind): WikiPanelDerived {
  const nameIndex = useMemo(() => buildWikiNameIndex(notes), [notes]);
  const tags = useMemo(() => extractTagsFromContent(draft, kind), [draft, kind]);
  const aliases = useMemo(() => (kind === "markdown" ? parseMarkdownAliases(draft) : []), [draft, kind]);
  const outgoing = useMemo(() => buildOutgoing(notes.find((item) => item.path === path), nameIndex), [notes, path, nameIndex]);
  const backlinks = useMemo(() => (path ? findBacklinksByIndex(notes, nameIndex, path) : []), [notes, nameIndex, path]);
  const diagnostics = useMemo(() => diagnoseWiki(notes), [notes]);
  return { tags, aliases, outgoing, backlinks, nameIndex, diagnostics };
}

interface WikiPanelActionDeps {
  draft: string;
  onChange: (value: string) => void;
  onOpenNote: (targetPath: string, target?: NoteNavigationTarget) => void;
  refetchMentions: () => Promise<unknown>;
  queryClient: ReturnType<typeof useQueryClient>;
  createNote: ReturnType<typeof useCreateNoteMutation>;
  convert: ReturnType<typeof useConvertMentionsMutation>;
  t: ReturnType<typeof useTranslation>["t"];
}

function useWikiPanelActions({ draft, onChange, onOpenNote, refetchMentions, queryClient, createNote, convert, t }: WikiPanelActionDeps) {
  const handleCreate = async (name: string) => {
    try {
      await createNote.mutateAsync({
        path: wikiCreatePath(name),
        kind: "markdown",
        content: `${EMPTY_MARKDOWN_TAGS}# ${parseWikiTarget(name).name}\n`,
      });
    } catch (error) {
      reportToastError(error);
    }
  };

  const handleOpen = useCallback((targetPath: string, target?: NoteNavigationTarget) => {
    const hasDetail = Boolean(target && (target.heading || target.line || target.quote));
    if (hasDetail) onOpenNote(targetPath, target);
    else onOpenNote(targetPath);
  }, [onOpenNote]);

  const handleConvert = async (refs: UnlinkedMentionRef[]) => {
    try {
      await convert.mutateAsync(refs);
    } catch (error) {
      reportToastError(error);
      void refetchMentions();
    }
  };

  function editAliases(next: string) {
    if (next === draft) {
      useToastStore.getState().push(t("wiki.frontmatterSaveFailed"), "error");
      return;
    }
    onChange(next);
    void queryClient.invalidateQueries({ queryKey: ["wiki"], refetchType: "none" });
  }

  return {
    addAlias: (alias: string) => editAliases(addMarkdownAlias(draft, alias)),
    removeAlias: (alias: string) => editAliases(removeMarkdownAlias(draft, alias)),
    handleCreate,
    handleOpen,
    handleConvert,
  };
}

function buildOutgoing(note: NoteWikiDto | undefined, nameIndex: ReturnType<typeof buildWikiNameIndex>): OutgoingLink[] {
  if (!note) return [];
  const entries: Array<{ name: string; heading: string | null; line: number | null }> = [];
  const seen = new Set<string>();
  for (const context of note.linkContexts ?? []) {
    const parsed = parseWikiTarget(context.target);
    const key = `${parsed.name}\u0000${context.heading ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ name: context.target, heading: context.heading ?? null, line: context.line ?? null });
  }
  if (entries.length === 0) {
    for (const name of note.links) {
      if (seen.has(name)) continue;
      seen.add(name);
      entries.push({ name, heading: null, line: null });
    }
  }
  return entries.map((entry) => ({
    name: entry.name,
    target: resolveWikiTargetByIndex(nameIndex, entry.name),
    heading: entry.heading ?? parseWikiTarget(entry.name).heading,
    line: entry.line,
  }));
}

function reportToastError(error: unknown): void {
  useToastStore.getState().push(messageOf(error), "error");
}
