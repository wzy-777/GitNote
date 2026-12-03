import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui.store";

const switchMutate = vi.hoisted(() => vi.fn());
const pickDirectory = vi.hoisted(() => vi.fn());
const registerMutate = vi.hoisted(() => vi.fn());
const flushDrafts = vi.hoisted(() => vi.fn());
const desktop = vi.hoisted(() => ({ value: true }));
const spaceListError = vi.hoisted(() => ({ value: null as unknown }));
const spaces = vi.hoisted(() => [
  { id: "n1", spaceId: "n1", kind: "notebook", name: "my-notes", remoteUrl: null, identity: "valid", active: true },
  { id: "n2", spaceId: "n2", kind: "notebook", name: "work", remoteUrl: null, identity: "valid", active: false },
  { id: "s1", spaceId: "s1", kind: "syncFolder", name: "docs", remoteUrl: null, identity: "valid", active: false },
]);

vi.mock("@/api", () => ({
  spaceApi: { pickDirectory },
  messageOf: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock("@/platform/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/platform/runtime")>();
  return { ...actual, isDesktopApp: () => desktop.value };
});
vi.mock("@/features/note/utils/draftRegistry", () => ({ flushPendingDrafts: flushDrafts }));
vi.mock("@/queries/space.queries", () => ({
  useSpaceListQuery: () => ({ data: spaces, error: spaceListError.value }),
  useSwitchSpaceMutation: () => ({ mutate: switchMutate, isPending: false }),
  useRegisterSyncFolderMutation: () => ({ mutateAsync: registerMutate, isPending: false }),
}));

import { SpaceSidebarSections } from "./SpaceSidebarSections";

beforeEach(() => {
  switchMutate.mockReset();
  pickDirectory.mockReset();
  registerMutate.mockReset();
  flushDrafts.mockReset().mockResolvedValue(undefined);
  desktop.value = true;
  spaceListError.value = null;
  useUiStore.setState({ browsingSpaceId: null, locale: "zh-CN" });
});

describe("SpaceSidebarSections", () => {
  it("分组列出笔记空间与同步文件夹", () => {
    render(<SpaceSidebarSections />);
    expect(screen.getByText("笔记空间")).toBeTruthy();
    expect(screen.getByText("同步文件夹")).toBeTruthy();
    expect(screen.getByText("my-notes")).toBeTruthy();
    expect(screen.getByText("docs")).toBeTruthy();
  });

  it("点击同步文件夹在工作台内打开浏览并先落盘草稿", async () => {
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByText("docs"));
    await waitFor(() => expect(useUiStore.getState().browsingSpaceId).toBe("s1"));
    expect(flushDrafts).toHaveBeenCalledTimes(1);
  });

  it("草稿落盘失败时不进入同步文件夹浏览", async () => {
    flushDrafts.mockRejectedValueOnce(new Error("disk full"));
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByText("docs"));
    await waitFor(() => expect(flushDrafts).toHaveBeenCalled());
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });

  it("点击其他笔记空间切换仓库并退出同步文件夹浏览", () => {
    useUiStore.setState({ browsingSpaceId: "s1" });
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByText("work"));
    expect(switchMutate).toHaveBeenCalledWith(spaces[1]);
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });

  it("当前笔记空间不重复切换", () => {
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByText("my-notes"));
    expect(switchMutate).not.toHaveBeenCalled();
  });

  it("空间列表加载失败时显示错误", () => {
    spaceListError.value = new Error("boom");
    render(<SpaceSidebarSections />);
    expect(screen.getByText("加载空间失败：boom")).toBeTruthy();
  });
});

describe("SpaceSidebarSections 添加同步文件夹", () => {
  it("桌面端显示添加同步文件夹入口，移动端隐藏", () => {
    const { unmount } = render(<SpaceSidebarSections />);
    expect(screen.getByRole("button", { name: "添加同步文件夹" })).toBeTruthy();
    unmount();
    desktop.value = false;
    render(<SpaceSidebarSections />);
    expect(screen.queryByRole("button", { name: "添加同步文件夹" })).toBeNull();
  });

  it("添加同步文件夹成功后进入浏览", async () => {
    pickDirectory.mockResolvedValue("/tmp/docs");
    registerMutate.mockResolvedValue({ decision: "bind", spaceId: "s9" });
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByRole("button", { name: "添加同步文件夹" }));
    await waitFor(() => expect(useUiStore.getState().browsingSpaceId).toBe("s9"));
    expect(registerMutate).toHaveBeenCalledWith({ path: "/tmp/docs", confirmAssign: false });
    expect(screen.getByText("已加入空间列表")).toBeTruthy();
  });

  it("需要分配身份时先确认，再写入并进入浏览", async () => {
    pickDirectory.mockResolvedValue("/tmp/docs");
    registerMutate.mockResolvedValueOnce({ decision: "assign" }).mockResolvedValueOnce({ spaceId: "s9" });
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByRole("button", { name: "添加同步文件夹" }));
    expect(await screen.findByText("为这个文件夹分配 Space 身份？")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    await waitFor(() => expect(useUiStore.getState().browsingSpaceId).toBe("s9"));
    expect(registerMutate).toHaveBeenLastCalledWith({ path: "/tmp/docs", confirmAssign: true });
    expect(screen.getByText("已分配身份并创建本地提交")).toBeTruthy();
  });

  it("登记失败时显示错误文案", async () => {
    pickDirectory.mockResolvedValue("/tmp/docs");
    registerMutate.mockRejectedValue(new Error("not a repo"));
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByRole("button", { name: "添加同步文件夹" }));
    expect(await screen.findByText("登记失败：not a repo")).toBeTruthy();
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });
});

describe("SpaceSidebarSections 身份分配失败", () => {
  it("确认分配失败时弹窗保持打开并在弹窗内显示错误", async () => {
    pickDirectory.mockResolvedValue("/tmp/docs");
    registerMutate.mockResolvedValueOnce({ decision: "assign" }).mockRejectedValueOnce(new Error("denied"));
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByRole("button", { name: "添加同步文件夹" }));
    expect(await screen.findByText("为这个文件夹分配 Space 身份？")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("登记失败：denied")).toBeTruthy();
    expect(screen.getByText("为这个文件夹分配 Space 身份？")).toBeTruthy();
    expect(useUiStore.getState().browsingSpaceId).toBeNull();
  });
});
