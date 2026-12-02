import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { Check, FolderGit2, NotebookPen } from "lucide-react";
import type { SpaceInfo } from "@/api/types";
import { useSpaceListQuery, useSwitchSpaceMutation } from "@/queries/space.queries";
import { useTranslation } from "@/i18n";

/** 工作台侧边栏：在目录树下方直接列出笔记空间与同步文件夹。 */
export function SpaceSidebarSections() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: spaces = [] } = useSpaceListQuery();
  const switchSpace = useSwitchSpaceMutation();
  const notebooks = spaces.filter((space) => space.kind === "notebook");
  const syncFolders = spaces.filter((space) => space.kind === "syncFolder");

  function open(space: SpaceInfo): void {
    if (space.kind === "syncFolder") {
      navigate("/spaces", { state: { spaceId: space.id } });
      return;
    }
    if (!space.active) switchSpace.mutate(space);
  }

  return (
    <div className="max-h-56 shrink-0 overflow-y-auto border-t border-border px-2 py-1.5">
      <Section label={t("spaces.notebook")}>
        {notebooks.map((space) => (
          <SpaceRow key={space.id} space={space} busy={switchSpace.isPending} onOpen={open} />
        ))}
      </Section>
      <Section label={t("spaces.syncFolder")}>
        {syncFolders.length === 0 ? (
          <p className="px-2 py-1 text-[11px] text-text-tertiary">{t("spaces.empty")}</p>
        ) : (
          syncFolders.map((space) => (
            <SpaceRow key={space.id} space={space} busy={switchSpace.isPending} onOpen={open} />
          ))
        )}
      </Section>
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="py-1">
      <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-text-tertiary">{label}</p>
      {children}
    </section>
  );
}

function SpaceRow({ space, busy, onOpen }: { space: SpaceInfo; busy: boolean; onOpen: (space: SpaceInfo) => void }) {
  const { t } = useTranslation();
  const Icon = space.kind === "notebook" ? NotebookPen : FolderGit2;
  return (
    <button
      type="button"
      aria-current={space.active ? "true" : undefined}
      disabled={space.kind === "notebook" && busy}
      onClick={() => onOpen(space)}
      className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors disabled:opacity-60 max-md:min-h-9 ${
        space.active ? "text-accent" : "text-text-secondary hover:bg-bg-tertiary hover:text-text-primary"
      }`}
    >
      <Icon size={14} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{space.name}</span>
      {space.active ? <Check size={12} className="shrink-0" aria-label={t("spaces.active")} /> : null}
    </button>
  );
}
