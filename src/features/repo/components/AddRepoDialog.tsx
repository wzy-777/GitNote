import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Modal } from "@/components/molecules/Modal";
import { Button } from "@/components/atoms/Button";
import { LoginForm } from "@/features/auth/components/LoginForm";
import type { AuthStatusDto } from "@/api/types";
import { BindRepoForm } from "@/features/repo/components/BindRepoForm";
import { CreateRepoForm } from "@/features/repo/components/CreateRepoForm";
import { useTranslation } from "@/i18n";

interface AddRepoDialogProps {
  open: boolean;
  onClose: () => void;
  onAdded: (repoPath: string) => void;
}

type Mode = "bind" | "create";

/** 添加笔记空间：绑定已有 / 新建二选一（复用 repo 领域表单）；缺少平台凭证时就地补登录 */
export function AddRepoDialog({ open, onClose, onAdded }: AddRepoDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("bind");
  const [loginProviderId, setLoginProviderId] = useState<string | null>(null);
  const [pendingUrl, setPendingUrl] = useState("");

  function handleClose() {
    setLoginProviderId(null);
    setPendingUrl("");
    onClose();
  }

  function handleBound(repoPath: string) {
    setLoginProviderId(null);
    setPendingUrl("");
    onAdded(repoPath);
  }

  function beginLogin({ providerId, repoUrl }: { providerId: string; repoUrl?: string }) {
    setPendingUrl(repoUrl ?? "");
    setLoginProviderId(providerId);
  }

  /** 乐观更新登录状态：随后的 refetch 失败也要让用户回到表单继续绑定 */
  function handleAuthed({ login, providerId }: { login: string; providerId: string }) {
    queryClient.setQueryData<AuthStatusDto>(["auth-status"], (prev) => ({
      hasToken: true,
      repoPath: prev?.repoPath ?? null,
      providers: (prev?.providers ?? []).map((provider) =>
        provider.id === providerId ? { ...provider, hasToken: true, login } : provider
      ),
    }));
    setLoginProviderId(null);
    void queryClient.invalidateQueries({ queryKey: ["auth-status"] });
  }

  return (
    <Modal open={open} title={t("spaces.addNotebook")} onClose={handleClose}>
      {loginProviderId ? (
        <div>
          <LoginForm fixedProviderId={loginProviderId} onSuccess={handleAuthed} />
          <div className="mt-4 flex justify-start">
            <Button variant="ghost" onClick={() => setLoginProviderId(null)}>
              {t("common.back")}
            </Button>
          </div>
        </div>
      ) : (
        <AddRepoForms
          mode={mode}
          pendingUrl={pendingUrl}
          onModeChange={setMode}
          onBound={handleBound}
          onNeedLogin={beginLogin}
        />
      )}
    </Modal>
  );
}

interface AddRepoFormsProps {
  mode: Mode;
  pendingUrl: string;
  onModeChange: (mode: Mode) => void;
  onBound: (repoPath: string) => void;
  onNeedLogin: (input: { providerId: string; repoUrl?: string }) => void;
}

function AddRepoForms({ mode, pendingUrl, onModeChange, onBound, onNeedLogin }: AddRepoFormsProps) {
  const { t } = useTranslation();
  return (
    <>
      <div className="mb-4 flex overflow-hidden rounded-md border border-bg-secondary text-sm">
        <button
          type="button"
          onClick={() => onModeChange("bind")}
          className={`flex-1 px-3 py-1.5 ${mode === "bind" ? "bg-accent text-white" : "text-text-secondary"}`}
        >
          {t("repo.bindExisting")}
        </button>
        <button
          type="button"
          onClick={() => onModeChange("create")}
          className={`flex-1 px-3 py-1.5 ${mode === "create" ? "bg-accent text-white" : "text-text-secondary"}`}
        >
          {t("repo.create")}
        </button>
      </div>
      {mode === "bind" ? (
        <BindRepoForm
          onBound={onBound}
          onNeedLogin={onNeedLogin}
          initialUrl={pendingUrl || undefined}
        />
      ) : (
        <CreateRepoForm onBound={onBound} onNeedLogin={onNeedLogin} />
      )}
    </>
  );
}
