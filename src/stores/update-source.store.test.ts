import { beforeEach, describe, expect, it } from "vitest";
import {
  UPDATE_SOURCE_STORAGE_KEY,
  parseUpdateSource,
  useUpdateSourceStore,
} from "./update-source.store";

describe("update-source.store", () => {
  beforeEach(() => {
    localStorage.clear();
    useUpdateSourceStore.setState({ source: "auto" });
  });

  it("非法值与空值一律回退 auto", () => {
    expect(parseUpdateSource(null)).toBe("auto");
    expect(parseUpdateSource("")).toBe("auto");
    expect(parseUpdateSource("mirror")).toBe("auto");
    expect(parseUpdateSource("github")).toBe("github");
    expect(parseUpdateSource("gitee")).toBe("gitee");
  });

  it("修改更新源后写入 localStorage 并保留合法值", () => {
    useUpdateSourceStore.getState().setSource("gitee");
    expect(useUpdateSourceStore.getState().source).toBe("gitee");
    expect(localStorage.getItem(UPDATE_SOURCE_STORAGE_KEY)).toBe("gitee");

    useUpdateSourceStore.getState().setSource("invalid");
    expect(useUpdateSourceStore.getState().source).toBe("auto");
    expect(localStorage.getItem(UPDATE_SOURCE_STORAGE_KEY)).toBe("auto");
  });
});
