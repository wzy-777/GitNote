import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { IconButton } from "@/components/atoms/IconButton";
import { RemoteRepoPickerDialog } from "@/features/repo/components/RemoteRepoPickerDialog";
import { useTranslation } from "@/i18n";
import { AccountSettings } from "./AccountSettings";
import { RepoManager } from "./RepoManager";

/** 设置页「账户与仓库」合并分区：托管账号凭证在上，活动仓库管理在下。 */
export function AccountRepoManager() {
  const { t } = useTranslation();
  const [pickerOpen, setPickerOpen] = useState(false);
  return (
    <div className="flex flex-col gap-8">
      <SettingsBlock headingId="settings-account-heading" title={t("settings.account")}>
        <AccountSettings />
      </SettingsBlock>
      <SettingsBlock
        headingId="settings-repositories-heading"
        title={t("settings.sectionRepositories")}
        action={
          <IconButton
            icon={Plus}
            label={t("repo.addRemote")}
            size="sm"
            onClick={() => setPickerOpen(true)}
          />
        }
      >
        <RepoManager />
      </SettingsBlock>
      <RemoteRepoPickerDialog open={pickerOpen} onClose={() => setPickerOpen(false)} />
    </div>
  );
}

interface SettingsBlockProps {
  headingId: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}

function SettingsBlock({ headingId, title, action, children }: SettingsBlockProps) {
  return (
    <section aria-labelledby={headingId}>
      <div className="mb-3 flex items-center gap-1.5">
        <h3 id={headingId} className="text-sm font-semibold text-text-primary">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
