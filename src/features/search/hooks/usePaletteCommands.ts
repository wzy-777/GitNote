import { useMemo } from "react";
import { useSyncNowMutation } from "@/queries/sync.queries";
import { useWikiIndexQuery } from "@/queries/wiki.queries";
import { useCommandPaletteStore } from "@/stores/command-palette.store";
import { useUiStore } from "@/stores/ui.store";
import { useTranslation } from "@/i18n";
import type { CommandPaletteActions } from "../types";
import { buildTagCloud } from "@/features/wiki/utils/wiki";
import type { PaletteCommand } from "../utils/palette";

/** 动作命令注册：新建 / 同步 / 保存版本 / 主题 / 语言 / 标签（纯注册表，无键盘逻辑） */
export function usePaletteCommands(repoPath: string | null, actions: CommandPaletteActions) {
  const closePalette = useCommandPaletteStore((state) => state.closePalette);
  const { t } = useTranslation();
  const theme = useUiStore((state) => state.theme);
  const locale = useUiStore((state) => state.locale);
  const focusMode = useUiStore((state) => state.focusMode);
  const toggleFocusMode = useUiStore((state) => state.toggleFocusMode);
  const setTheme = useUiStore((state) => state.setTheme);
  const setLocale = useUiStore((state) => state.setLocale);
  const syncNow = useSyncNowMutation();
  const { data: wikiNotes = [] } = useWikiIndexQuery(repoPath);
  const tagCommands = useMemo<PaletteCommand[]>(() => {
    const tags = buildTagCloud(wikiNotes).slice(0, 50);
    const entries: PaletteCommand[] = [
      { id: "open-tag-index", label: t("palette.openTagIndex"), keywords: ["tag", "tags", "标签", "标签索引"], run: () => { useUiStore.getState().setSidebarTab("tags"); closePalette(); } },
    ];
    for (const tag of tags) {
      entries.push({
        id: `open-tag:${tag.name}`,
        label: t("palette.openTag", { tag: tag.name }),
        hint: String(tag.count),
        keywords: [tag.name, "tag", "标签", `#${tag.name}`],
        run: () => { useUiStore.getState().openTagIndex(tag.name); closePalette(); },
      });
    }
    return entries;
  }, [wikiNotes, t, closePalette]);

  return useMemo<PaletteCommand[]>(
    () => [
      { id: "new-note", label: t("palette.newNote"), keywords: ["note", "create", "新建"], run: () => { actions.onNewNote(); closePalette(); } },
      { id: "new-folder", label: t("palette.newFolder"), keywords: ["folder", "mkdir", "新建文件夹"], run: () => { actions.onNewFolder(); closePalette(); } },
      { id: "sync-now", label: t("palette.syncNow"), keywords: ["sync", "push", "pull", "同步"], run: () => { syncNow.mutate(); closePalette(); } },
      { id: "checkpoint", label: t("palette.checkpoint"), keywords: ["version", "commit", "保存版本"], run: () => { actions.onRequestCommit?.(); closePalette(); } },
      ...(actions.onRequestGraph ? [{ id: "git-graph", label: t("graph.title"), keywords: ["git", "graph", "history", "提交历史", "Git 历史"], run: () => { actions.onRequestGraph?.(); closePalette(); } }] : []),
      ...(actions.onChangeMode ? [
        { id: "mode-edit", label: t("palette.modeEdit"), keywords: ["edit", "source", "编辑"], run: () => { actions.onChangeMode?.("edit"); closePalette(); } },
        { id: "mode-split", label: t("palette.modeSplit"), keywords: ["split", "编辑预览", "分栏"], run: () => { actions.onChangeMode?.("split"); closePalette(); } },
        { id: "mode-preview", label: t("palette.modePreview"), keywords: ["preview", "阅读", "预览"], run: () => { actions.onChangeMode?.("preview"); closePalette(); } },
      ] : []),
      ...(actions.onInsertCallout ? [{ id: "insert-callout", label: t("palette.insertCallout"), keywords: ["callout", "tip", "warning", "提示", "引用"], run: () => { actions.onInsertCallout?.(); closePalette(); } }] : []),
      { id: "toggle-focus", label: t(focusMode ? "editor.exitFocusMode" : "editor.focusMode"), keywords: ["focus", "zen", "专注", "沉浸"], run: () => { toggleFocusMode(); closePalette(); } },
      { id: "toggle-theme", label: t("palette.toggleTheme"), keywords: ["dark", "light", "theme", "主题"], run: () => { setTheme(theme === "dark" ? "light" : "dark"); closePalette(); } },
      { id: "toggle-language", label: t("palette.toggleLanguage"), keywords: ["language", "english", "中文", "语言"], run: () => { setLocale(locale === "zh-CN" ? "en-US" : "zh-CN"); closePalette(); } },
      ...tagCommands,
    ],
    [t, closePalette, actions, syncNow, theme, locale, focusMode, toggleFocusMode, setTheme, setLocale, tagCommands],
  );
}
