import { useEffect, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import { useTranslation } from "@/i18n";
import { useSessionStore, type NoteNavigationTarget } from "@/stores/session.store";
import { useToastStore } from "@/stores/toast.store";
import { normalizeWikiHeading } from "@/features/wiki/utils/wiki";
import { markdownNavigationLine } from "../utils/navigation";

interface Options {
  kind: "markdown" | "richText";
  loaded: boolean;
  navigationTarget: NoteNavigationTarget | null;
  navigationNonce: number;
  notePath: string | null;
  readyView: EditorView | null;
  viewRef: RefObject<EditorView | null>;
  draft: string;
  mode?: "edit" | "source" | "split" | "preview";
  previewRef?: RefObject<HTMLDivElement | null>;
}

/** Markdown 跨笔记定位：标题优先按当前源码重查，仅行号目标才信任 line；预览模式滚动预览 DOM。 */
export function useMarkdownNavigation(options: Options): void {
  const { kind, loaded, navigationTarget, navigationNonce, notePath, readyView, viewRef, draft, mode, previewRef } = options;
  const { t } = useTranslation();
  useEffect(() => {
    if (kind !== "markdown" || !loaded || !navigationTarget || navigationTarget.path !== notePath) return;
    const lineNumber = markdownNavigationLine(draft, navigationTarget);
    if (mode === "preview") {
      let attempts = 0;
      let frame = 0;
      const tryScroll = () => {
        const root = previewRef?.current ?? null;
        const ok = root ? scrollPreview(root, navigationTarget, lineNumber) : false;
        if (ok) {
          useSessionStore.getState().clearNavigation(navigationNonce);
          return;
        }
        attempts += 1;
        if (attempts < 12) {
          frame = requestAnimationFrame(tryScroll);
          return;
        }
        if (navigationTarget.heading) {
          useToastStore.getState().push(t("wiki.headingMissing", { heading: navigationTarget.heading }), "info");
        }
        useSessionStore.getState().clearNavigation(navigationNonce);
      };
      tryScroll();
      return () => cancelAnimationFrame(frame);
    }
    const view = readyView ?? viewRef.current;
    if (!view) return;
    if (lineNumber) {
      const line = view.state.doc.line(Math.min(Math.max(lineNumber, 1), view.state.doc.lines));
      view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: "center" }) });
      view.focus();
    } else if (navigationTarget.heading) {
      useToastStore.getState().push(t("wiki.headingMissing", { heading: navigationTarget.heading }), "info");
    }
    useSessionStore.getState().clearNavigation(navigationNonce);
  }, [kind, loaded, navigationTarget, navigationNonce, notePath, readyView, viewRef, draft, mode, previewRef, t]);
}

function scrollPreview(root: HTMLElement, target: NoteNavigationTarget, lineNumber: number | null): boolean {
  if (target.heading) {
    const needle = normalizeWikiHeading(target.heading);
    const headings = root.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6");
    const matched = Array.from(headings).find((heading) => normalizeWikiHeading(heading.textContent ?? "") === needle);
    if (matched) {
      matched.scrollIntoView({ block: "center" });
      return true;
    }
    return false;
  }
  if (lineNumber) {
    const anchors = Array.from(root.querySelectorAll<HTMLElement>("[data-line]"))
      .map((element) => ({ element, line: Number(element.dataset.line) }))
      .filter((item) => Number.isFinite(item.line));
    const before = anchors.filter((item) => item.line <= lineNumber);
    const targetEl = before.at(-1)?.element ?? anchors[0]?.element;
    if (targetEl) {
      targetEl.scrollIntoView({ block: "center" });
      return true;
    }
  }
  return lineNumber !== null;
}
