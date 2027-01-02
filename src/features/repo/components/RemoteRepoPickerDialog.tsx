import { useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { Modal } from "@/components/molecules/Modal";
import { useTranslation } from "@/i18n";
import { useRemoteRepoPicker } from "../hooks/useRemoteRepoPicker";
import { RemoteRepoCreatePanel } from "./RemoteRepoCreatePanel";
import { RemoteRepoList } from "./RemoteRepoList";
import { RemoteRepoPickerTabs, type RepoPickerMode } from "./RemoteRepoPickerTabs";

interface RemoteRepoPickerDialogProps {
  open: boolean;
  onClose: () => void;
}

type Picker = ReturnType<typeof useRemoteRepoPicker>;

/** 添加仓库弹窗：默认从已登录账号多选绑定，也可切换到「新建仓库」页。 */
export function RemoteRepoPickerDialog({ open, onClose }: RemoteRepoPickerDialogProps) {
  if (!open) return null;
  return <PickerDialogContent onClose={onClose} />;
}

function PickerDialogContent({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const picker = useRemoteRepoPicker(onClose);
  const [mode, setMode] = useState<RepoPickerMode>("remote");
  return (
    <Modal open title={t("repo.remoteTitle")} onClose={picker.close} className="max-w-lg">
      <div className="flex flex-col gap-3">
        <RemoteRepoPickerTabs mode={mode} busy={picker.binding.busy} onChange={setMode} />
        {mode === "create" ? (
          <RemoteRepoCreatePanel onClose={picker.close} />
        ) : (
          <>
            <p className="text-sm text-text-secondary">{t("repo.remoteDescription")}</p>
            <PickerBody picker={picker} />
            <PickerFeedback picker={picker} />
            <PickerFooter picker={picker} />
          </>
        )}
      </div>
    </Modal>
  );
}

function PickerBody({ picker }: { picker: Picker }) {
  const { t } = useTranslation();
  if (picker.authLoading) return <StatusBox>{t("repo.remoteLoading")}</StatusBox>;
  if (!picker.hasProvider) return <StatusBox>{t("repo.remoteNoAccount")}</StatusBox>;
  return (
    <>
      {picker.providers.length > 1 && <ProviderTabs picker={picker} />}
      <div className="flex items-center gap-2">
        <input
          autoFocus
          value={picker.selection.search}
          onChange={(event) => picker.selection.setSearch(event.target.value)}
          placeholder={t("repo.remoteSearch")}
          aria-label={t("repo.remoteSearch")}
          className="min-w-0 flex-1 rounded-md border border-bg-secondary bg-bg-primary px-3 py-2 text-sm outline-none focus:border-accent"
        />
        <IconButton
          icon={RefreshCw}
          label={t("repo.remoteRefresh")}
          size="sm"
          onClick={picker.refresh}
          disabled={picker.loading || picker.fetching || picker.binding.busy}
        />
      </div>
      <PickerList picker={picker} />
    </>
  );
}

function ProviderTabs({ picker }: { picker: Picker }) {
  const { t } = useTranslation();
  return (
    <div
      className="flex overflow-hidden rounded-md border border-bg-secondary text-sm"
      role="tablist"
      aria-label={t("repo.platform")}
    >
      {picker.providers.map((provider) => {
        const active = provider.id === picker.activeProviderId;
        return (
          <button
            key={provider.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={picker.binding.busy}
            className={`flex-1 px-3 py-1.5 disabled:opacity-60 ${active ? "bg-accent text-white" : "text-text-secondary"}`}
            onClick={() => picker.selectProvider(provider.id)}
          >
            {provider.displayName}
          </button>
        );
      })}
    </div>
  );
}

function PickerList({ picker }: { picker: Picker }) {
  const { t } = useTranslation();
  if (picker.loading) return <StatusBox>{t("repo.remoteLoading")}</StatusBox>;
  if (picker.loadError) return <LoadError picker={picker} />;
  if (picker.options.length === 0) {
    const message = picker.selection.search.trim() && picker.remoteCount > 0
      ? t("repo.remoteNoMatch")
      : t("repo.remoteEmpty");
    return <StatusBox>{message}</StatusBox>;
  }
  return (
    <RemoteRepoList
      options={picker.options}
      selected={picker.selection.selected}
      disabled={picker.binding.busy}
      onToggle={picker.selection.toggle}
    />
  );
}

function LoadError({ picker }: { picker: Picker }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-md border border-border bg-bg-secondary/50 p-4 text-center">
      <p className="text-xs text-danger">{picker.loadError}</p>
      {picker.authErrorName && (
        <p className="mt-1 text-xs text-text-tertiary">
          {t("repo.remoteAuthHint", { provider: picker.authErrorName })}
        </p>
      )}
      <Button
        variant="ghost"
        className="mt-3 border border-border text-xs"
        disabled={picker.fetching}
        onClick={picker.refresh}
      >
        {t("common.retry")}
      </Button>
    </div>
  );
}

function PickerFeedback({ picker }: { picker: Picker }) {
  const { t } = useTranslation();
  const { failures, addedCount, error } = picker.selection;
  return (
    <>
      {error && <p className="text-xs text-danger">{error}</p>}
      {failures.length > 0 && (
        <div className="rounded-md border border-border bg-bg-secondary/50 p-2.5 text-xs" role="alert">
          <p className="text-text-secondary">
            {t("repo.remoteResult", { added: addedCount, failed: failures.length })}
          </p>
          <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto text-danger">
            {failures.map((failure) => (
              <li key={failure.name} className="break-words">
                {failure.name}: {failure.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function PickerFooter({ picker }: { picker: Picker }) {
  const { t } = useTranslation();
  const { progress, busy } = picker.binding;
  const { selectedCount, addedCount, failures } = picker.selection;
  const showClose = addedCount > 0 || failures.length > 0;
  let hint = "";
  if (progress) {
    hint = t("repo.remoteProgress", {
      current: progress.current,
      total: progress.total,
      name: progress.name,
    });
  } else if (picker.hasProvider) {
    hint = t("repo.remoteSelected", { count: selectedCount });
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
      <p className="min-w-0 text-xs text-text-tertiary">{hint}</p>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" className="border border-border" onClick={picker.close} disabled={busy}>
          {showClose ? t("common.close") : t("common.cancel")}
        </Button>
        {picker.hasProvider && (
          <Button onClick={picker.addSelected} disabled={busy || picker.loading || selectedCount === 0}>
            {busy ? t("repo.remoteAdding") : t("repo.remoteAdd")}
          </Button>
        )}
      </div>
    </div>
  );
}

function StatusBox({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-bg-secondary/50 px-4 py-6 text-center text-xs text-text-tertiary">
      {children}
    </div>
  );
}
