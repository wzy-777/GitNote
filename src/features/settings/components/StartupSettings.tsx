import { Power } from "lucide-react";
import { messageOf } from "@/api";
import { useTranslation } from "@/i18n";
import { useAutostartSetting } from "../hooks/useAutostartSetting";
import { SettingsToggle } from "./SettingsToggle";

/** 设置 → 通用：开机自启动开关（桌面端）。 */
export function StartupSettings() {
  const { t } = useTranslation();
  const { status, setEnabled } = useAutostartSetting();
  const enabled = status.data === true;
  const loading = status.isLoading;
  const error = setEnabled.error ?? status.error;

  return (
    <section className="space-y-4 rounded-lg border border-border bg-bg-secondary/40 p-4">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Power size={15} className="text-accent" />
          {t("settings.startupTitle")}
        </h3>
        <p className="mt-1 text-xs text-text-secondary">{t("settings.startupDescription")}</p>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-bg-primary/60 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-primary">{t("settings.autostartLabel")}</p>
          <p className="mt-0.5 text-xs text-text-secondary">
            {loading ? t("common.loading") : enabled ? t("settings.autostartOn") : t("settings.autostartOff")}
          </p>
        </div>
        <SettingsToggle
          checked={enabled}
          disabled={loading || setEnabled.isPending}
          label={t("settings.autostartLabel")}
          onChange={(next) => setEnabled.mutate(next)}
        />
      </div>
      {error ? <p className="text-xs text-danger">{messageOf(error)}</p> : null}
    </section>
  );
}
