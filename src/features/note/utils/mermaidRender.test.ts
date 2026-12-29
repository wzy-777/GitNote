import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { initializeMock, renderMock } = vi.hoisted(() => ({
  initializeMock: vi.fn(),
  renderMock: vi.fn(),
}));

vi.mock("mermaid", () => ({
  default: { initialize: initializeMock, render: renderMock },
}));

import { renderMermaid } from "./mermaidRender";
import { mermaidConfig } from "./mermaidTheme";

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  initializeMock.mockClear();
  renderMock.mockReset();
  renderMock.mockResolvedValue({ svg: '<svg data-test="diagram" />' });
  document.body.innerHTML = "";
});

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

describe("renderMermaid 跟随阅读主题", () => {
  it("主题变化后重新渲染同一容器，取消后停止监听", async () => {
    const surface = document.createElement("div");
    surface.className = "note-theme-surface";
    surface.style.setProperty("--note-bg", "#ffffff");
    const container = document.createElement("div");
    surface.append(container);
    document.body.append(surface);

    const cancel = renderMermaid(container, "graph TD; A-->B;");
    await flush();
    expect(container.innerHTML).toContain("<svg");
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(initializeMock).toHaveBeenCalled();

    surface.style.setProperty("--note-bg", "#111827");
    document.documentElement.dataset.theme = "dark";
    await flush();
    expect(renderMock).toHaveBeenCalledTimes(2);

    cancel();
    document.documentElement.dataset.theme = "light";
    await flush();
    expect(renderMock).toHaveBeenCalledTimes(2);
  });

  it("主题签名未变化时不重复渲染", async () => {
    const surface = document.createElement("div");
    surface.className = "note-theme-surface";
    surface.style.setProperty("--note-bg", "#ffffff");
    const container = document.createElement("div");
    surface.append(container);
    document.body.append(surface);

    const cancel = renderMermaid(container, "graph");
    await flush();
    expect(renderMock).toHaveBeenCalledTimes(1);

    // 右键菜单 / 主题选择器也会挂 data-note-theme，但纸张 token 没变。
    const menu = document.createElement("div");
    menu.dataset.noteTheme = "classic";
    document.body.append(menu);
    await flush();
    expect(renderMock).toHaveBeenCalledTimes(1);
    cancel();
  });

  it("渲染失败且未提供 onError 时回退为源码文本", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    renderMock.mockRejectedValueOnce(new Error("boom"));

    const cancel = renderMermaid(container, "broken diagram");
    await flush();
    expect(container.textContent).toBe("broken diagram");
    cancel();
  });

  it("提供 onError 时交给调用方展示错误态", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const onError = vi.fn();
    renderMock.mockRejectedValueOnce(new Error("boom"));

    const cancel = renderMermaid(container, "broken diagram", { onError });
    await flush();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe("");
    cancel();
  });
});

describe("renderMermaid onRendered 回调", () => {
  it("渲染成功与失败回退都会调用 onRendered", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const onRendered = vi.fn();

    const cancelSuccess = renderMermaid(container, "graph TD; A-->B;", { onRendered });
    await flush();
    expect(onRendered).toHaveBeenCalledTimes(1);
    cancelSuccess();

    renderMock.mockRejectedValueOnce(new Error("boom"));
    const cancelError = renderMermaid(container, "broken diagram", { onRendered });
    await flush();
    expect(onRendered).toHaveBeenCalledTimes(2);
    cancelError();
  });
});

describe("renderMermaid 在途渲染失效", () => {
  it("A→B→A 快速切换时，B 的在途结果不会覆盖已显示的 A", async () => {
    const surface = document.createElement("div");
    surface.className = "note-theme-surface";
    surface.style.setProperty("--note-bg", "#ffffff");
    const container = document.createElement("div");
    surface.append(container);
    document.body.append(surface);
    const signatureA = JSON.stringify(mermaidConfig(container));
    let resolveB: (result: { svg: string; signature: string }) => void = () => undefined;
    renderMock.mockResolvedValueOnce({ svg: '<svg data-test="A" />', signature: signatureA });
    renderMock.mockImplementationOnce(() => new Promise((resolve) => { resolveB = resolve; }));
    const onRendered = vi.fn();

    const cancel = renderMermaid(container, "graph A", { onRendered });
    await flush();
    expect(container.innerHTML).toContain('data-test="A"');

    surface.style.setProperty("--note-bg", "#111827");
    document.documentElement.dataset.theme = "dark";
    await flush();
    expect(renderMock).toHaveBeenCalledTimes(2);

    surface.style.setProperty("--note-bg", "#ffffff");
    document.documentElement.dataset.theme = "light";
    await flush();
    resolveB({ svg: '<svg data-test="B" />', signature: "stale" });
    await flush();
    expect(container.innerHTML).toContain('data-test="A"');
    expect(container.innerHTML).not.toContain('data-test="B"');
    expect(onRendered).toHaveBeenCalledTimes(1);
    cancel();
  });
});
