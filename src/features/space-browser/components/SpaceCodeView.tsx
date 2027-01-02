import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "@/i18n";
import { capSource, highlightSource, MAX_VIEW_LINES, plainLines, type HighlightLine } from "../utils/codeHighlight";
import { languageForPath } from "../utils/language";

interface Highlighted {
  source: string;
  language: string;
  lines: HighlightLine[];
}

/** VS Code 风格只读代码视图：行号 + 语法高亮 + 横向滚动；先按预算裁剪再高亮。 */
export function SpaceCodeView({ source, path }: { source: string; path: string }) {
  const { t } = useTranslation();
  const language = languageForPath(path);
  const { text, truncated } = useMemo(() => capSource(source), [source]);
  const plain = useMemo(() => plainLines(text), [text]);
  const [highlighted, setHighlighted] = useState<Highlighted | null>(null);

  useEffect(() => {
    if (!language) return;
    let active = true;
    void highlightSource(text, language).then((lines) => {
      if (active) setHighlighted({ source: text, language, lines });
    });
    return () => {
      active = false;
    };
  }, [text, language]);

  const lines = highlighted && highlighted.source === text && highlighted.language === language ? highlighted.lines : plain;

  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <div
        className="space-code-view h-full overflow-auto overscroll-contain"
        role="region"
        aria-label={t("spaces.fileContent")}
        tabIndex={0}
      >
        <div className="min-w-max py-2 font-mono text-[13px] leading-5">
          {lines.map((tokens, index) => (
            <div key={index} className="flex">
              <span className="space-code-gutter sticky left-0 z-[1] w-12 shrink-0 select-none pr-3 text-right text-text-tertiary" aria-hidden="true">
                {index + 1}
              </span>
              <code className="space-code-content whitespace-pre pr-6" tabIndex={-1}>
                {tokens.length > 0 ? tokens.map((token, tokenIndex) => (token.className ? <span key={tokenIndex} className={token.className}>{token.text}</span> : token.text)) : " "}
              </code>
            </div>
          ))}
        </div>
        {truncated ? (
          <p className="sticky left-0 border-t border-border bg-bg-secondary px-3 py-1.5 text-[11px] text-text-tertiary">
            {t("spaces.previewTruncated", { count: MAX_VIEW_LINES })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
