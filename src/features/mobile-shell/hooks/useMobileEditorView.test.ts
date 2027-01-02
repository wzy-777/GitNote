import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const backHandler = vi.hoisted(() => ({ active: false, handler: null as (() => void) | null }));
vi.mock("@/platform/back-navigation", () => ({
  isAndroidApp: () => false,
  registerBackHandler: vi.fn(),
  useBackHandler: (active: boolean, onBack: () => void) => {
    backHandler.active = active;
    backHandler.handler = onBack;
  },
}));

import { useMobileEditorView } from "./useMobileEditorView";

describe("useMobileEditorView", () => {
  beforeEach(() => {
    window.history.replaceState({}, "");
  });

  it("opens the editor when selection changes and returns to the list", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook((props) => useMobileEditorView({
      currentNotePath: null,
      browsing: false,
      openEditorSignal: 0,
      onBackToList,
      onFlush,
      ...props,
    }), { initialProps: {} });
    expect(result.current.showEditor).toBe(false);
    act(() => {
      rerender({ currentNotePath: "notes/todo.md", browsing: false, openEditorSignal: 1, onBackToList, onFlush });
    });
    expect(result.current.showEditor).toBe(true);
    act(() => { result.current.backToList(); });
    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(result.current.showEditor).toBe(false);
  });

  it("同步文件夹浏览占用详情视图，返回后回到列表", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook((props) => useMobileEditorView({
      currentNotePath: null,
      browsing: false,
      openEditorSignal: 1,
      onBackToList,
      onFlush,
      ...props,
    }), { initialProps: {} });
    act(() => { result.current.backToList(); });
    expect(result.current.showEditor).toBe(false);
    act(() => {
      rerender({ currentNotePath: null, browsing: true, openEditorSignal: 1, onBackToList, onFlush });
    });
    expect(result.current.showEditor).toBe(true);
    act(() => {
      rerender({ currentNotePath: null, browsing: false, openEditorSignal: 1, onBackToList, onFlush });
    });
    expect(result.current.showEditor).toBe(false);
  });
});

describe("useMobileEditorView 同步文件夹浏览", () => {
  beforeEach(() => {
    window.history.replaceState({}, "");
  });

  it("浏览态返回会调用 onBackToList、flush 并收起详情", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook((props) => useMobileEditorView({
      currentNotePath: null,
      browsing: true,
      openEditorSignal: 0,
      onBackToList,
      onFlush,
      ...props,
    }), { initialProps: {} });
    expect(result.current.showEditor).toBe(true);
    act(() => { result.current.backToList(); });
    expect(onBackToList).toHaveBeenCalledTimes(1);
    expect(onFlush).toHaveBeenCalledTimes(1);
    act(() => {
      rerender({ currentNotePath: null, browsing: false, openEditorSignal: 0, onBackToList, onFlush });
    });
    expect(result.current.showEditor).toBe(false);
  });
});

describe("useMobileEditorView 返回与 popstate", () => {
  beforeEach(() => {
    window.history.replaceState({}, "");
  });

  it("顶部返回按钮触发的 history.back 不会再次关闭下一级", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook((props) => useMobileEditorView({
      currentNotePath: null,
      browsing: true,
      openEditorSignal: 0,
      onBackToList,
      onFlush,
      ...props,
    }), { initialProps: {} });
    expect(window.history.state?.gitnoteMobileEditor).toBe(true);
    act(() => { result.current.backToList(); });
    expect(onBackToList).toHaveBeenCalledTimes(1);
    act(() => {
      rerender({ currentNotePath: null, browsing: false, openEditorSignal: 0, onBackToList, onFlush });
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(onBackToList).toHaveBeenCalledTimes(1);
  });
});

describe("useMobileEditorView 系统返回与历史标记", () => {
  beforeEach(() => {
    window.history.replaceState({}, "");
    backHandler.active = false;
    backHandler.handler = null;
  });

  it("文件树层注册系统返回并在按返回时退出同步文件夹浏览", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    renderHook((props) => useMobileEditorView({
      currentNotePath: null,
      browsing: false,
      browsingTree: true,
      openEditorSignal: 0,
      onBackToList,
      onFlush,
      ...props,
    }), { initialProps: {} });
    expect(backHandler.active).toBe(true);
    act(() => { backHandler.handler?.(); });
    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(onBackToList).toHaveBeenCalledTimes(1);
    expect(window.history.state?.gitnoteMobileEditor).toBeUndefined();
  });

  it("文件详情层系统返回调用返回上一级", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useMobileEditorView({
      currentNotePath: null,
      browsing: true,
      browsingTree: false,
      openEditorSignal: 0,
      onBackToList,
      onFlush,
    }));
    expect(backHandler.active).toBe(true);
    expect(window.history.state?.gitnoteMobileEditor).toBe(true);
    act(() => { backHandler.handler?.(); });
    expect(onBackToList).toHaveBeenCalledTimes(1);
  });

});

describe("useMobileEditorView 历史标记与 dismissed 标记", () => {
  beforeEach(() => {
    window.history.replaceState({}, "");
    backHandler.active = false;
    backHandler.handler = null;
  });

  it("关闭文件（非返回按钮）时清理 history 标记且不误触发返回", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    const base = { currentNotePath: null, browsing: true, browsingTree: false, openEditorSignal: 0, onBackToList, onFlush };
    const { rerender } = renderHook((props: typeof base) => useMobileEditorView(props), { initialProps: base });
    expect(backHandler.active).toBe(true);
    rerender({ ...base, browsing: false, browsingTree: true });
    expect(backSpy).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(onBackToList).not.toHaveBeenCalled();
    backSpy.mockRestore();
  });

  it("详情关闭后重置 dismissed 标记，同一信号再次打开笔记仍显示详情", () => {
    const onBackToList = vi.fn();
    const onFlush = vi.fn().mockResolvedValue(undefined);
    const base = { currentNotePath: null as string | null, browsing: false, browsingTree: false, openEditorSignal: 0, onBackToList, onFlush };
    const { result, rerender } = renderHook((props: typeof base) => useMobileEditorView(props), { initialProps: base });
    rerender({ ...base, currentNotePath: "a.md" });
    expect(result.current.showEditor).toBe(true);
    act(() => { result.current.backToList(); });
    expect(result.current.showEditor).toBe(false);
    rerender({ ...base, currentNotePath: null });
    rerender({ ...base, currentNotePath: "a.md" });
    expect(result.current.showEditor).toBe(true);
  });
});
