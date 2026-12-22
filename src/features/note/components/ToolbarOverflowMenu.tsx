import { ArrowLeftRight, ChevronLeft, ChevronRight, Download, Ellipsis, FolderInput, Palette, Printer, Tags, Wand2 } from "lucide-react";
import { useTranslation } from "@/i18n";
import { useAiToolbarAction, type AiToolbarAction } from "@/features/ai/hooks/useAiToolbarAction";
import { NoteThemeOptions } from "./NoteThemePicker";
import { ToolbarMenu, type ToolbarMenuEntry, type ToolbarMenuItem } from "@/components/molecules/ToolbarMenu";

interface ToolbarOverflowMenuProps {
  richText: boolean;
  hasConvert: boolean;
  isPdfAvailable: boolean;
  onWiki: () => void;
  onAi?: (() => void) | undefined;
  onExportPdf?: (() => void) | undefined;
  onExportMarkdown?: (() => void) | undefined;
  onConvert?: (() => void) | undefined;
  /** 富文本 → Markdown（可逆转换，无需确认对话框） */
  onConvertToMarkdown?: (() => void) | undefined;
  onMove: () => void;
  /** 移动端把后退/前进收进菜单，给标题输入让出空间。 */
  onGoBack?: (() => void) | undefined;
  onGoForward?: (() => void) | undefined;
  canGoBack?: boolean | undefined;
  canGoForward?: boolean | undefined;
}

type Translator = ReturnType<typeof useTranslation>["t"];

/** 中频工具组：主题 / 双链 / AI，主题项展开为面板内子视图，复用 NoteThemePicker 的选项列表。 */
function toolEntries(props: ToolbarOverflowMenuProps, ai: AiToolbarAction, t: Translator): ToolbarMenuEntry[] {
  const { onWiki, onAi } = props;
  const items: ToolbarMenuItem[] = [
    ...(props.onGoBack && props.canGoBack ? [{ key: "goBack", icon: ChevronLeft, label: t("note.goBack"), onSelect: props.onGoBack }] : []),
    ...(props.onGoForward && props.canGoForward ? [{ key: "goForward", icon: ChevronRight, label: t("note.goForward"), onSelect: props.onGoForward }] : []),
    { key: "theme", icon: Palette, label: t("note.theme"), submenu: (close) => <NoteThemeOptions onPicked={close} /> },
    { key: "wiki", icon: Tags, label: t("wiki.title"), onSelect: onWiki },
  ];
  if (onAi) items.push(aiEntry(ai, t));
  return items;
}

/** AI 菜单项：未配置时把引导文案放到 hint，点击进设置。 */
function aiEntry(ai: AiToolbarAction, t: Translator): ToolbarMenuItem {
  return { key: "ai", icon: Wand2, label: t("ai.title"), hint: ai.configured ? undefined : ai.label, onSelect: ai.action };
}

/** 低频导出 / 转换操作。 */
function exportEntries(props: ToolbarOverflowMenuProps, t: Translator): ToolbarMenuEntry[] {
  const { richText, hasConvert, isPdfAvailable, onExportPdf, onExportMarkdown, onConvert, onConvertToMarkdown } = props;
  return [
    ...(isPdfAvailable && onExportPdf ? [{ key: "exportPdf", icon: Printer, label: t("note.exportPdf"), onSelect: onExportPdf }] : []),
    ...(onExportMarkdown ? [{ key: "exportMarkdown", icon: Download, label: t("richtext.exportMarkdown"), onSelect: onExportMarkdown }] : []),
    ...(!richText && hasConvert && onConvert ? [{ key: "convert", icon: ArrowLeftRight, label: t("note.convertToRichText"), onSelect: onConvert }] : []),
    ...(richText && onConvertToMarkdown ? [{ key: "convertToMarkdown", icon: ArrowLeftRight, label: t("richtext.convertToMarkdown"), onSelect: onConvertToMarkdown }] : []),
  ];
}

/** 低频文件操作组：导出 / 转换 / 移动。 */
function fileEntries(props: ToolbarOverflowMenuProps, t: Translator): ToolbarMenuEntry[] {
  const { onMove } = props;
  return [
    ...exportEntries(props, t),
    { key: "move", icon: FolderInput, label: t("note.moving"), onSelect: onMove },
  ];
}

/** 工具栏溢出菜单：中频工具（主题 / 双链 / AI）与低频文件操作分组收进「⋯」，顶栏只留高频控件。 */
export function ToolbarOverflowMenu(props: ToolbarOverflowMenuProps) {
  const { t } = useTranslation();
  const ai = useAiToolbarAction(props.onAi ?? (() => undefined));
  const entries: ToolbarMenuEntry[] = [...toolEntries(props, ai, t), { type: "divider" }, ...fileEntries(props, t)];
  return <ToolbarMenu icon={Ellipsis} label={t("note.more")} entries={entries} />;
}
