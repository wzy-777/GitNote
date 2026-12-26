import type { RepoInfo } from "@/api/types";
import { useTranslation } from "@/i18n";
import { useRepoSize } from "../hooks/useRepoSize";
import { formatRepoSize } from "../utils/repoSize";

/** 平台展示名（品牌名不翻译）；未知 id 原样展示，后端新增平台时不会留空。 */
const PROVIDER_LABELS: Record<string, string> = { github: "GitHub", gitee: "Gitee" };

interface RepoRowProps {
  repo: RepoInfo;
  isActive: boolean;
  activating: boolean;
  onActivate: () => void;
  onCheck: () => void;
  onResetHistory: () => void;
  onRename: () => void;
  onRemove: () => void;
}

/** 仓库列表行：名称/平台/当前徽标、占用列与操作列（检查、重置历史、重命名、移除）。 */
export function RepoRow(props: RepoRowProps) {
  const { repo, isActive, activating } = props;
  const { t } = useTranslation();
  const size = useRepoSize(repo.id);
  const sizeText = formatSizeText(size.data?.bytes, size, t);

  function check() {
    // 点击「检查」同时刷新占用列并打开完整性弹窗
    void size.refetch();
    props.onCheck();
  }

  return (
    <tr className="border-t border-border align-middle">
      <td className="min-w-0 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{repo.name}</span>
          {repo.providerId && (
            <span className="shrink-0 rounded bg-bg-secondary px-1.5 py-0.5 text-[11px] text-text-tertiary">
              {PROVIDER_LABELS[repo.providerId] ?? repo.providerId}
            </span>
          )}
          {isActive && (
            <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-[11px] text-accent">
              {t("repo.current")}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-text-tertiary" title={repo.path}>{repo.path}</p>
      </td>
      <td className="px-3 py-2.5 text-xs text-text-secondary" title={t("repo.sizeLabel")}>{sizeText}</td>
      <td className="px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {!isActive && (
            <ActionButton disabled={activating} onClick={props.onActivate}>{t("repo.actionActivate")}</ActionButton>
          )}
          <ActionButton onClick={check}>{t("repo.actionCheck")}</ActionButton>
          <ActionButton danger onClick={props.onResetHistory}>{t("repo.actionResetHistory")}</ActionButton>
          <ActionButton onClick={props.onRename}>{t("repo.actionRename")}</ActionButton>
          <ActionButton danger onClick={props.onRemove}>{t("repo.actionRemove")}</ActionButton>
        </div>
      </td>
    </tr>
  );
}

function formatSizeText(
  bytes: number | undefined,
  state: { isError: boolean; isFetching: boolean; isLoading: boolean },
  t: ReturnType<typeof useTranslation>["t"],
): string {
  if (state.isError) return t("repo.sizeUnavailable");
  if (state.isLoading || state.isFetching) return t("repo.sizeLoading");
  return bytes !== undefined ? formatRepoSize(bytes) : "—";
}

interface ActionButtonProps {
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: string;
}

function ActionButton({ danger, disabled, onClick, children }: ActionButtonProps) {
  const tone = danger ? "text-danger" : "text-text-secondary hover:text-text-primary";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded px-1.5 py-1 text-xs transition-colors hover:bg-bg-tertiary disabled:opacity-50 ${tone}`}
    >
      {children}
    </button>
  );
}
