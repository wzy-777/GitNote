import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DeleteConfirmDialog, type PendingDelete } from "./DeleteConfirmDialog";

const NOTE: PendingDelete = { path: "daily/a.md", name: "a.md", isFolder: false };
const FOLDER: PendingDelete = { path: "daily", name: "daily", isFolder: true };

function renderDialog(pending: PendingDelete | null, overrides: { busy?: boolean } = {}) {
  const onConfirm = vi.fn();
  render(
    <DeleteConfirmDialog
      pending={pending}
      busy={overrides.busy ?? false}
      onClose={vi.fn()}
      onConfirm={onConfirm}
    />,
  );
  return { onConfirm };
}

describe("DeleteConfirmDialog", () => {
  it("删除笔记前提示不可恢复", () => {
    renderDialog(NOTE);
    expect(screen.getByText("删除后无法恢复。")).toBeTruthy();
  });

  it("删除目录前提示目录内容将被永久删除", () => {
    renderDialog(FOLDER);
    expect(screen.getByText("目录及其中的笔记将被永久删除，无法恢复。")).toBeTruthy();
  });

  it("删除进行中时禁用确认按钮", () => {
    renderDialog(NOTE, { busy: true });
    expect(screen.getByRole("button", { name: "删除中…" }).hasAttribute("disabled")).toBe(true);
  });

  it("没有待删除目标时不渲染", () => {
    const { container } = render(
      <DeleteConfirmDialog pending={null} busy={false} onClose={vi.fn()} onConfirm={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("点击删除触发确认回调", () => {
    const { onConfirm } = renderDialog(NOTE);
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
