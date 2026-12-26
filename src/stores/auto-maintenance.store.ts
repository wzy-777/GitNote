import { create } from "zustand";

/** 自动同步间隔（分钟）与自动重置历史间隔（天）；0 表示关闭。 */
export const AUTO_SYNC_STORAGE_KEY = "gitnote.auto-sync-minutes";
export const AUTO_HISTORY_RESET_STORAGE_KEY = "gitnote.auto-history-reset-days";
export const AUTO_SYNC_OPTIONS = [0, 5, 15, 30, 60] as const;
export const AUTO_HISTORY_RESET_OPTIONS = [0, 1, 7, 30] as const;

/** 解析自动同步间隔（分钟）；非法值一律回退关闭（0）。 */
export function parseAutoSyncMinutes(value: string | null): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return (AUTO_SYNC_OPTIONS as readonly number[]).includes(parsed) ? parsed : 0;
}

/** 解析自动重置历史间隔（天）；非法值一律回退关闭（0）。 */
export function parseAutoHistoryResetDays(value: string | null): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return (AUTO_HISTORY_RESET_OPTIONS as readonly number[]).includes(parsed) ? parsed : 0;
}

function readStored(key: string, parse: (value: string | null) => number): number {
  try {
    if (typeof localStorage === "undefined") return 0;
    return parse(localStorage.getItem(key));
  } catch {
    return 0;
  }
}

function writeStored(key: string, value: number): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(key, String(value));
  } catch {
    // 存储不可用时仅保留内存态
  }
}

interface AutoMaintenanceState {
  autoSyncMinutes: number;
  autoHistoryResetDays: number;
  setAutoSyncMinutes: (minutes: number) => void;
  setAutoHistoryResetDays: (days: number) => void;
}

export const useAutoMaintenanceStore = create<AutoMaintenanceState>((set) => ({
  autoSyncMinutes: readStored(AUTO_SYNC_STORAGE_KEY, parseAutoSyncMinutes),
  autoHistoryResetDays: readStored(AUTO_HISTORY_RESET_STORAGE_KEY, parseAutoHistoryResetDays),
  setAutoSyncMinutes: (minutes) => {
    const value = parseAutoSyncMinutes(String(minutes));
    writeStored(AUTO_SYNC_STORAGE_KEY, value);
    set({ autoSyncMinutes: value });
  },
  setAutoHistoryResetDays: (days) => {
    const value = parseAutoHistoryResetDays(String(days));
    writeStored(AUTO_HISTORY_RESET_STORAGE_KEY, value);
    set({ autoHistoryResetDays: value });
  },
}));
