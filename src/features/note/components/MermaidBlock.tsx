import { useEffect, useRef, useState } from "react";
import { useTranslation } from "@/i18n";
import { renderMermaid } from "../utils/mermaidRender";

interface MermaidBlockProps {
  source: string;
  line?: number | undefined;
}

export function MermaidBlock({ source, line }: MermaidBlockProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    return renderMermaid(container, source, { onError: () => setError(true) });
  }, [source]);

  if (error) {
    return <div className="markdown-mermaid markdown-mermaid-error" data-line={line} role="alert">
      <div>{t("note.mermaidRenderFailed")}</div>
      <pre><code>{source}</code></pre>
    </div>;
  }
  return <div ref={ref} className="markdown-mermaid" data-line={line} aria-label="Mermaid diagram" />;
}
