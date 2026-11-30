import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { autostartApi } from "@/api";

export const autostartKeys = {
  status: ["autostart-status"] as const,
};

/** 开机自启动状态与切换：以操作系统注册状态为准，成功后直接写回查询缓存。 */
export function useAutostartSetting() {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: autostartKeys.status,
    queryFn: () => autostartApi.getStatus(),
    retry: false,
  });
  const setEnabled = useMutation({
    mutationFn: (enabled: boolean) => autostartApi.setEnabled(enabled),
    onSuccess: (enabled) => queryClient.setQueryData(autostartKeys.status, enabled),
  });
  return { status, setEnabled };
}
