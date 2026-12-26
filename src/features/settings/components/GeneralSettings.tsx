import { useTranslation } from "@/i18n";
import { isDesktopApp } from "@/platform/runtime";
import { AutomationSettings } from "./AutomationSettings";
import { CaptureSettings } from "./CaptureSettings";
import { LanguageSettings } from "./LanguageSettings";
import { StartupSettings } from "./StartupSettings";

/** 设置 → 通用：快速捕捉、界面语言、自动化；桌面端额外包含开机自启动。 */
export function GeneralSettings() {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <CaptureSettings />
      <section className="space-y-3 rounded-lg border border-border bg-bg-secondary/40 p-4">
        <div>
          <h3 className="text-sm font-semibold">{t("settings.language")}</h3>
          <p className="mt-1 text-xs text-text-secondary">{t("settings.languageDescription")}</p>
        </div>
        <LanguageSettings />
      </section>
      {isDesktopApp() ? <StartupSettings /> : null}
      <AutomationSettings />
    </div>
  );
}
