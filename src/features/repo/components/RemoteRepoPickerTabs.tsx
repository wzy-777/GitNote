import { useTranslation } from "@/i18n";

export type RepoPickerMode = "remote" | "create";

interface RemoteRepoPickerTabsProps {
  mode: RepoPickerMode;
  busy: boolean;
  onChange: (mode: RepoPickerMode) => void;
}

/** 添加仓库弹窗的模式切换：从账号选择 / 新建仓库。 */
export function RemoteRepoPickerTabs({ mode, busy, onChange }: RemoteRepoPickerTabsProps) {
  const { t } = useTranslation();
  const tabs: Array<{ id: RepoPickerMode; label: string }> = [
    { id: "remote", label: t("repo.remoteFromAccount") },
    { id: "create", label: t("repo.create") },
  ];
  return (
    <div
      className="flex overflow-hidden rounded-md border border-bg-secondary text-sm"
      role="tablist"
      aria-label={t("repo.addMethod")}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === mode}
          disabled={busy}
          className={`flex-1 px-3 py-1.5 disabled:opacity-60 ${
            tab.id === mode ? "bg-accent text-white" : "text-text-secondary"
          }`}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
