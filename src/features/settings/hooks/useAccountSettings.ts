import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { authApi, messageOf } from "@/api";

/** 账户区逻辑：按平台断开账号（保留仓库绑定）与补登录后刷新状态 */
export function useAccountSettings() {
  const queryClient = useQueryClient();
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** 断开单个平台：只清除该平台凭证，不触碰仓库绑定 */
  async function disconnect(providerId: string) {
    setBusyProvider(providerId);
    setError(null);
    try {
      await authApi.logout(providerId);
      await queryClient.invalidateQueries({ queryKey: ["auth-status"] });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyProvider(null);
    }
  }

  /** 补登录成功后刷新平台状态 */
  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["auth-status"] });
  }

  return { disconnect, refresh, busyProvider, error };
}
