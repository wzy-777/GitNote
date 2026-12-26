import type { RepoInfo } from "@/api/types";
import { useTranslation } from "@/i18n";
import { RepoRow } from "./RepoRow";

interface RepoTableProps {
  repos: RepoInfo[];
  activePath: string | null;
  activating: boolean;
  onActivate: (id: string) => void;
  onCheck: (repo: RepoInfo) => void;
  onResetHistory: (repo: RepoInfo) => void;
  onRename: (repo: RepoInfo) => void;
  onRemove: (repo: RepoInfo) => void;
}

/** 已绑定仓库表格：仓库 / 占用 / 操作三列。 */
export function RepoTable(props: RepoTableProps) {
  const { t } = useTranslation();
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <table className="w-full table-fixed border-collapse text-left">
        <thead className="bg-bg-secondary/60 text-xs text-text-tertiary">
          <tr>
            <th className="px-3 py-2 font-medium">{t("repo.columnRepo")}</th>
            <th className="w-24 px-3 py-2 font-medium">{t("repo.columnSize")}</th>
            <th className="w-64 px-3 py-2 font-medium">{t("repo.columnActions")}</th>
          </tr>
        </thead>
        <tbody>
          {props.repos.length === 0 ? (
            <EmptyRepos />
          ) : (
            props.repos.map((repo) => (
              <RepoRow
                key={repo.id}
                repo={repo}
                isActive={repo.path === props.activePath}
                activating={props.activating}
                onActivate={() => props.onActivate(repo.id)}
                onCheck={() => props.onCheck(repo)}
                onResetHistory={() => props.onResetHistory(repo)}
                onRename={() => props.onRename(repo)}
                onRemove={() => props.onRemove(repo)}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function EmptyRepos() {
  const { t } = useTranslation();
  return (
    <tr>
      <td colSpan={3} className="px-3 py-4 text-center text-xs text-text-tertiary">{t("repo.none")}</td>
    </tr>
  );
}
