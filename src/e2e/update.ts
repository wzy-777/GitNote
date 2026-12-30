/** E2E mock：Android / 桌面端应用内更新（断点续传下载、镜像回退与重试）。 */
import type { E2eState } from "./types";

interface UpdateContext {
  state: E2eState;
}

type UpdateHandler = (args: Record<string, unknown>, ctx: UpdateContext) => unknown;

function updateError(message: string) {
  return { code: "UPDATE_7001", kind: "Network", message, retriable: true };
}

function channelOf(args: Record<string, unknown>) {
  return args.onEvent as { onmessage?: (message: unknown) => void } | undefined;
}

function desktopUpdatePayload(args: Record<string, unknown>, ctx: UpdateContext) {
  const seed = ctx.state.desktopUpdate;
  if (!seed) return null;
  const source = args.source === "gitee" ? "gitee" : "github";
  return {
    rid: source === "gitee" ? 902 : 901,
    currentVersion: seed.currentVersion ?? "0.24.12",
    version: seed.version,
    date: null,
    body: seed.body ?? "## 更新内容\n\n- 修复下载中断",
    rawJson: {},
    source,
  };
}

export const updateCommandHandlers: Record<string, UpdateHandler> = {
  download_update: (args, ctx) => {
    if (ctx.state.updateDownloadFails) throw updateError("update download failed");
    const remainingFailures = ctx.state.updateDownloadFailures ?? 0;
    if (remainingFailures > 0) {
      ctx.state.updateDownloadFailures = remainingFailures - 1;
      throw updateError("update download failed");
    }
    const channel = channelOf(args);
    // 连接卡住的后端：命令可能长时间不返回，取消必须不依赖它返回
    if (ctx.state.updateDownloadStalls) {
      channel?.onmessage?.({ receivedBytes: 512, totalBytes: 1024, percent: 50 });
      return new Promise(() => undefined);
    }
    channel?.onmessage?.({ receivedBytes: 1024, totalBytes: 1024, percent: 100 });
    return { path: "/mock-cache/updates/gitnote-update.apk" };
  },
  cancel_update_download: () => null,
  install_update: () => ({ needsPermission: false }),
  check_desktop_update: (args, ctx) => desktopUpdatePayload(args, ctx),
  install_desktop_update: (args, ctx) => {
    const seed = ctx.state.desktopUpdate;
    if (seed?.installFailures && seed.installFailures > 0) {
      seed.installFailures -= 1;
      throw updateError("update download failed");
    }
    channelOf(args)?.onmessage?.({ receivedBytes: 524288, totalBytes: 1048576, percent: 50 });
    return null;
  },
  // 更新资源释放与重启：桌面端更新成功后的收尾调用
  "plugin:resources|close": () => null,
  "plugin:process|restart": () => null,
};
