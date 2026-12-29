import { Check } from "lucide-react";
import type { RemoteRepo } from "@/api/types";
import { useTranslation } from "@/i18n";
import type { RemoteRepoOption } from "../utils/remoteRepo";

interface RemoteRepoListProps {
  options: RemoteRepoOption[];
  selected: Record<string, RemoteRepo>;
  disabled: boolean;
  onToggle: (repo: RemoteRepo) => void;
}

/** 远端仓库多选列表：已绑定的条目置灰并标记「已添加」。 */
export function RemoteRepoList({ options, selected, disabled, onToggle }: RemoteRepoListProps) {
  return (
    <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
      {options.map((option) => (
        <RemoteRepoRow
          key={option.repo.cloneUrl}
          option={option}
          checked={Boolean(selected[option.repo.cloneUrl])}
          disabled={disabled}
          onToggle={onToggle}
        />
      ))}
    </ul>
  );
}

interface RemoteRepoRowProps {
  option: RemoteRepoOption;
  checked: boolean;
  disabled: boolean;
  onToggle: (repo: RemoteRepo) => void;
}

function RemoteRepoRow({ option, checked, disabled, onToggle }: RemoteRepoRowProps) {
  const { t } = useTranslation();
  const { repo, added } = option;
  const blocked = added || disabled;
  return (
    <li>
      <label
        className={`flex items-start gap-2.5 px-3 py-2.5 ${
          blocked ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-bg-secondary/60"
        }`}
      >
        <input
          type="checkbox"
          className="mt-0.5 shrink-0"
          checked={added || checked}
          disabled={blocked}
          aria-label={t("repo.remoteSelect", { name: repo.fullName })}
          onChange={() => onToggle(repo)}
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-text-primary">{repo.fullName}</span>
            {repo.isPrivate && (
              <span className="shrink-0 rounded bg-bg-secondary px-1.5 py-0.5 text-[11px] text-text-tertiary">
                {t("repo.remotePrivate")}
              </span>
            )}
            {added && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent/15 px-1.5 py-0.5 text-[11px] text-accent">
                <Check size={10} aria-hidden="true" />
                {t("repo.remoteAdded")}
              </span>
            )}
          </span>
          {repo.description && (
            <span className="mt-0.5 line-clamp-2 block text-xs text-text-tertiary">{repo.description}</span>
          )}
        </span>
      </label>
    </li>
  );
}
