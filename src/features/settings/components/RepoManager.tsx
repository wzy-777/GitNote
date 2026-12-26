import { useState } from "react";
import type { RepoInfo } from "@/api/types";
import { useSessionStore } from "@/stores/session.store";
import { useRepoManager } from "../hooks/useRepoManager";
import { RemoveRepoDialog } from "./RemoveRepoDialog";
import { RenameRepoDialog } from "./RenameRepoDialog";
import { ResetHistoryDialog } from "./ResetHistoryDialog";
import { RepoIntegrityDialog } from "./RepoIntegrityDialog";
import { RepoTable } from "./RepoTable";
import { useTranslation } from "@/i18n";

/** 设置页仓库管理内容区：列表 + 操作列（设为当前/检查/重置历史/重命名/移除） */
export function RepoManager() {
  const { t } = useTranslation();
  const { repos, rename, remove, activate } = useRepoManager();
  const activePath = useSessionStore((s) => s.repoPath);
  const [checking, setChecking] = useState<RepoInfo | null>(null);
  const [resetting, setResetting] = useState<RepoInfo | null>(null);
  const [renaming, setRenaming] = useState<RepoInfo | null>(null);
  const [removing, setRemoving] = useState<RepoInfo | null>(null);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-text-tertiary">{t("repo.count", { count: repos.length })}</p>
      <RepoTable
        repos={repos}
        activePath={activePath}
        activating={activate.isPending}
        onActivate={(id) => activate.mutate(id)}
        onCheck={setChecking}
        onResetHistory={setResetting}
        onRename={setRenaming}
        onRemove={setRemoving}
      />
      <RepoDialogs
        renaming={renaming}
        removing={removing}
        onCloseRename={() => setRenaming(null)}
        onCloseRemove={() => setRemoving(null)}
        onRename={async (id, name) => { await rename.mutateAsync({ id, name }); }}
        onRemove={async (id) => { await remove.mutateAsync(id); }}
      />
      <ResetHistoryDialog
        key={`reset:${resetting?.id ?? "none"}`}
        open={resetting !== null}
        repoId={resetting?.id ?? ""}
        repoName={resetting?.name ?? ""}
        onClose={() => setResetting(null)}
      />
      <RepoIntegrityDialog
        key={`integrity:${checking?.id ?? "none"}`}
        repo={checking}
        onClose={() => setChecking(null)}
      />
    </div>
  );
}

function RepoDialogs(props: RepoDialogsProps) {
  return (
    <>
      <RenameRepoDialog key={`rename:${props.renaming?.id ?? "none"}`} repo={props.renaming} onClose={props.onCloseRename} onSubmit={props.onRename} />
      <RemoveRepoDialog key={`remove:${props.removing?.id ?? "none"}`} repo={props.removing} onClose={props.onCloseRemove} onConfirm={props.onRemove} />
    </>
  );
}

interface RepoDialogsProps {
  renaming: RepoInfo | null;
  removing: RepoInfo | null;
  onCloseRename: () => void;
  onCloseRemove: () => void;
  onRename: (id: string, name: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}
