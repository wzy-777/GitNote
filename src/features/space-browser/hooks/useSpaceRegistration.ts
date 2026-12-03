import { useState } from "react";
import { messageOf, spaceApi } from "@/api";
import { useRegisterSyncFolderMutation } from "@/queries/space.queries";
import { useTranslation } from "@/i18n";

/**
 * 登记 Sync Folder 的交互编排：
 * 先探测身份（confirmAssign=false），需要分配时弹出确认，再由用户显式确认写入。
 */
export function useSpaceRegistration(onSelected: (spaceId: string) => void) {
  const { t } = useTranslation();
  const register = useRegisterSyncFolderMutation();
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function add() {
    setMessage(null);
    setFailed(false);
    try {
      const path = await spaceApi.pickDirectory();
      if (!path) return;
      const result = await register.mutateAsync({ path, confirmAssign: false });
      if (result.decision === "assign") {
        setPendingPath(path);
      } else if (result.spaceId) {
        onSelected(result.spaceId);
        setMessage(t("spaces.registered"));
      }
    } catch (err) {
      setFailed(true);
      setMessage(t("spaces.registerFailed", { message: messageOf(err) }));
    }
  }

  async function confirmAssign() {
    if (!pendingPath) return;
    setMessage(null);
    setFailed(false);
    try {
      const result = await register.mutateAsync({ path: pendingPath, confirmAssign: true });
      setPendingPath(null);
      if (result.spaceId) onSelected(result.spaceId);
      setMessage(t("spaces.identityAssigned"));
    } catch (err) {
      setFailed(true);
      setMessage(t("spaces.registerFailed", { message: messageOf(err) }));
    }
  }

  return {
    busy: register.isPending,
    pendingPath,
    message,
    failed,
    add,
    confirmAssign,
    cancelAssign: () => setPendingPath(null),
  };
}
