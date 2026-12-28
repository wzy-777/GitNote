import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "@/stores/ui.store";
import {
  UPDATE_SOURCE_STORAGE_KEY,
  useUpdateSourceStore,
} from "@/stores/update-source.store";
import { UpdateSourceSelect } from "./UpdateSourceSelect";

describe("UpdateSourceSelect", () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({ locale: "zh-CN" });
    useUpdateSourceStore.setState({ source: "auto" });
  });

  it("默认选中自动更新源", () => {
    render(<UpdateSourceSelect />);
    const select = screen.getByLabelText("更新源") as HTMLSelectElement;
    expect(select.value).toBe("auto");
    expect(screen.getByText(/并发探测 GitHub 与 Gitee/)).toBeTruthy();
  });

  it("切换更新源后写入 store 与 localStorage", () => {
    render(<UpdateSourceSelect />);
    fireEvent.change(screen.getByLabelText("更新源"), { target: { value: "gitee" } });

    expect(useUpdateSourceStore.getState().source).toBe("gitee");
    expect(localStorage.getItem(UPDATE_SOURCE_STORAGE_KEY)).toBe("gitee");
  });
});
