import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteWikiDto } from "@/api/types";
import { useToastStore } from "@/stores/toast.store";
import { readMarkdownTags } from "../utils/tagContent";
import { TagManagerDialog } from "./TagManagerDialog";

const apiMock = vi.hoisted(() => ({
  wikiApi: { index: vi.fn() },
  noteApi: { read: vi.fn(), batchUpdate: vi.fn() },
}));

vi.mock("@/api", () => ({
  ...apiMock,
  messageOf: (error: unknown) => (error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error)),
  isAppError: () => false,
}));

const note = (path: string, tags: string[]): NoteWikiDto => ({
  path,
  title: path.replace(/\.md$/, ""),
  tags,
  aliases: [],
  links: [],
  headings: [],
});

const NOTES = [note("a.md", ["工作"]), note("b.md", ["工作", "学习"])];

const CONTENTS: Record<string, string> = {
  "a.md": "---\ntags: [工作]\n---\n\nA",
  "b.md": "---\ntags: [工作, 学习]\n---\n\nB",
};

function renderDialog() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <TagManagerDialog open repoPath="/repo" onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose };
}

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.getState().clear();
  apiMock.wikiApi.index.mockResolvedValue(NOTES);
  apiMock.noteApi.read.mockImplementation((path: string) => Promise.resolve({ path, kind: "markdown", content: CONTENTS[path] ?? "" }));
  apiMock.noteApi.batchUpdate.mockResolvedValue(null);
});

describe("TagManagerDialog 重命名", () => {
  it("显示影响笔记数，确认后批量写回并关闭", async () => {
    const { onClose } = renderDialog();
    const row = (await screen.findByText(/#工作/)).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "重命名" }));

    expect(screen.getByText("影响 2 篇笔记")).toBeTruthy();
    const input = screen.getByLabelText("新标签名");
    fireEvent.change(input, { target: { value: "任务" } });
    fireEvent.click(screen.getByRole("button", { name: "确认重命名" }));

    await waitFor(() => expect(apiMock.noteApi.batchUpdate).toHaveBeenCalledTimes(1));
    const updates = apiMock.noteApi.batchUpdate.mock.calls[0]?.[0] as Array<{ path: string; content: string }>;
    expect(updates.map((item) => item.path).sort()).toEqual(["a.md", "b.md"]);
    expect(updates.every((item) => readMarkdownTags(item.content).tags.includes("任务"))).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("TagManagerDialog 删除与失败", () => {
  it("删除标签影响数为 1 并移除笔记中的标签", async () => {
    renderDialog();
    const row = (await screen.findByText(/#学习/)).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "删除标签" }));

    expect(screen.getByText("影响 1 篇笔记")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    await waitFor(() => expect(apiMock.noteApi.batchUpdate).toHaveBeenCalledTimes(1));
    const updates = apiMock.noteApi.batchUpdate.mock.calls[0]?.[0] as Array<{ path: string; content: string }>;
    expect(updates.map((item) => item.path)).toEqual(["b.md"]);
    expect(readMarkdownTags(updates[0]?.content ?? "").tags).toEqual(["工作"]);
  });

  it("写回失败时展示错误且保留操作态", async () => {
    apiMock.noteApi.batchUpdate.mockRejectedValueOnce(new Error("磁盘已满"));
    renderDialog();
    const row = (await screen.findByText(/#学习/)).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "删除标签" }));
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    expect((await screen.findByRole("alert")).textContent).toContain("磁盘已满");
    expect(screen.getByRole("button", { name: "确认删除" })).toBeTruthy();
  });
});
