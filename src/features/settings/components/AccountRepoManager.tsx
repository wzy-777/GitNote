import type { ReactNode } from "react";
import { useTranslation } from "@/i18n";
import { AccountSettings } from "./AccountSettings";
import { RepoManager } from "./RepoManager";

/** 设置页「账户与仓库」合并分区：托管账号凭证在上，活动仓库管理在下。 */
export function AccountRepoManager() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-8">
      <SettingsBlock headingId="settings-account-heading" title={t("settings.account")}>
        <AccountSettings />
      </SettingsBlock>
      <SettingsBlock headingId="settings-repositories-heading" title={t("settings.sectionRepositories")}>
        <RepoManager />
      </SettingsBlock>
    </div>
  );
}

interface SettingsBlockProps {
  headingId: string;
  title: string;
  children: ReactNode;
}

function SettingsBlock({ headingId, title, children }: SettingsBlockProps) {
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="mb-3 text-sm font-semibold text-text-primary">{title}</h3>
      {children}
    </section>
  );
}
