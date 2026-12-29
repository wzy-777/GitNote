import { mermaidConfig } from "./mermaidTheme";
import { subscribeMermaidTheme } from "./mermaidThemeChange";

let mermaidModule: typeof import("mermaid")["default"] | null = null;

async function loadMermaid(): Promise<typeof import("mermaid")["default"]> {
  if (mermaidModule) return mermaidModule;
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize(mermaidConfig(null));
  mermaidModule = mermaid;
  return mermaid;
}

let idCounter = 0;
/** mermaid.initialize 是全局配置，并发渲染会互相覆盖；串行执行保证每次 render 用它自己的主题。 */
let renderChain: Promise<void> = Promise.resolve();

export interface MermaidRenderOptions {
  /** 渲染失败时回调；未提供时把源码作为纯文本显示。 */
  onError?: () => void;
  /** 每次 SVG 渲染/回退写入 DOM 后回调（编辑器用它触发高度重测）。 */
  onRendered?: () => void;
}

/**
 * 在 container 中渲染 Mermaid 图表，并在阅读主题（含 classic 跟随应用明暗）变化时自动重绘。
 * 返回取消函数：组件卸载 / widget 销毁时必须调用，避免继续监听主题变化。
 */
export function renderMermaid(
  container: HTMLElement,
  source: string,
  options: MermaidRenderOptions = {},
): () => void {
  let latest = 0;
  let lastSignature: string | null = null;

  const render = (force = false): void => {
    // 主题选择器 / 右键菜单也会挂 data-note-theme；只有 Mermaid 实际使用的
    // 主题 token（纸张色、明暗、字体）变化时才重绘，避免无谓的图表重排。
    const signature = JSON.stringify(mermaidConfig(container));
    if (!force && signature === lastSignature) {
      // 已显示主题就是当前主题：让仍在排队/渲染中的其他主题结果失效，避免回切后被旧结果覆盖。
      latest += 1;
      return;
    }
    const version = ++latest;
    void enqueueRender(container, source).then(
      ({ svg, signature: renderedSignature }) => {
        if (version !== latest) return;
        lastSignature = renderedSignature;
        container.innerHTML = svg;
        options.onRendered?.();
      },
      () => {
        if (version !== latest) return;
        lastSignature = signature;
        if (options.onError) options.onError();
        else container.textContent = source;
        options.onRendered?.();
      },
    );
  };

  render(true);
  const unsubscribe = subscribeMermaidTheme(() => {
    // 只读预览渲染失败后会挂载错误态、原容器离开文档；此时无需再按主题重绘。
    if (container.isConnected) render();
  });
  return () => {
    latest += 1;
    unsubscribe();
  };
}

interface MermaidRenderResult {
  svg: string;
  signature: string;
}

function enqueueRender(container: HTMLElement, source: string): Promise<MermaidRenderResult> {
  const run = renderChain.then(() => renderSvg(container, source));
  renderChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function renderSvg(container: HTMLElement, source: string): Promise<MermaidRenderResult> {
  const mermaid = await loadMermaid();
  const config = mermaidConfig(container);
  mermaid.initialize(config);
  const id = `cm-sr-mermaid-${Date.now()}-${++idCounter}`;
  const { svg } = await mermaid.render(id, source);
  return { svg, signature: JSON.stringify(config) };
}
