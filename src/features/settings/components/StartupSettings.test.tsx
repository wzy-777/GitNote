import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui.store";

const autostartApiMock = vi.hoisted(() => ({
  getStatus: vi.fn(),
  setEnabled: vi.fn(),
}));

vi.mock("@/api", () => ({
  autostartApi: autostartApiMock,
  messageOf: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

import { StartupSettings } from "./StartupSettings";

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StartupSettings />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  useUiStore.setState({ locale: "zh-CN" });
  autostartApiMock.getStatus.mockResolvedValue(false);
});

describe("StartupSettings 开机自启动", () => {
  it("读取并展示操作系统的当前状态", async () => {
    autostartApiMock.getStatus.mockResolvedValue(true);
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "开机自启动" });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
  });

  it("切换后调用后端并更新开关", async () => {
    autostartApiMock.setEnabled.mockResolvedValue(true);
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "开机自启动" });
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() => expect(autostartApiMock.setEnabled).toHaveBeenCalledWith(true));
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "开机自启动" }).getAttribute("aria-checked")).toBe("true"),
    );
  });

  it("失败时保留原状态并显示错误", async () => {
    autostartApiMock.setEnabled.mockRejectedValue(new Error("registry denied"));
    renderSettings();
    const toggle = await screen.findByRole("switch", { name: "开机自启动" });
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(toggle);
    expect(await screen.findByText("registry denied")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "开机自启动" }).getAttribute("aria-checked")).toBe("false");
  });
});
