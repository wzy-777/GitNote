import { Timer } from "lucide-react";
import { useTranslation } from "@/i18n";
import {
  AUTO_HISTORY_RESET_OPTIONS,
  AUTO_SYNC_OPTIONS,
  useAutoMaintenanceStore,
} from "@/stores/auto-maintenance.store";

const SELECT_CLASS =
  "shrink-0 rounded-md border border-border bg-bg-primary px-2 py-1 text-xs text-text-primary outline-none focus:border-accent";

/** 设置 → 通用：自动同步与自动重置历史的间隔（作用于当前活动仓库）。 */
export function AutomationSettings() {
  const { t } = useTranslation();
  const autoSyncMinutes = useAutoMaintenanceStore((s) => s.autoSyncMinutes);
  const autoHistoryResetDays = useAutoMaintenanceStore((s) => s.autoHistoryResetDays);
  const setAutoSyncMinutes = useAutoMaintenanceStore((s) => s.setAutoSyncMinutes);
  const setAutoHistoryResetDays = useAutoMaintenanceStore((s) => s.setAutoHistoryResetDays);

  return (
    <section className="space-y-3 rounded-lg border border-border bg-bg-secondary/40 p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Timer size={15} className="text-accent" />
        {t("settings.automationTitle")}
      </h3>
      <SettingRow
        id="auto-sync-interval"
        label={t("settings.autoSyncLabel")}
        description={t("settings.autoSyncDescription")}
        value={autoSyncMinutes}
        options={AUTO_SYNC_OPTIONS.map((minutes) => ({
          value: minutes,
          label: minutes === 0 ? t("settings.automationOff") : t("settings.everyMinutes", { count: minutes }),
        }))}
        onChange={setAutoSyncMinutes}
      />
      <SettingRow
        id="auto-history-reset-interval"
        label={t("settings.autoHistoryResetLabel")}
        description={t("settings.autoHistoryResetDescription")}
        value={autoHistoryResetDays}
        options={AUTO_HISTORY_RESET_OPTIONS.map((days) => ({
          value: days,
          label: days === 0 ? t("settings.automationOff") : t("settings.everyDays", { count: days }),
        }))}
        onChange={setAutoHistoryResetDays}
      />
    </section>
  );
}

interface SettingRowProps {
  id: string;
  label: string;
  description: string;
  value: number;
  options: ReadonlyArray<{ value: number; label: string }>;
  onChange: (value: number) => void;
}

function SettingRow({ id, label, description, value, options, onChange }: SettingRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border border-border bg-bg-primary/60 px-3 py-2.5">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium text-text-primary">{label}</label>
        <p className="mt-0.5 text-xs leading-5 text-text-secondary">{description}</p>
      </div>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className={SELECT_CLASS}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </div>
  );
}
