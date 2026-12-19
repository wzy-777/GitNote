import type { ReactNode } from "react";
import { Check, FolderGit2, NotebookPen, Plus } from "lucide-react";
import { messageOf } from "@/api";
import type { SpaceInfo } from "@/api/types";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { flushPendingDrafts } from "@/features/note/utils/draftRegistry";
import { AddRepoDialog } from "@/features/repo/components/AddRepoDialog";
import { isDesktopApp } from "@/platform/runtime";
import { useSpaceListQuery, useSwitchSpaceMutation } from "@/queries/space.queries";
import { useUiStore } from "@/stores/ui.store";
import { useTranslation } from "@/i18n";
import { useAddNotebookSpace } from "../hooks/useAddNotebookSpace";
import { useSpaceRegistration } from "../hooks/useSpaceRegistration";

/** 工作台侧边栏：在目录树下方直接列出笔记空间与同步文件夹，并支持添加笔记空间与登记同步文件夹。 */
export function SpaceSidebarSections() {
  const { t } = useTranslation();
  const { data: spaces = [], error } = useSpaceListQuery();
  const switchSpace = useSwitchSpaceMutation();
  const browsingSpaceId = useUiStore((state) => state.browsingSpaceId);
  const openSpaceBrowser = useUiStore((state) => state.openSpaceBrowser);
  const closeSpaceBrowser = useUiStore((state) => state.closeSpaceBrowser);
  const addNotebook = useAddNotebookSpace();
  const registration = useSpaceRegistration((spaceId) => void openSyncFolder(spaceId));
  const notebooks = spaces.filter((space) => space.kind === "notebook");
  const syncFolders = spaces.filter((space) => space.kind === "syncFolder");

  async function openSyncFolder(spaceId: string) {
    try {
      await flushPendingDrafts();
    } catch {
      return;
    }
    openSpaceBrowser(spaceId);
  }

  function open(space: SpaceInfo): void {
    if (space.kind === "syncFolder") {
      if (space.spaceId) void openSyncFolder(space.spaceId);
      return;
    }
    closeSpaceBrowser();
    if (!space.active) switchSpace.mutate(space);
  }

  return (
    <div className="max-h-56 shrink-0 overflow-y-auto border-t border-border px-2 py-1.5">
      {error ? <p className="px-2 py-1 text-[11px] leading-4 text-danger">{t("spaces.loadFailed", { message: messageOf(error) })}</p> : null}
      <Section label={t("spaces.notebook")} action={<AddNotebookButton onOpen={addNotebook.openDialog} />}>
        {notebooks.map((space) => (
          <SpaceRow key={space.id} space={space} selected={space.active} busy={switchSpace.isPending} onOpen={open} />
        ))}
      </Section>
      <Section label={t("spaces.syncFolder")} action={isDesktopApp() ? <AddSyncFolderButton registration={registration} /> : null}>
        {syncFolders.length === 0 ? (
          <p className="px-2 py-1 text-[11px] text-text-tertiary">{t("spaces.empty")}</p>
        ) : (
          syncFolders.map((space) => (
            <SpaceRow key={space.id} space={space} selected={browsingSpaceId !== null && space.spaceId === browsingSpaceId} busy={false} onOpen={open} />
          ))
        )}
        {registration.message && registration.pendingPath === null ? <p className={`px-2 py-1 text-[11px] leading-4 ${registration.failed ? "text-danger" : "text-text-tertiary"}`}>{registration.message}</p> : null}
      </Section>
      <AddRepoDialog open={addNotebook.open} onClose={addNotebook.closeDialog} onAdded={addNotebook.handleAdded} />
      <AssignDialog registration={registration} />
    </div>
  );
}

function AddNotebookButton({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("spaces.addNotebook")}
      className="flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[11px] text-text-tertiary transition-colors hover:bg-bg-tertiary hover:text-accent"
    >
      <Plus size={12} aria-hidden="true" />
      {t("spaces.addNotebook")}
    </button>
  );
}

function AddSyncFolderButton({ registration }: { registration: ReturnType<typeof useSpaceRegistration> }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={() => void registration.add()}
      disabled={registration.busy}
      aria-label={t("spaces.addSyncFolder")}
      className="flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[11px] text-text-tertiary transition-colors hover:bg-bg-tertiary hover:text-accent disabled:cursor-not-allowed disabled:opacity-60"
    >
      <Plus size={12} aria-hidden="true" />
      {registration.busy ? t("spaces.adding") : t("spaces.addSyncFolder")}
    </button>
  );
}

function AssignDialog({ registration }: { registration: ReturnType<typeof useSpaceRegistration> }) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      open={registration.pendingPath !== null}
      title={t("spaces.assignTitle")}
      busy={registration.busy}
      onConfirm={() => void registration.confirmAssign()}
      onClose={registration.cancelAssign}
    >
      {t("spaces.assignDescription")}
      {registration.failed && registration.message ? <p className="mt-2 text-xs leading-5 text-danger">{registration.message}</p> : null}
    </ConfirmDialog>
  );
}

function Section({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="py-1">
      <div className="flex items-center justify-between gap-1 px-2 pb-1">
        <p className="text-[11px] font-medium uppercase tracking-wide text-text-tertiary">{label}</p>
        {action}
      </div>
      {children}
    </section>
  );
}

function SpaceRow({ space, selected, busy, onOpen }: { space: SpaceInfo; selected: boolean; busy: boolean; onOpen: (space: SpaceInfo) => void }) {
  const { t } = useTranslation();
  const Icon = space.kind === "notebook" ? NotebookPen : FolderGit2;
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      disabled={space.kind === "notebook" && busy}
      onClick={() => onOpen(space)}
      className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors disabled:opacity-60 max-md:min-h-9 ${
        selected ? "text-accent" : "text-text-secondary hover:bg-bg-tertiary hover:text-text-primary"
      }`}
    >
      <Icon size={14} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{space.name}</span>
      {space.active ? <Check size={12} className="shrink-0" aria-label={t("spaces.active")} /> : null}
    </button>
  );
}
