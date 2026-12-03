import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
