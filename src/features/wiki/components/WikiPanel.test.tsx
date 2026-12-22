import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useToastStore } from "@/stores/toast.store";
import { WikiPanel } from "./WikiPanel";

const wikiApiMock = vi.hoisted(() => ({
  index: vi.fn(),
  unlinkedMentions: vi.fn(),
  convertMentions: vi.fn(),
  rewriteReferences: vi.fn(),
}));
const noteApiMock = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/api", () => ({
  wikiApi: wikiApiMock,
  noteApi: noteApiMock,
  messageOf: (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)),
  isAppError: () => false,
}));

const NOTES = [
  { path: "a.md", title: "A 笔记", tags: ["x", "y"], links: ["B 笔记", "missing"] },
  { path: "sub/b.md", title: "B 笔记", tags: ["y"], links: [] },
  { path: "c.md", title: "C 笔记", tags: [], links: ["A 笔记"] },
];

function renderPanel(open = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = {
    repoPath: "/repo",
    path: "a.md",
    open,
    onClose: vi.fn(),
    onOpenNote: vi.fn(),
    draft: "# A 笔记\n\n#x #y",
    kind: "markdown" as const,
    onChange: vi.fn(),
  };
  render(
    <QueryClientProvider client={queryClient}>
      <WikiPanel {...props} />
    </QueryClientProvider>
  );
  return props;
}

describe("WikiPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    wikiApiMock.unlinkedMentions.mockResolvedValue({ items: [], truncated: false });
    wikiApiMock.convertMentions.mockResolvedValue(0);
    useToastStore.getState().clear();
  });

  it("展示当前笔记标签 / 引用 / 反向链接", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    renderPanel();

    expect(await screen.findByText("x")).toBeTruthy();
    expect(screen.getByText("y")).toBeTruthy();
    expect(await screen.findByText("未创建")).toBeTruthy();
    expect(screen.getByText("C 笔记")).toBeTruthy();
  });

  it("标签区只读展示，不再提供编辑页内的添加入口", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    renderPanel();

    expect(await screen.findByText("x")).toBeTruthy();
    expect(screen.queryByLabelText("添加标签（可用逗号分隔）")).toBeNull();
    expect(screen.queryByRole("button", { name: /移除标签/ })).toBeNull();
  });

  it("创建未存在的引用笔记时写入空 tags frontmatter", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    noteApiMock.create.mockResolvedValue({ path: "missing.md", kind: "markdown", title: "missing", updatedAt: 0 });
    renderPanel();

    fireEvent.click(await screen.findByText("创建笔记"));
    await waitFor(() => {
      expect(noteApiMock.create).toHaveBeenCalledWith("missing.md", "markdown", "---\ntags: []\n---\n\n# missing\n");
    });
  });

  it("创建未存在的引用笔记失败时推送错误提示", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    noteApiMock.create.mockRejectedValue(new Error("disk full"));
    renderPanel();

    fireEvent.click(await screen.findByText("创建笔记"));

    await waitFor(() => {
      expect(useToastStore.getState().items.some((item) => item.message.includes("disk full"))).toBe(true);
    });
  });
});

describe("WikiPanel 导航与关闭", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("点击已创建引用打开目标笔记", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    const props = renderPanel();
    await screen.findByText("B 笔记");
    fireEvent.click(screen.getByText("B 笔记"));
    expect(props.onOpenNote).toHaveBeenCalledWith("sub/b.md");
  });

  it("点击反向链接打开对应笔记", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    const props = renderPanel();
    await screen.findByText("C 笔记");
    fireEvent.click(screen.getByText("C 笔记"));
    expect(props.onOpenNote).toHaveBeenCalledWith("c.md");
  });

  it("关闭时返回 null", () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WikiPanel repoPath="/repo" path="a.md" open={false} onClose={vi.fn()} onOpenNote={vi.fn()} draft="" kind="markdown" onChange={vi.fn()} />
      </QueryClientProvider>
    );
    expect(container.firstChild).toBeNull();
  });
});

const DIAG_NOTES = [
  { path: "a.md", title: "A 笔记", tags: [], aliases: [], links: ["B 笔记", "缺页"], headings: [], linkContexts: [{ target: "缺页", line: 2, snippet: "见 [[缺页]]" }] },
  { path: "b.md", title: "B 笔记", tags: [], aliases: [], links: ["A 笔记"], headings: [] },
  { path: "c.md", title: "同名", tags: [], aliases: [], links: ["A 笔记"], headings: [] },
  { path: "d.md", title: "同名", tags: [], aliases: [], links: ["A 笔记"], headings: [] },
  { path: "e.md", title: "孤立", tags: [], aliases: [], links: [], headings: [] },
];

describe("WikiPanel 诊断与未链接提及", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    wikiApiMock.unlinkedMentions.mockResolvedValue({ items: [], truncated: false });
  });

  it("展示断链、重复标题与孤立笔记，点击断链定位来源", async () => {
    wikiApiMock.index.mockResolvedValue(DIAG_NOTES);
    const props = renderPanel();
    expect(await screen.findByText("未解析双链（1）")).toBeTruthy();
    expect(screen.getByText("重复标题（1）")).toBeTruthy();
    expect(screen.getByText("孤立笔记（1）")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /缺页/ }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onOpenNote).toHaveBeenCalledWith("a.md", { path: "a.md", line: 2 });
  });

  it("未链接提及扫描失败时展示错误并可刷新", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    wikiApiMock.unlinkedMentions
      .mockRejectedValueOnce(new Error("扫描失败"))
      .mockResolvedValueOnce({
        items: [{ sourcePath: "c.md", sourceTitle: "C 笔记", term: "A 笔记", line: 1, snippet: "见 A 笔记", occurrence: 0 }],
        truncated: true,
      });
    renderPanel();

    expect(await screen.findByText("未链接提及扫描失败：扫描失败")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    expect(await screen.findByText("部分来源提及超过 100 条，已截断")).toBeTruthy();
    expect(wikiApiMock.unlinkedMentions).toHaveBeenCalledTimes(2);
  });
});

describe("WikiPanel 提及筛选与逐条转换", () => {
  beforeEach(() => vi.clearAllMocks());

  it("按关键词筛选后只转换当前可见提及", async () => {
    wikiApiMock.index.mockResolvedValue(NOTES);
    wikiApiMock.unlinkedMentions.mockResolvedValue({
      items: [
        { sourcePath: "c.md", sourceTitle: "来源甲", term: "A 笔记", line: 1, snippet: "见 A 笔记", occurrence: 0 },
        { sourcePath: "x.md", sourceTitle: "来源乙", term: "A 笔记", line: 2, snippet: "另一处", occurrence: 0 },
      ],
      truncated: false,
    });
    wikiApiMock.convertMentions.mockResolvedValue(1);
    renderPanel();

    const filter = await screen.findByLabelText("筛选提及");
    fireEvent.change(filter, { target: { value: "来源乙" } });
    expect(screen.queryByText("来源甲")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "转为双链" }));

    await waitFor(() => expect(wikiApiMock.convertMentions).toHaveBeenCalledWith("a.md", [
      { sourcePath: "x.md", term: "A 笔记", occurrence: 0 },
    ]));
  });
});
