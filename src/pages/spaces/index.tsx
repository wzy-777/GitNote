import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ArrowLeft, NotebookPen } from "lucide-react";
import { messageOf } from "@/api";
import type { SpaceInfo } from "@/api/types";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { SpaceFileBrowser } from "@/features/space-browser/components/SpaceFileBrowser";
import { SpaceList } from "@/features/space-browser/components/SpaceList";
import { useSpaceRegistration } from "@/features/space-browser/hooks/useSpaceRegistration";
import { useSpaceListQuery, useSwitchSpaceMutation } from "@/queries/space.queries";
import { isDesktopApp } from "@/platform/runtime";
import { useTranslation } from "@/i18n";

/** 空间工作台：笔记空间与普通 Git 同步文件夹并列管理。 */
export function SpacesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { data: spaces = [], isLoading, error } = useSpaceListQuery();
  const switchSpace = useSwitchSpaceMutation();
  const requestedId = (location.state as { spaceId?: string } | null)?.spaceId ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(requestedId);
  const registration = useSpaceRegistration(setSelectedId);
  const selected = resolveSelected(spaces, selectedId);

  async function openNotebook(space: SpaceInfo) {
    await switchSpace.mutateAsync(space);
    navigate("/workspace");
  }

  return (
    <div data-tauri-drag-region className="flex h-dvh min-h-0 flex-col overflow-hidden bg-bg-primary text-text-primary">
      <SpacesHeader onBack={() => navigate("/workspace")} />
      <SpacesBanners message={registration.message} error={error} />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <SpaceList
          spaces={spaces}
          selectedId={selected?.id ?? null}
          adding={registration.busy}
          canAdd={isDesktopApp()}
          onSelect={(space) => setSelectedId(space.id)}
          onAdd={() => void registration.add()}
        />
        <SpacesMain
          selected={selected}
          loading={isLoading}
          busy={switchSpace.isPending}
          onOpenNotebook={(space) => void openNotebook(space)}
        />
      </div>
      <AssignDialog registration={registration} />
    </div>
  );
}

function resolveSelected(spaces: SpaceInfo[], selectedId: string | null): SpaceInfo | null {
  const picked = spaces.find((space) => space.id === selectedId);
  if (picked) return picked;
  return (
    spaces.find((space) => space.active && space.kind === "syncFolder") ??
    spaces.find((space) => space.kind === "syncFolder") ??
    null
  );
}

function SpacesBanners({ message, error }: { message: string | null; error: unknown }) {
  const { t } = useTranslation();
  return (
    <>
      {message ? <Banner tone="muted">{message}</Banner> : null}
      {error ? <Banner tone="danger">{t("spaces.loadFailed", { message: messageOf(error) })}</Banner> : null}
    </>
  );
}

function SpacesMain({ selected, loading, busy, onOpenNotebook }: { selected: SpaceInfo | null; loading: boolean; busy: boolean; onOpenNotebook: (space: SpaceInfo) => void }) {
  if (loading) return <Placeholder />;
  if (!selected) return <Placeholder />;
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      {selected.kind === "notebook" ? <NotebookDetail space={selected} busy={busy} onOpen={() => onOpenNotebook(selected)} /> : null}
      {selected.kind === "syncFolder" ? <SpaceFileBrowser key={selected.id} space={selected} /> : null}
    </main>
  );
}

function SpacesHeader({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
      <button type="button" onClick={onBack} aria-label={t("spaces.backToWorkspace")} className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary max-md:min-h-9">
        <ArrowLeft size={15} aria-hidden="true" />
        {t("spaces.backToWorkspace")}
      </button>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-semibold">{t("spaces.title")}</h1>
        <p className="truncate text-[11px] text-text-tertiary">{t("spaces.subtitle")}</p>
      </div>
    </header>
  );
}

function Banner({ tone, children }: { tone: "muted" | "danger"; children: string }) {
  return <div className={`shrink-0 border-b border-border px-4 py-2 text-xs ${tone === "danger" ? "text-danger" : "bg-bg-secondary text-text-secondary"}`}>{children}</div>;
}

function NotebookDetail({ space, busy, onOpen }: { space: SpaceInfo; busy: boolean; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <NotebookPen size={36} className="text-text-tertiary" aria-hidden="true" />
      <div>
        <p className="text-sm font-medium">{space.name}</p>
        <p className="mt-1 max-w-sm text-xs leading-5 text-text-secondary">{t("spaces.notebookHint")}</p>
      </div>
      <button type="button" onClick={onOpen} disabled={busy} className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:brightness-95 disabled:opacity-60 max-md:min-h-10">
        {t("spaces.openNotebook")}
      </button>
    </div>
  );
}

function Placeholder() {
  const { t } = useTranslation();
  return <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-xs text-text-tertiary">{t("spaces.selectHint")}</div>;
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
    </ConfirmDialog>
  );
}
