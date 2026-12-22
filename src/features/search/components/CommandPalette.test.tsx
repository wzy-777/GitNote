import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCommandPaletteStore } from "@/stores/command-palette.store";
import type { CommandPaletteActions } from "../types";
import { CommandPalette } from "./CommandPalette";

const searchApiMock = vi.hoisted(() => ({ search: vi.fn() }));
const wikiApiMock = vi.hoisted(() => ({ index: vi.fn().mockResolvedValue([]) }));
const syncApiMock = vi.hoisted(() => ({
  status: vi.fn(),
  commit: vi.fn(),
  pull: vi.fn(),
  push: vi.fn(),
  syncNow: vi.fn(),
  resolveConflict: vi.fn(),
}));
vi.mock("@/api", () => ({
  searchApi: searchApiMock,
  syncApi: syncApiMock,
  wikiApi: wikiApiMock,
  isAppError: () => false,
  messageOf: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

const RESULT = {
  path: "daily/foo.md",
  title: "Foo",
  snippet: "hello rust world",
  line: 1,
  updatedAt: 1,
};

function renderPalette(actions: CommandPaletteActions) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <CommandPalette repoPath="/tmp/repo" actions={actions} />
    </QueryClientProvider>
  );
}

describe("CommandPalette", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useCommandPaletteStore.setState({ open: false, query: "" });
    syncApiMock.status.mockResolvedValue({
      ahead: 0,
      behind: 0,
      hasUncommitted: false,
      conflicted: false,
    });
  });

  it("Cmd+K 打开面板并聚焦搜索框", () => {
    renderPalette({ onOpenNote: vi.fn(), onNewNote: vi.fn(), onNewFolder: vi.fn() });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByPlaceholderText("输入命令或搜索笔记…")).toBeTruthy();
  });

  it("输入查询展示搜索结果，点击可打开笔记", async () => {
    const onOpenNote = vi.fn();
    searchApiMock.search.mockResolvedValue([RESULT]);
    renderPalette({ onOpenNote, onNewNote: vi.fn(), onNewFolder: vi.fn() });
    useCommandPaletteStore.setState({ open: true });

    fireEvent.change(await screen.findByPlaceholderText("输入命令或搜索笔记…"), {
      target: { value: "rust" },
    });
    expect(await screen.findByText("Foo")).toBeTruthy();
    fireEvent.click(screen.getByText("Foo"));
    expect(onOpenNote).toHaveBeenCalledWith("daily/foo.md");
  });

  it("空查询展示动作命令，点击执行新建笔记", async () => {
    const onNewNote = vi.fn();
    renderPalette({ onOpenNote: vi.fn(), onNewNote, onNewFolder: vi.fn() });
    useCommandPaletteStore.setState({ open: true });

    fireEvent.click(await screen.findByText("新建笔记"));
    expect(onNewNote).toHaveBeenCalled();
  });

  it("提供 onRequestGraph 时展示并执行 Git 历史命令", async () => {
    const onRequestGraph = vi.fn();
    renderPalette({ onOpenNote: vi.fn(), onNewNote: vi.fn(), onNewFolder: vi.fn(), onRequestGraph });
    useCommandPaletteStore.setState({ open: true });

    fireEvent.click(await screen.findByText("Git 历史"));
    expect(onRequestGraph).toHaveBeenCalledTimes(1);
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });

  it("未提供 onRequestGraph（移动端）时不展示 Git 历史命令", async () => {
    renderPalette({ onOpenNote: vi.fn(), onNewNote: vi.fn(), onNewFolder: vi.fn() });
    useCommandPaletteStore.setState({ open: true });

    expect(await screen.findByText("新建笔记")).toBeTruthy();
    expect(screen.queryByText("Git 历史")).toBeNull();
  });

});

describe("CommandPalette 搜索筛选与高亮", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useCommandPaletteStore.setState({ open: false, query: "" });
    syncApiMock.status.mockResolvedValue({
      ahead: 0,
      behind: 0,
      hasUncommitted: false,
      conflicted: false,
    });
  });

  it("按笔记类型筛选并高亮命中词", async () => {
    searchApiMock.search.mockResolvedValue([
      RESULT,
      { ...RESULT, path: "docs/guide.gitnote", title: "Rust Guide", snippet: "A rich rust note" },
    ]);
    const { container } = renderPalette({ onOpenNote: vi.fn(), onNewNote: vi.fn(), onNewFolder: vi.fn() });
    useCommandPaletteStore.setState({ open: true });

    fireEvent.change(await screen.findByPlaceholderText("输入命令或搜索笔记…"), { target: { value: "rust" } });
    expect(await screen.findByText("Foo")).toBeTruthy();
    expect(container.querySelectorAll("mark").length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("笔记类型"), { target: { value: "richText" } });
    await waitFor(() => expect(screen.queryByText("Foo")).toBeNull());
    await waitFor(() => expect(screen.getByRole("listbox").textContent).toContain("Rust Guide"));
    expect(screen.getByText("1 / 2 条")).toBeTruthy();
  });
});

describe("CommandPalette 标签范围", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useCommandPaletteStore.setState({ open: false, query: "" });
    syncApiMock.status.mockResolvedValue({ ahead: 0, behind: 0, hasUncommitted: false, conflicted: false });
  });

  it("选择标签后携带 tags 请求后端并过滤结果", async () => {
    searchApiMock.search.mockResolvedValue([
      { ...RESULT, path: "docs/a.md", title: "Rust A", tags: ["工作"] },
      { ...RESULT, path: "docs/b.md", title: "Rust B", tags: ["学习"] },
    ]);
    renderPalette({ onOpenNote: vi.fn(), onNewNote: vi.fn(), onNewFolder: vi.fn() });
    useCommandPaletteStore.setState({ open: true });

    fireEvent.change(await screen.findByPlaceholderText("输入命令或搜索笔记…"), { target: { value: "rust" } });
    fireEvent.change(await screen.findByLabelText("标签范围"), { target: { value: "工作" } });

    await waitFor(() => expect(searchApiMock.search).toHaveBeenLastCalledWith(
      "rust",
      { kind: undefined, directory: undefined, tags: ["工作"] },
    ));
    const listbox = await screen.findByRole("listbox");
    expect(listbox.textContent).toContain("Rust A");
    expect(listbox.textContent).not.toContain("Rust B");
  });
});
