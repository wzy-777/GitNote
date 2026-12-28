import { useTranslation } from "@/i18n";
import type { TranslationKey } from "@/i18n/messages";
import {
  UPDATE_SOURCE_OPTIONS,
  useUpdateSourceStore,
} from "@/stores/update-source.store";
import type { UpdateSourcePreference } from "@/stores/update-source.store";

const SELECT_CLASS =
  "shrink-0 rounded-md border border-border bg-bg-primary px-2 py-1 text-xs text-text-primary outline-none focus:border-accent";

const SOURCE_LABEL_KEYS: Record<UpdateSourcePreference, TranslationKey> = {
  auto: "update.sourceAuto",
  github: "update.sourceGithub",
  gitee: "update.sourceGitee",
};

/** 设置页「软件更新」：更新源偏好（自动测速 / 固定 GitHub / 固定 Gitee），下次检查生效。 */
export function UpdateSourceSelect() {
  const { t } = useTranslation();
  const source = useUpdateSourceStore((s) => s.source);
  const setSource = useUpdateSourceStore((s) => s.setSource);

  return (
    <section className="rounded-lg border border-border bg-bg-primary p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor="update-source" className="text-sm font-medium text-text-primary">
            {t("update.sourceLabel")}
          </label>
          <p className="mt-0.5 text-xs leading-5 text-text-secondary">{t("update.sourceDescription")}</p>
        </div>
        <select
          id="update-source"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          className={SELECT_CLASS}
        >
          {UPDATE_SOURCE_OPTIONS.map((option) => (
            <option key={option} value={option}>{t(SOURCE_LABEL_KEYS[option])}</option>
          ))}
        </select>
      </div>
    </section>
  );
}
