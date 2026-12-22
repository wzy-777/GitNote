import { useState } from "react";
import { messageOf } from "@/api";
import { Button } from "@/components/atoms/Button";
import { Modal } from "@/components/molecules/Modal";
import { useTranslation } from "@/i18n";
import { useToastStore } from "@/stores/toast.store";
import { useTagManager, type TagAction } from "../hooks/useTagManager";
import { buildTagCloud, type TagCloudItem } from "../utils/wiki";

interface TagManagerDialogProps {
  open: boolean;
  repoPath: string | null;
  onClose: () => void;
}

type PendingAction = { kind: TagAction["kind"]; from: string; label: string };

const ACTION_LABEL_KEYS = {
  rename: "wiki.renameTag",
  merge: "wiki.mergeTag",
  delete: "wiki.deleteTag",
} as const;

const CONFIRM_LABEL_KEYS = {
  rename: "wiki.confirmRename",
  merge: "wiki.confirmMerge",
  delete: "wiki.confirmDelete",
} as const;

/** 标签治理弹窗：重命名 / 合并 / 删除（操作前显示影响笔记数并确认）。 */
export function TagManagerDialog({ open, repoPath, onClose }: TagManagerDialogProps) {
  const { t } = useTranslation();
  const manager = useTagManager(repoPath);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const tags = buildTagCloud(manager.notes);

  function start(kind: TagAction["kind"], from: string) {
    setPending({ kind, from, label: t(ACTION_LABEL_KEYS[kind]) });
    setValue(kind === "rename" ? from : "");
    setError(null);
  }

  function reset() {
    setPending(null);
    setValue("");
    setError(null);
  }

  async function confirm() {
    if (!pending) return;
    const target = value.trim().replace(/^#+/, "").trim();
    if (pending.kind !== "delete" && !target) return;
    setError(null);
    try {
      const count = await manager.apply({ kind: pending.kind, from: pending.from, ...(target ? { to: target } : {}) });
      useToastStore.getState().push(t("wiki.tagsUpdated", { count }), "success");
      reset();
      onClose();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  const affected = pending ? manager.affectedOf(pending.from).length : 0;

  return (
    <Modal open={open} title={t("wiki.manageTags")} onClose={manager.pending ? () => undefined : pending ? reset : onClose}>
      <div className="space-y-4">
        {tags.length === 0 ? <p className="text-sm text-text-tertiary">{t("wiki.noTags")}</p> : null}
        {pending ? (
          <PendingTagAction
            pending={pending}
            value={value}
            error={error}
            affected={affected}
            busy={manager.pending}
            onValueChange={setValue}
            onCancel={reset}
            onConfirm={() => void confirm()}
          />
        ) : (
          <TagActionList tags={tags} onAction={start} />
        )}
        {!pending ? (
          <div className="flex justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>{t("common.close")}</Button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

interface PendingTagActionProps {
  pending: PendingAction;
  value: string;
  error: string | null;
  affected: number;
  busy: boolean;
  onValueChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

function PendingTagAction({ pending, value, error, affected, busy, onValueChange, onCancel, onConfirm }: PendingTagActionProps) {
  const { t } = useTranslation();
  const isDelete = pending.kind === "delete";
  const fieldLabel = t(pending.kind === "merge" ? "wiki.mergeTarget" : "wiki.newTagName");
  return (
    <div className="space-y-3 rounded-lg border border-border p-3">
      <p className="text-sm text-text-primary">
        {pending.label}：<span className="font-medium text-accent">#{pending.from}</span>
        <span className="ml-2 text-xs text-text-tertiary">{t("wiki.affectedNotes", { count: affected })}</span>
      </p>
      {isDelete ? (
        <p className="text-xs text-danger">{t("wiki.deleteTag")} #{pending.from}</p>
      ) : (
        <input
          autoFocus
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          aria-label={fieldLabel}
          placeholder={fieldLabel}
          className="w-full rounded-md border border-border bg-bg-primary px-3 py-2 text-sm text-text-primary outline-none focus:border-accent"
        />
      )}
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>{t("common.cancel")}</Button>
        <Button
          type="button"
          variant="primary"
          onClick={onConfirm}
          disabled={busy || (!isDelete && !value.trim()) || affected === 0}
        >
          {busy ? t("common.saving") : t(CONFIRM_LABEL_KEYS[pending.kind])}
        </Button>
      </div>
    </div>
  );
}

function TagActionList({ tags, onAction }: { tags: TagCloudItem[]; onAction: (kind: TagAction["kind"], from: string) => void }) {
  const { t } = useTranslation();
  return (
    <ul className="max-h-72 space-y-1 overflow-y-auto" aria-label={t("wiki.manageTags")}>
      {tags.map((tag) => (
        <li key={tag.name} className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5 text-sm">
          <span className="min-w-0 flex-1 truncate">#{tag.name} <span className="text-xs text-text-tertiary">({tag.count})</span></span>
          <button type="button" className="rounded px-1.5 py-1 text-xs text-accent hover:bg-accent-soft" onClick={() => onAction("rename", tag.name)}>{t("wiki.renameTag")}</button>
          <button type="button" className="rounded px-1.5 py-1 text-xs text-accent hover:bg-accent-soft" onClick={() => onAction("merge", tag.name)}>{t("wiki.mergeTag")}</button>
          <button type="button" className="rounded px-1.5 py-1 text-xs text-danger hover:bg-danger/10" onClick={() => onAction("delete", tag.name)}>{t("wiki.deleteTag")}</button>
        </li>
      ))}
    </ul>
  );
}
