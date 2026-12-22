import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RenameNoteDialog } from "./RenameNoteDialog";

const moveMutation = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  mutate: vi.fn(),
  isPending: false,
  isError: false,
  error: null,
}));

const draftMock = vi.hoisted(() => ({
  flushPendingDrafts: vi.fn(),
}));

const apiMock = vi.hoisted(() => ({
  read: vi.fn(),
  rewrite: vi.fn(),
}));

vi.mock("@/queries/note.queries", () => ({
  useMoveNoteMutation: () => moveMutation,
}));

vi.mock("@/features/note/utils/draftRegistry", () => draftMock);

vi.mock("@/api", () => ({
  messageOf: (error: unknown) => (error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error)),
  noteApi: { read: apiMock.read },
  wikiApi: { rewriteReferences: apiMock.rewrite },
  isAppError: () => false,
}));

function renderDialog(onRenamed = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = <RenameNoteDialog rootLabel="repo" path="projects/roadmap.md" onClose={vi.fn()} onRenamed={onRenamed} />;
  return render(<QueryClientProvider client={client}>{ui as ReactNode}</QueryClientProvider>);
}

beforeEach(() => {
  moveMutation.mutateAsync.mockReset();
  moveMutation.mutateAsync.mockResolvedValue(undefined);
  draftMock.flushPendingDrafts.mockReset();
  draftMock.flushPendingDrafts.mockResolvedValue(undefined);
  apiMock.read.mockReset();
  apiMock.read.mockResolvedValue({ path: "projects/roadmap.md", kind: "markdown", content: "# Roadmap\n" });
  apiMock.rewrite.mockReset();
  apiMock.rewrite.mockResolvedValue(0);
});

describe("RenameNoteDialog / 基本校验", () => {
  it("默认展示不含扩展名的当前文件名", () => {
    renderDialog();

    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("roadmap");
  });

  it("只替换当前目录中的文件名并保留扩展名", async () => {
    renderDialog();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "q3-plan" } });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => expect(moveMutation.mutateAsync).toHaveBeenCalledWith(
      { from: "projects/roadmap.md", to: "projects/q3-plan.md" },
    ));
  });

  it("拒绝空名称和包含斜杠的路径", async () => {
    renderDialog();
    const textbox = screen.getByRole("textbox");

    fireEvent.change(textbox, { target: { value: "folder/new-name" } });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    expect(screen.getByText("请输入不含斜杠的文件名")).toBeTruthy();
    expect(moveMutation.mutateAsync).not.toHaveBeenCalled();

    fireEvent.change(textbox, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    expect(screen.getByText("请输入不含斜杠的文件名")).toBeTruthy();
    expect(moveMutation.mutateAsync).not.toHaveBeenCalled();
  });
});

describe("RenameNoteDialog / 草稿与引用重写", () => {
  it("改名前先落盘未保存草稿（草稿写回旧路径会复活已移走的文件）", async () => {
    renderDialog();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "q3-plan" } });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => expect(moveMutation.mutateAsync).toHaveBeenCalled());
    expect(draftMock.flushPendingDrafts).toHaveBeenCalledTimes(1);
    expect(draftMock.flushPendingDrafts.mock.invocationCallOrder[0] ?? 0)
      .toBeLessThan(moveMutation.mutateAsync.mock.invocationCallOrder[0] ?? 0);
  });

  it("草稿落盘失败时中止改名并展示错误", async () => {
    draftMock.flushPendingDrafts.mockRejectedValue({ code: "IO_5001", kind: "io", message: "磁盘已满", retriable: false });
    renderDialog();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "q3-plan" } });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await screen.findByText("磁盘已满");
    expect(moveMutation.mutateAsync).not.toHaveBeenCalled();
  });

  it("改名后重写旧名引用并提示更新数量", async () => {
    apiMock.read.mockResolvedValue({ path: "projects/roadmap.md", kind: "markdown", content: "---\ntitle: 路线图\naliases: [规划]\n---\n# Roadmap\n" });
    apiMock.rewrite.mockResolvedValue(2);
    const onRenamed = vi.fn();
    renderDialog(onRenamed);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "q3-plan" } });
    fireEvent.click(screen.getByRole("button", { name: "确认" }));

    await waitFor(() => expect(apiMock.rewrite).toHaveBeenCalledTimes(1));
    const [oldNames, newName] = apiMock.rewrite.mock.calls[0] as [string[], string];
    expect(oldNames).toEqual(expect.arrayContaining(["roadmap", "路线图", "规划"]));
    expect(newName).toBe("q3-plan");
    expect(onRenamed).toHaveBeenCalledWith("projects/q3-plan.md");
  });
});
