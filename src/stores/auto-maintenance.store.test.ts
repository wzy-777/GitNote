import { beforeEach, describe, expect, it } from "vitest";
import {
  AUTO_HISTORY_RESET_OPTIONS,
  AUTO_SYNC_OPTIONS,
  parseAutoHistoryResetDays,
  parseAutoSyncMinutes,
  useAutoMaintenanceStore,
} from "./auto-maintenance.store";

describe("auto-maintenance 解析函数", () => {
  it("自动同步只接受预设选项，非法值回退关闭", () => {
    for (const value of AUTO_SYNC_OPTIONS) {
      expect(parseAutoSyncMinutes(String(value))).toBe(value);
    }
    expect(parseAutoSyncMinutes("7")).toBe(0);
    expect(parseAutoSyncMinutes("")).toBe(0);
    expect(parseAutoSyncMinutes(null)).toBe(0);
  });

  it("自动重置历史只接受预设选项，非法值回退关闭", () => {
    for (const value of AUTO_HISTORY_RESET_OPTIONS) {
      expect(parseAutoHistoryResetDays(String(value))).toBe(value);
    }
    expect(parseAutoHistoryResetDays("2")).toBe(0);
    expect(parseAutoHistoryResetDays(null)).toBe(0);
  });
});

describe("useAutoMaintenanceStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useAutoMaintenanceStore.setState({ autoSyncMinutes: 0, autoHistoryResetDays: 0 });
  });

  it("setter 拒绝非法值并规范化", () => {
    useAutoMaintenanceStore.getState().setAutoSyncMinutes(999);
    useAutoMaintenanceStore.getState().setAutoHistoryResetDays(3);
    expect(useAutoMaintenanceStore.getState().autoSyncMinutes).toBe(0);
    expect(useAutoMaintenanceStore.getState().autoHistoryResetDays).toBe(0);
  });
});
