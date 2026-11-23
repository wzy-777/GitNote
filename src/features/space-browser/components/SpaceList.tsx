import { Check, FolderGit2, NotebookPen, Plus } from "lucide-react";
import type { SpaceInfo } from "@/api/types";
import { useTranslation } from "@/i18n";
import type { TranslationKey } from "@/i18n/messages";

interface SpaceListProps {
  spaces: SpaceInfo[];
  selectedId: string | null;
  adding: boolean;
  /** 目录选择是桌面端能力；移动端隐藏添加入口。 */
  canAdd: boolean;
  onSelect: (space: SpaceInfo) => void;
  onAdd: () => void;
}

/** 空间列表：笔记空间与同步文件夹分组展示，身份状态可见。 */
export function SpaceList({ spaces, selectedId, adding, canAdd, onSelect, onAdd }: SpaceListProps) {
  const { t } = useTranslation();
  const notebooks = spaces.filter((space) => space.kind === "notebook");
  const syncFolders = spaces.filter((space) => space.kind === "syncFolder");

  return (
    <aside className="flex min-h-0 w-full shrink-0 flex-col border-b border-border bg-bg-tertiary/40 max-lg:max-h-56 lg:w-72 lg:border-b-0 lg:border-r">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="text-xs font-medium text-text-secondary">{t("spaces.title")}</span>
        {canAdd ? (
          <button
            type="button"
            onClick={onAdd}
            disabled={adding}
            aria-label={t("spaces.addSyncFolder")}
            className="flex items-center gap-1 rounded-md border border-border bg-bg-primary px-2 py-1 text-xs text-text-secondary transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-60 max-md:min-h-9"
          >
            <Plus size={13} aria-hidden="true" />
            {adding ? t("spaces.adding") : t("spaces.addSyncFolder")}
          </button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        <SectionLabel>{t("spaces.notebook")}</SectionLabel>
        {notebooks.map((space) => (
          <SpaceRow key={space.id} space={space} selected={space.id === selectedId} onSelect={onSelect} />
        ))}
        <SectionLabel>{t("spaces.syncFolder")}</SectionLabel>
        {syncFolders.length === 0 ? (
          <p className="px-2 py-3 text-xs leading-5 text-text-tertiary">{t("spaces.emptyHint")}</p>
        ) : (
          syncFolders.map((space) => (
            <SpaceRow key={space.id} space={space} selected={space.id === selectedId} onSelect={onSelect} />
          ))
        )}
      </div>
    </aside>
  );
}

function SectionLabel({ children }: { children: string }) {
  return <p className="px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wide text-text-tertiary">{children}</p>;
}

function SpaceRow({ space, selected, onSelect }: { space: SpaceInfo; selected: boolean; onSelect: (space: SpaceInfo) => void }) {
  const { t } = useTranslation();
  const Icon = space.kind === "notebook" ? NotebookPen : FolderGit2;
  const identity = identityLabel(space, t);
  return (
    <button
      type="button"
      onClick={() => onSelect(space)}
      aria-current={selected ? "true" : undefined}
      className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors max-md:min-h-10 ${
        selected ? "bg-bg-primary text-accent shadow-sm" : "text-text-secondary hover:bg-bg-primary/70"
      }`}
    >
      <Icon size={15} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{space.name}</span>
        {identity ? <span className="block truncate text-[11px] text-text-tertiary">{identity}</span> : null}
      </span>
      {space.active ? <Check size={13} className="shrink-0" aria-label={t("spaces.active")} /> : null}
    </button>
  );
}

function identityLabel(space: SpaceInfo, t: (key: TranslationKey) => string): string | null {
  if (space.kind === "notebook") return null;
  switch (space.identity) {
    case "valid":
      return t("spaces.identityValid");
    case "missing":
      return t("spaces.identityMissing");
    case "invalid":
      return t("spaces.identityInvalid");
    default:
      return t("spaces.identityUnavailable");
  }
}
