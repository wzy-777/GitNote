import { call } from "./client";

/** 开机自启动（仅桌面端）。状态以操作系统的登录启动项为准。 */
export const autostartApi = {
  getStatus: () => call<boolean>("autostart_status"),
  setEnabled: (enabled: boolean) => call<boolean>("autostart_set_enabled", { enabled }),
};
