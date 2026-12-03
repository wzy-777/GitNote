import { FolderGit2, X } from "lucide-react";
import { useSpaceListQuery } from "@/queries/space.queries";
import { useUiStore } from "@/stores/ui.store";
import { useTranslation } from "@/i18n";
import { SpaceFileBrowser } from "./SpaceFileBrowser";

/** 工作台主区域的同步文件夹只读浏览面板：选中同步文件夹时替代笔记编辑器。 */
export function SpaceBrowserPane({ spaceId }: { spaceId: string }) {
  const { t } = useTranslation();
  const { data: spaces = [], isLoading } = useSpaceListQuery();
  const close = useUiStore((state) => state.closeSpaceBrowser);
  const space = spaces.find((item) => item.id === spaceId || item.spaceId === spaceId) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 max-md:hidden">
        <FolderGit2 size={15} className="shrink-0 text-text-tertiary" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{space?.name ?? t("spaces.syncFolder")}</span>
        <button type="button" onClick={close} aria-label={t("common.close")} className="rounded p-1 text-text-tertiary transition-colors hover:bg-bg-secondary hover:text-text-primary">
          <X size={15} aria-hidden="true" />
        </button>
      </header>
      {space ? (
        <SpaceFileBrowser key={space.id} space={space} />
      ) : (
        <p className="p-4 text-xs text-text-tertiary">{isLoading ? t("common.loading") : t("spaces.browserUnavailable")}</p>
      )}
    </div>
  );
}
