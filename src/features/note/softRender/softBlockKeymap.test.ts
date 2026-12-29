import { GFM, parser } from "@lezer/markdown";
import { EditorSelection, EditorState, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSoftBlockEntries, type SoftBlockFieldState } from "./utils/blockNavigation";
import { planSoftRender } from "./utils/plan";
import { moveAcrossSoftBlock } from "./softBlockKeymap";

const md = parser.configure([GFM]);
const fence = "`".repeat(3);
const DOC = `before\n\n${fence}js\nconst a = 1;\nconst b = 2;\n${fence}\n\nafter`;
const lines = DOC.split("\n");
const lineStart = (line: number): number => {
  let pos = 0;
  for (let i = 1; i < line; i++) pos += (lines[i - 1]?.length ?? 0) + 1;
  return pos;
};

function createHarness(anchor = lineStart(7)) {
  const plan = planSoftRender(md.parse(DOC), DOC, 0);
  const blocks = buildSoftBlockEntries(EditorState.create({ doc: DOC }).doc, plan.widgets);
  const field = StateField.define<SoftBlockFieldState>({
    create: () => ({ blocks }),
    update: (value) => value,
  });
  const view = new EditorView({
    state: EditorState.create({ doc: DOC, selection: { anchor }, extensions: [field] }),
    parent: document.body,
  });
  return { view, field };
}

let views: EditorView[] = [];

beforeEach(() => {
  document.body.innerHTML = "";
  views = [];
});

afterEach(() => {
  for (const view of views) view.destroy();
});

function track(view: EditorView): EditorView {
  views.push(view);
  return view;
}

describe("moveAcrossSoftBlock", () => {
  it("默认移动跳过块时接管：非 Shift 落进块内，Shift 保留 anchor 并清掉旧 goalColumn", () => {
    const { view, field } = createHarness();
    track(view);
    vi.spyOn(view, "moveVertically").mockReturnValue(EditorSelection.cursor(lineStart(2), 1, undefined, 96));

    expect(moveAcrossSoftBlock(view, field, false, false)).toBe(true);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(lineStart(5));
    expect(view.state.selection.main.goalColumn).toBeUndefined();

    view.dispatch({ selection: { anchor: lineStart(7) } });
    expect(moveAcrossSoftBlock(view, field, false, true)).toBe(true);
    const range = view.state.selection.main;
    expect(range.anchor).toBe(lineStart(7));
    expect(range.head).toBe(lineStart(5));
    expect(range.from).toBe(lineStart(5));
    expect(range.to).toBe(lineStart(7));
    expect(range.goalColumn).toBeUndefined();
  });

  it("默认移动未跨块时不接管", () => {
    const { view, field } = createHarness(lineStart(8));
    track(view);
    vi.spyOn(view, "moveVertically").mockReturnValue(EditorSelection.cursor(lineStart(7)));
    expect(moveAcrossSoftBlock(view, field, false, false)).toBe(false);
    expect(moveAcrossSoftBlock(view, field, false, true)).toBe(false);
    expect(view.state.selection.main.head).toBe(lineStart(8));
  });

  it("非 Shift 且已有选区时交回默认折叠选区逻辑", () => {
    const { view, field } = createHarness();
    track(view);
    view.dispatch({ selection: EditorSelection.range(lineStart(8), lineStart(6)) });
    const spy = vi.spyOn(view, "moveVertically");
    expect(moveAcrossSoftBlock(view, field, false, false)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it("没有软渲染块时直接交回默认逻辑", () => {
    const field = StateField.define<SoftBlockFieldState>({
      create: () => ({ blocks: [] }),
      update: (value) => value,
    });
    const view = new EditorView({
      state: EditorState.create({ doc: DOC, extensions: [field] }),
      parent: document.body,
    });
    track(view);
    const spy = vi.spyOn(view, "moveVertically");
    expect(moveAcrossSoftBlock(view, field, true, false)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
});
