import { useEffect } from "react";
import { useSyncNowMutation } from "@/queries/sync.queries";
import { useAutoMaintenanceStore } from "@/stores/auto-maintenance.store";
import { DEFAULT_RESET_MESSAGE } from "../components/ResetHistoryDialog";
import { useRepoResetHistory } from "./useRepoResetHistory";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** 浏览器 setTimeout 上限（2^31-1 ms），超过会溢出并立即触发。 */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * 按间隔重复执行任务：把超过 32 位上限的间隔拆分成多段 setTimeout。
 * 返回取消函数。
 */
export function scheduleRecurring(delayMs: number, run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;
  let lastRun = Date.now();

  function arm() {
    const remaining = delayMs - (Date.now() - lastRun);
    timer = setTimeout(tick, Math.min(Math.max(remaining, 0), MAX_TIMEOUT_MS));
  }

  function tick() {
    if (cancelled) return;
    if (Date.now() - lastRun >= delayMs) {
      lastRun = Date.now();
      run();
    }
    arm();
  }

  timer = setTimeout(tick, Math.min(delayMs, MAX_TIMEOUT_MS));
  return () => {
    cancelled = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}

/**
 * 通用设置的定时任务（桌面与移动共用）：
 * - 自动同步：按间隔对当前活动仓库执行一键同步（commit → pull → push）。
 * - 自动重置历史：按间隔执行单次提交重置；前置校验不通过时静默跳过本次。
 * 仅在应用运行且已绑定仓库时生效；设置值默认关闭。
 */
export function useAutoMaintenance(repoPath: string | null) {
  const autoSyncMinutes = useAutoMaintenanceStore((s) => s.autoSyncMinutes);
  const autoHistoryResetDays = useAutoMaintenanceStore((s) => s.autoHistoryResetDays);
  const { mutateAsync: syncNow } = useSyncNowMutation();
  const { mutateAsync: resetHistory } = useRepoResetHistory();

  useEffect(() => {
    if (!repoPath || autoSyncMinutes <= 0) return;
    let running = false;
    return scheduleRecurring(autoSyncMinutes * MINUTE_MS, () => {
      if (running) return;
      running = true;
      void syncNow().catch(() => undefined).finally(() => { running = false; });
    });
  }, [repoPath, autoSyncMinutes, syncNow]);

  useEffect(() => {
    if (!repoPath || autoHistoryResetDays <= 0) return;
    let running = false;
    return scheduleRecurring(autoHistoryResetDays * DAY_MS, () => {
      if (running) return;
      running = true;
      void resetHistory(DEFAULT_RESET_MESSAGE).catch(() => undefined).finally(() => { running = false; });
    });
  }, [repoPath, autoHistoryResetDays, resetHistory]);
}
