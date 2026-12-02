import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigateMock = vi.hoisted(() => vi.fn());
const switchMutate = vi.hoisted(() => vi.fn());
const spaces = vi.hoisted(() => [
  { id: "n1", spaceId: "n1", kind: "notebook", name: "my-notes", remoteUrl: null, identity: "valid", active: true },
  { id: "n2", spaceId: "n2", kind: "notebook", name: "work", remoteUrl: null, identity: "valid", active: false },
  { id: "s1", spaceId: "s1", kind: "syncFolder", name: "docs", remoteUrl: null, identity: "valid", active: false },
]);

vi.mock("react-router", () => ({ useNavigate: () => navigateMock }));
vi.mock("@/queries/space.queries", () => ({
  useSpaceListQuery: () => ({ data: spaces }),
  useSwitchSpaceMutation: () => ({ mutate: switchMutate, isPending: false }),
}));

import { SpaceSidebarSections } from "./SpaceSidebarSections";

beforeEach(() => {
  navigateMock.mockReset();
  switchMutate.mockReset();
});

describe("SpaceSidebarSections", () => {
  it("分组列出笔记空间与同步文件夹", () => {
    render(<SpaceSidebarSections />);
    expect(screen.getByText("笔记空间")).toBeTruthy();
    expect(screen.getByText("同步文件夹")).toBeTruthy();
    expect(screen.getByText("my-notes")).toBeTruthy();
    expect(screen.getByText("docs")).toBeTruthy();
  });

  it("点击同步文件夹进入空间工作台并选中", () => {
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByText("docs"));
    expect(navigateMock).toHaveBeenCalledWith("/spaces", { state: { spaceId: "s1" } });
  });

  it("点击其他笔记空间切换仓库", () => {
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByText("work"));
    expect(switchMutate).toHaveBeenCalledWith(spaces[1]);
  });

  it("当前笔记空间不重复切换", () => {
    render(<SpaceSidebarSections />);
    fireEvent.click(screen.getByText("my-notes"));
    expect(switchMutate).not.toHaveBeenCalled();
  });
});
