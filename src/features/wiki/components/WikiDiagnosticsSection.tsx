import { useTranslation } from "@/i18n";
import type { NoteNavigationTarget } from "@/stores/session.store";
import type { WikiDiagnostics } from "../utils/diagnostics";

interface WikiDiagnosticsSectionProps {
  diagnostics: WikiDiagnostics;
  onOpen: (path: string, target?: NoteNavigationTarget) => void;
}

/** 全库链接健康（可展开）：未解析双链 / 重复标题 / 孤立笔记。 */
export function WikiDiagnosticsSection({ diagnostics, onOpen }: WikiDiagnosticsSectionProps) {
  const { t } = useTranslation();
  const { unresolved, duplicateTitles, orphans } = diagnostics;
  const clean = unresolved.length === 0 && duplicateTitles.length === 0 && orphans.length === 0;
  return (
    <section>
      <details className="rounded-lg border border-border/70 bg-bg-secondary/50 p-2">
        <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-text-tertiary">
          {t("wiki.diagnosticsTitle")}
        </summary>
        {clean ? <p className="mt-2 text-xs text-text-tertiary">{t("wiki.diagnosticsClean")}</p> : (
          <div className="mt-2 space-y-3 text-xs">
            {unresolved.length > 0 ? (
              <div>
                <p className="mb-1 font-medium text-warning">{t("wiki.diagnosticsUnresolved", { count: unresolved.length })}</p>
                <ul className="space-y-0.5">
                  {unresolved.slice(0, 30).map((item, index) => (
                    <li key={`${item.sourcePath}-${item.target}-${item.line}-${index}`}>
                      <button type="button" className="text-left text-text-secondary hover:text-accent" onClick={() => onOpen(item.sourcePath, { path: item.sourcePath, line: item.line })}>
                        {item.sourceTitle} · {item.target} <span className="text-text-tertiary">L{item.line}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {duplicateTitles.length > 0 ? (
              <div>
                <p className="mb-1 font-medium text-warning">{t("wiki.diagnosticsDuplicate", { count: duplicateTitles.length })}</p>
                <ul className="space-y-0.5">
                  {duplicateTitles.slice(0, 20).map((item) => (
                    <li key={item.title}>
                      <button type="button" className="text-left text-text-secondary hover:text-accent" onClick={() => onOpen(item.paths[0] ?? "", { path: item.paths[0] ?? "" })}>
                        {item.title} <span className="text-text-tertiary">({item.paths.join(" / ")})</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {orphans.length > 0 ? (
              <div>
                <p className="mb-1 font-medium text-text-tertiary">{t("wiki.diagnosticsOrphans", { count: orphans.length })}</p>
                <ul className="space-y-0.5">
                  {orphans.slice(0, 20).map((item) => (
                    <li key={item.path}>
                      <button type="button" className="text-left text-text-secondary hover:text-accent" onClick={() => onOpen(item.path, { path: item.path })}>
                        {item.title} <span className="text-text-tertiary">{item.path}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </details>
    </section>
  );
}
