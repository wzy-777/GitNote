import { useState } from "react";
import { messageOf, repoApi } from "@/api";
import type { HostingProviderDto } from "@/api/types";
import { Button } from "@/components/atoms/Button";
import { useTranslation } from "@/i18n";
import { flushPendingDrafts } from "@/features/note/utils/draftRegistry";
import { useAuthStatusQuery } from "@/queries/auth.queries";

interface CreateRepoFormProps {
  onBound: (repoPath: string) => void;
  /** 需要目标平台账号时交回上层，由上层引导登录 */
  onNeedLogin?: ((input: { providerId: string; repoUrl?: string }) => void) | undefined;
}

/** 默认平台：未选择时沿用历史行为，优先 GitHub。 */
const DEFAULT_PROVIDER_ID = "github";

/** 在所选托管平台新建笔记仓库并绑定（P0-1）；支持建仓的平台由 auth_status 下发 */
export function CreateRepoForm({ onBound, onNeedLogin }: CreateRepoFormProps) {
  const { t } = useTranslation();
  const { data } = useAuthStatusQuery();
  const providers = (data?.providers ?? []).filter((provider) => provider.supportsCreate);
  const [selectedId, setSelectedId] = useState(DEFAULT_PROVIDER_ID);
  const active = providers.find((provider) => provider.id === selectedId) ?? providers[0];
  const activeId = active?.id ?? selectedId;
  const ready = active?.hasToken === true;
  const [name, setName] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed || !active || !ready) return;
    setBusy(true);
    setError(null);
    try {
      // 建仓成功后端会切换活动仓库，必须先落盘当前仓库的草稿。
      await flushPendingDrafts();
      onBound((await repoApi.create(active.id, trimmed, isPrivate)).repoPath);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function selectProvider(id: string) {
    setSelectedId(id);
    setError(null);
  }

  return (
    <div>
      <h2 className="mb-2 text-lg font-semibold">{t("repo.createTitle")}</h2>
      <p className="mb-4 text-sm text-text-secondary">{t("repo.createDescription")}</p>
      <ProviderPicker providers={providers} activeId={activeId} onSelect={selectProvider} />
      {!ready && <MissingProviderHint provider={active} onNeedLogin={onNeedLogin} />}
      <input autoFocus className="mb-3 w-full rounded-md border border-bg-secondary bg-bg-primary px-3 py-2 text-sm outline-none focus:border-accent" placeholder={t("repo.namePlaceholder")} value={name} onChange={(e) => { setName(e.target.value); setError(null); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) submit(); }} />
      <label className="mb-4 flex items-center gap-2 text-sm text-text-secondary">
        <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
        {t("repo.private")}
      </label>
      {error && <p className="mb-3 text-xs text-danger">{error}</p>}
      <div className="flex justify-end">
        <Button variant="primary" onClick={submit} disabled={busy || !ready || !name.trim()}>{busy ? t("common.creating") : t("repo.createAndBind")}</Button>
      </div>
    </div>
  );
}

interface ProviderPickerProps {
  providers: HostingProviderDto[];
  activeId: string;
  onSelect: (id: string) => void;
}

/** 平台选择器：只有一个可建仓平台时不占用界面空间 */
function ProviderPicker({ providers, activeId, onSelect }: ProviderPickerProps) {
  const { t } = useTranslation();
  if (providers.length < 2) return null;
  return (
    <div className="mb-4 flex overflow-hidden rounded-md border border-bg-secondary text-sm" role="tablist" aria-label={t("repo.platform")}>
      {providers.map((provider) => (
        <button
          key={provider.id}
          type="button"
          role="tab"
          aria-selected={provider.id === activeId}
          className={`flex-1 px-3 py-1.5 ${provider.id === activeId ? "bg-accent text-white" : "text-text-secondary"}`}
          onClick={() => onSelect(provider.id)}
        >
          {provider.displayName}
        </button>
      ))}
    </div>
  );
}

interface MissingProviderHintProps {
  provider: HostingProviderDto | undefined;
  onNeedLogin?: ((input: { providerId: string; repoUrl?: string }) => void) | undefined;
}

/** 建仓需要先登录目标平台：给出就地登录入口，没有入口时退化为一句提示 */
function MissingProviderHint({ provider, onNeedLogin }: MissingProviderHintProps) {
  const { t } = useTranslation();
  const providerId = provider?.id ?? DEFAULT_PROVIDER_ID;
  const displayName = provider?.displayName ?? "GitHub";
  return (
    <>
      <p className="mb-4 text-xs text-text-tertiary">
        {t("repo.createNeedsProvider", { provider: displayName })}
      </p>
      {onNeedLogin ? (
        <Button
          variant="ghost"
          className="mb-4 inline-flex items-center border border-border text-xs"
          onClick={() => onNeedLogin({ providerId })}
        >
          {t("repo.bindLoginRequired", { provider: displayName })}
        </Button>
      ) : (
        <p className="mb-4 text-xs text-text-tertiary">
          {t("repo.loginHint", { provider: displayName })}
        </p>
      )}
    </>
  );
}
