import { Files, LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslation } from "@/i18n";
import { baseNameOf, fileVisualFor } from "../utils/fileVisual";
import { FileCategoryIcon } from "./SpaceFileIcon";

/** 未选择文件时的空态（VS Code 编辑器空态风格）。 */
export function ViewerEmptyState({ spaceName }: { spaceName: string }) {
  const { t } = useTranslation();
  return (
    <div className="space-viewer-state flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
      <Files size={44} strokeWidth={1.1} className="text-text-tertiary/60" aria-hidden="true" />
      <p className="text-sm text-text-secondary">{t("spaces.viewerEmpty")}</p>
      <p className="max-w-xs truncate text-xs text-text-tertiary">{spaceName}</p>
    </div>
  );
}

/** 读取中的占位态。 */
export function ViewerLoadingState() {
  const { t } = useTranslation();
  return (
    <div className="space-viewer-state flex min-h-0 flex-1 items-center justify-center gap-2 p-6 text-xs text-text-tertiary" role="status">
      <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
      {t("spaces.previewLoading")}
    </div>
  );
}

interface ViewerUnsupportedStateProps {
  path: string;
  message: string;
  onRetry?: (() => void) | undefined;
}

/** 无法显示（二进制 / 非 UTF-8 / 过大 / 读取失败）时用文件类型图标 + 说明替代内容。 */
export function ViewerUnsupportedState({ path, message, onRetry }: ViewerUnsupportedStateProps) {
  const { t } = useTranslation();
  const visual = fileVisualFor(path);
  return (
    <div className="space-viewer-state flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="grid h-20 w-20 place-items-center rounded-2xl bg-bg-secondary">
        <FileCategoryIcon category={visual.category} tone={visual.tone} size={44} strokeWidth={1.3} />
      </div>
      <div className="min-w-0 max-w-md">
        <p className="truncate text-sm font-medium text-text-primary" title={path}>{baseNameOf(path)}</p>
        <p className="mt-1 text-xs leading-5 text-text-secondary">{message}</p>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary max-md:min-h-11"
        >
          <RefreshCw size={12} aria-hidden="true" />
          {t("common.retry")}
        </button>
      ) : null}
    </div>
  );
}
