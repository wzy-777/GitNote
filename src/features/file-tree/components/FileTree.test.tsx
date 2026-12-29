import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui.store";
import { FileTree } from "./FileTree";

function renderTree() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FileTree
        repoPath={null}
        onSelect={vi.fn()}
        onRequestNew={vi.fn()}
        onRequestFolder={vi.fn()}
        onRequestImport={vi.fn()}
        onRequestImportNotes={vi.fn()}
        onRequestMove={vi.fn()}
        onRequestRename={vi.fn()}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useUiStore.setState({ locale: "zh-CN", addRepoDialogOpen: false });
});

describe("FileTree 未绑定仓库", () => {
  it("显示无仓库空态而不是一直加载", () => {
    renderTree();
    expect(screen.getByText("还没有笔记仓库")).toBeTruthy();
    expect(screen.getByText("绑定已有仓库或新建一个笔记仓库后即可开始写作。")).toBeTruthy();
    expect(screen.queryByText("加载中…")).toBeNull();
  });

  it("点击「添加笔记空间」打开全局添加仓库弹窗", () => {
    renderTree();
    fireEvent.click(screen.getByRole("button", { name: "添加笔记空间" }));
    expect(useUiStore.getState().addRepoDialogOpen).toBe(true);
  });
});
