import { useEffect } from "react";
import { CircleAlert, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { IntegrityIssue, IntegrityReport, IntegritySeverity, RepoInfo } from "@/api/types";
import { Button } from "@/components/atoms/Button";
import { Modal } from "@/components/molecules/Modal";
import { useTranslation } from "@/i18n";
import type { TranslationKey } from "@/i18n/messages";
import { useRepoIntegrity } from "../hooks/useRepoIntegrity";

const SEVERITY_META: Record<IntegritySeverity, { icon: LucideIcon; labelKey: TranslationKey; tone: string }> = {
  error: { icon: CircleAlert, labelKey: "repo.integritySeverityError", tone: "border-red-500/40 bg-red-500/5" },
  warning: { icon: TriangleAlert, labelKey: "repo.integritySeverityWarning", tone: "border-amber-500/40 bg-amber-500/5" },
  info: { icon: Info, labelKey: "repo.integritySeverityInfo", tone: "border-border bg-bg-tertiary" },
};

interface RepoIntegrityDialogProps {
  /** 要检查的仓库；null 时弹窗关闭 */
  repo: RepoInfo | null;
  onClose: () => void;
}

/** 仓库完整性检查弹窗：打开即只读检查所选仓库的 Git 对象、索引、远端与磁盘权限。 */
export function RepoIntegrityDialog({ repo, onClose }: RepoIntegrityDialogProps) {
  const { t } = useTranslation();
  const check = useRepoIntegrity(repo?.id);
  const { mutate } = check;
  useEffect(() => {
    if (repo) mutate();
  }, [repo, mutate]);

  return (
    <Modal
      open={repo !== null}
      title={`${t("repo.integrity")}${repo ? ` · ${repo.name}` : ""}`}
      onClose={onClose}
    >
      <p className="mb-3 text-xs text-text-secondary">{t("repo.integrityDescription")}</p>
      <div role="status" aria-live="polite">
        <IntegrityResult
          report={check.data}
          pending={check.isPending}
          failed={check.isError}
          onRetry={() => mutate()}
        />
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" onClick={onClose}>{t("common.close")}</Button>
      </div>
    </Modal>
  );
}

interface IntegrityResultProps {
  report: IntegrityReport | undefined;
  pending: boolean;
  failed: boolean;
  onRetry: () => void;
}

function IntegrityResult({ report, pending, failed, onRetry }: IntegrityResultProps) {
  const { t } = useTranslation();
  if (pending) return <p className="text-xs text-text-secondary">{t("repo.integrityChecking")}</p>;
  if (failed) {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-text-secondary">{t("repo.integrityFailed")}</p>
        <Button variant="ghost" onClick={onRetry}>{t("common.retry")}</Button>
      </div>
    );
  }
  if (!report) return null;
  if (report.issues.length === 0) {
    return <p className="text-xs text-text-secondary">{t("repo.integrityHealthy")}</p>;
  }
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-text-primary">
        {t(report.ok ? "repo.integrityWarningsOnly" : "repo.integrityIssues", { count: report.issues.length })}
      </p>
      <ul className="space-y-2">
        {report.issues.map((issue) => (
          <IssueRow key={`${issue.code}-${issue.message}`} issue={issue} />
        ))}
      </ul>
    </div>
  );
}

function IssueRow({ issue }: { issue: IntegrityIssue }) {
  const { t } = useTranslation();
  const meta = SEVERITY_META[issue.severity];
  const Icon = meta.icon;
  return (
    <li className={`rounded-md border px-3 py-2 ${meta.tone}`}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
        <Icon size={13} />
        {t(meta.labelKey)} · {issue.code}
      </p>
      <p className="mt-1 text-xs text-text-secondary">{issue.message}</p>
      <p className="mt-1 text-xs text-text-tertiary">{t("repo.integrityFix", { hint: issue.fixHint })}</p>
    </li>
  );
}
