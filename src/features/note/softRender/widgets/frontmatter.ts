import { WidgetType } from "@codemirror/view";

/** 折叠的前置 frontmatter：显示属性摘要，点击进入源码编辑（光标进入区间即展开）。 */
export class FrontmatterWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly summary: string,
  ) {
    super();
  }

  eq(other: FrontmatterWidget): boolean {
    return other instanceof FrontmatterWidget
      && other.from === this.from
      && other.to === this.to
      && other.summary === this.summary;
  }

  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = "cm-sr-frontmatter-widget";
    el.dataset.srFrom = String(this.from);
    el.dataset.srTo = String(this.to);
    el.dataset.srCaret = String(this.from + 1);
    // 上下留白放在根节点的 padding 上（margin 不会被 CodeMirror 高度测量计入），
    // 卡片边框/背景由内层承载，保证高度映射与真实 DOM 一致。
    const card = document.createElement("div");
    card.className = "cm-sr-frontmatter-card";
    const label = document.createElement("span");
    label.className = "cm-sr-frontmatter-label";
    label.textContent = "frontmatter";
    const summary = document.createElement("span");
    summary.className = "cm-sr-frontmatter-summary";
    summary.textContent = this.summary;
    card.append(label, summary);
    el.appendChild(card);
    return el;
  }
}
