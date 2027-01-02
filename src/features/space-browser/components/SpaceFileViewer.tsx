import { ChevronRight, Lock, X } from "lucide-react";
import { isAppError, messageOf } from "@/api";
import { useSpaceFileQuery, useSpaceListQuery } from "@/queries/space.queries";
import { useUiStore } from "@/stores/ui.store";
import { useTranslation } from "@/i18n";
import { baseNameOf } from "../utils/fileVisual";
import { SpaceCodeView } from "./SpaceCodeView";
import { SpaceFileIcon } from "./SpaceFileIcon";
import { ViewerEmptyState, ViewerLoadingState, ViewerUnsupportedState } from "./SpaceViewerStates";

/** 工作台主区域的同步文件夹只读文件视图（VS Code 风格）：标签 + 面包屑 + 代码 / 图标兜底。 */
export function SpaceFileViewer({ spaceId }: { spaceId: string }) {
  const { t } = useTranslation();
  const noteTheme = useUiStore((state) => state.noteTheme);
  const filePath = useUiStore((state) => state.browsingFilePath);
  const closeFile = useUiStore((state) => state.closeSpaceFile);
  const { data: spaces = [], isLoading } = useSpaceListQuery();
  const space = spaces.find((item) => item.id === spaceId || item.spaceId === spaceId) ?? null;
  const preview = useSpaceFileQuery(space?.spaceId ?? null, filePath);

  if (!space?.spaceId) {
    return (
      <div data-note-theme={noteTheme} className="note-theme-surface flex h-full min-h-0 flex-col">
        <p className="p-4 text-xs text-text-tertiary">{isLoading ? t("common.loading") : t("spaces.browserUnavailable")}</p>
      </div>
    );
  }

  return (
    <div data-note-theme={noteTheme} className="note-theme-surface space-file-viewer flex h-full min-h-0 flex-col overflow-hidden">
      {filePath ? (
        <>
          <FileTab path={filePath} onClose={closeFile} />
          <Breadcrumbs spaceName={space.name} path={filePath} />
          <FileContent
            filePath={filePath}
            data={preview.data}
            loading={preview.isLoading}
            error={preview.error}
            onRetry={() => void preview.refetch()}
          />
        </>
      ) : (
        <ViewerEmptyState spaceName={space.name} />
      )}
    </div>
  );
}

function FileTab({ path, onClose }: { path: string; onClose: () => void }) {
  const { t } = useTranslation();
  const name = baseNameOf(path);
  return (
    <div className="flex shrink-0 items-stretch border-b border-border bg-bg-secondary">
      <div className="flex min-w-0 max-w-[min(20rem,calc(100vw-5.5rem))] items-center gap-0.5 border-t-2 border-t-accent bg-bg-primary pl-2.5 pr-1">
        <div role="tablist" aria-label={t("spaces.fileContent")} className="flex min-w-0 flex-1 items-center">
          <div
            role="tab"
            aria-selected="true"
            tabIndex={0}
            title={path}
            className="flex min-h-6 min-w-0 flex-1 items-center gap-1.5 py-1.5 outline-none focus-visible:rounded focus-visible:ring-1 focus-visible:ring-accent max-md:min-h-11"
          >
            <SpaceFileIcon name={name} size={14} />
            <span className="min-w-0 flex-1 truncate text-[13px] leading-5 text-text-primary">{name}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("spaces.closeFile")}
          className="grid h-6 w-6 shrink-0 place-items-center rounded text-text-tertiary transition-colors hover:bg-bg-tertiary hover:text-text-primary max-md:h-11 max-md:w-11"
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      <span className="ml-auto flex shrink-0 items-center gap-1 pr-2.5 text-[11px] text-text-tertiary">
        <Lock size={11} aria-hidden="true" />
        <span className="max-sm:hidden">{t("spaces.readOnly")}</span>
      </span>
    </div>
  );
}

function Breadcrumbs({ spaceName, path }: { spaceName: string; path: string }) {
  const segments = path.split("/").filter(Boolean);
  return (
    <div className="space-breadcrumbs flex min-w-0 shrink-0 items-center gap-0.5 overflow-hidden border-b border-border px-3 py-1 text-[11px] leading-4 text-text-tertiary">
      <span className="max-w-[36%] shrink-0 truncate">{spaceName}</span>
      {segments.map((segment, index) => (
        <span key={`${segment}-${index}`} className="flex min-w-0 items-center gap-0.5">
          <ChevronRight size={11} className="shrink-0" aria-hidden="true" />
          <span className={index === segments.length - 1 ? "truncate text-text-secondary" : "truncate"}>{segment}</span>
        </span>
      ))}
    </div>
  );
}

interface FileContentProps {
  filePath: string;
  data: string | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
}

const PREVIEW_ERROR_KEYS: Record<string, "spaces.previewTooLarge" | "spaces.previewNotText" | "spaces.previewMissing"> = {
  SPACE_9002: "spaces.previewTooLarge",
  SPACE_9003: "spaces.previewNotText",
  SPACE_9004: "spaces.previewMissing",
};

function FileContent({ filePath, data, loading, error, onRetry }: FileContentProps) {
  const { t } = useTranslation();
  if (error) {
    const code = isAppError(error) ? error.code : null;
    const key = code ? PREVIEW_ERROR_KEYS[code] : undefined;
    const message = key ? t(key) : t("spaces.previewFailed", { message: messageOf(error) });
    return <ViewerUnsupportedState path={filePath} message={message} onRetry={key ? undefined : onRetry} />;
  }
  if (loading || data === undefined) return <ViewerLoadingState />;
  return <SpaceCodeView key={filePath} source={data} path={filePath} />;
}
