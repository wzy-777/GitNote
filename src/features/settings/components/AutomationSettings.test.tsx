import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  AUTO_HISTORY_RESET_STORAGE_KEY,
  AUTO_SYNC_STORAGE_KEY,
  useAutoMaintenanceStore,
} from "@/stores/auto-maintenance.store";
import { AutomationSettings } from "./AutomationSettings";

describe("AutomationSettings", () => {
  beforeEach(() => {
    localStorage.clear();
    useAutoMaintenanceStore.setState({ autoSyncMinutes: 0, autoHistoryResetDays: 0 });
  });

  it("渲染自动同步与自动重置历史两个设置并默认关闭", () => {
    render(<AutomationSettings />);
    expect(screen.getByLabelText("自动同步")).toBeTruthy();
    expect(screen.getByLabelText("自动重置历史")).toBeTruthy();
    expect((screen.getByLabelText("自动同步") as HTMLSelectElement).value).toBe("0");
    expect((screen.getByLabelText("自动重置历史") as HTMLSelectElement).value).toBe("0");
  });

  it("修改间隔后写入 store 与 localStorage", () => {
    render(<AutomationSettings />);

    fireEvent.change(screen.getByLabelText("自动同步"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("自动重置历史"), { target: { value: "7" } });

    expect(useAutoMaintenanceStore.getState().autoSyncMinutes).toBe(15);
    expect(useAutoMaintenanceStore.getState().autoHistoryResetDays).toBe(7);
    expect(localStorage.getItem(AUTO_SYNC_STORAGE_KEY)).toBe("15");
    expect(localStorage.getItem(AUTO_HISTORY_RESET_STORAGE_KEY)).toBe("7");
  });
});
