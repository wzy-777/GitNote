import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TagDialog } from "./TagDialog";
import { readMarkdownTags } from "../utils/tagContent";

const apiMock = vi.hoisted(() => ({ wikiApi: { index: vi.fn() } }));
vi.mock("@/api", () => apiMock);

const NOTES = [
  { path: "a.md", title: "A 笔记", tags: ["工作", "产品"], links: [] },
  { path: "b.md", title: "B 笔记", tags: ["产品"], links: [] },
];

function renderDialog(overrides: Partial<Parameters<typeof TagDialog>[0]> = {}) {
  const props: Parameters<typeof TagDialog>[0] = {
    open: true,
    repoPath: "/repo",
    draft: "",
    kind: "markdown",
    noteTheme: "classic",
    onChange: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <TagDialog {...props} />
    </QueryClientProvider>,
  );
  return props;
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.wikiApi.index.mockResolvedValue(NOTES);
});

describe("TagDialog / 展示与移除", () => {
  it("展示当前标签并可移除，且继承笔记主题", () => {
    const props = renderDialog({ draft: "正文 #工作 #项目" });
    const dialog = screen.getByRole("dialog", { name: "添加标签" });
    expect(dialog.getAttribute("data-note-theme")).toBe("classic");
    expect(screen.getByText("工作")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "移除标签 工作" }));
    expect(readMarkdownTags(vi.mocked(props.onChange).mock.calls[0]?.[0] as string)).toEqual({ tags: ["项目"], canonical: true });
  });
});

describe("TagDialog / 添加", () => {
  it("输入新标签按 Enter 写入 frontmatter", () => {
    const props = renderDialog({ draft: "正文" });
    const input = screen.getByLabelText("添加标签（可用逗号分隔）");
    fireEvent.change(input, { target: { value: "新标签" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const next = vi.mocked(props.onChange).mock.calls[0]?.[0] as string;
    expect(readMarkdownTags(next)).toEqual({ tags: ["新标签"], canonical: true });
    expect(next).toContain("正文");
  });

  it("点击「添加」按钮提交输入", () => {
    const props = renderDialog({ draft: "正文" });
    const input = screen.getByLabelText("添加标签（可用逗号分隔）");
    fireEvent.change(input, { target: { value: "新标签" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));

    expect(readMarkdownTags(vi.mocked(props.onChange).mock.calls[0]?.[0] as string).tags).toEqual(["新标签"]);
  });

  it("重复标签不重复追加", () => {
    const props = renderDialog({ draft: "正文 #工作" });
    const input = screen.getByLabelText("添加标签（可用逗号分隔）");
    fireEvent.change(input, { target: { value: "工作" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("逗号分隔一次添加多个标签", () => {
    const props = renderDialog({ draft: "正文" });
    const input = screen.getByLabelText("添加标签（可用逗号分隔）");
    fireEvent.change(input, { target: { value: "工作, 灵感" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(readMarkdownTags(vi.mocked(props.onChange).mock.calls[0]?.[0] as string).tags).toEqual(["工作", "灵感"]);
  });

  it("点击全仓建议标签直接添加", async () => {
    const props = renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "产品" }));
    expect(readMarkdownTags(vi.mocked(props.onChange).mock.calls[0]?.[0] as string).tags).toEqual(["产品"]);
  });
});

describe("TagDialog / 富文本与输入保护", () => {
  it("富文本追加带 tag mark 的标签段落", () => {
    const draft = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "正文" }] }] });
    const onChange = vi.fn();
    renderDialog({ draft, kind: "richText", onChange });
    const input = screen.getByLabelText("添加标签（可用逗号分隔）");
    fireEvent.change(input, { target: { value: "工作" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const next = JSON.parse(onChange.mock.calls[0]?.[0] as string);
    const paragraph = next.content.at(-1);
    expect(paragraph.content[0].text).toBe("#工作");
    expect(paragraph.content[0].marks).toEqual([{ type: "tag", attrs: { tag: "工作" } }]);
  });

  it("IME 组合或空输入不提交", () => {
    const props = renderDialog();
    const input = screen.getByLabelText("添加标签（可用逗号分隔）");
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.change(input, { target: { value: "新" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });

    expect(props.onChange).not.toHaveBeenCalled();
  });

  it("关闭态不渲染", () => {
    renderDialog({ open: false });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
