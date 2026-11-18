import { useIsMobileViewport } from "@/hooks/useIsMobileViewport";
import { useTranslation } from "@/i18n";
import { useBackHandler } from "@/platform/back-navigation";
import { useConflictMerge } from "../hooks/useConflictMerge";
import type { ConflictMergeController } from "../hooks/useConflictMerge";
import { ConflictFailureBanner } from "./ConflictFailureBanner";
import { ConflictMergeHeader } from "./ConflictMergeHeader";
import { ConflictMergePlaceholder } from "./ConflictMergePlaceholder";
import { DesktopConflictPanes } from "./DesktopConflictPanes";
import { MobileConflictPanes } from "./MobileConflictPanes";
import "../conflict.css";

interface ConflictMergeDialogProps {
  repoPath: string | null;
  open: boolean;
  onClose: () => void;
}

/** 合并冲突图形化处理（P1-3）：桌面三栏对比，移动端分页签单栏 + 底部操作条 */
export function ConflictMergeDialog({ repoPath, open, onClose }: ConflictMergeDialogProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobileViewport();
  const merge = useConflictMerge(repoPath, open, onClose);
  useBackHandler(open, onClose);
  if (!open) return null;
  return (
    <div
      data-mobile-overlay="conflict"
      className="fixed inset-0 z-50 bg-black/40"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={merge.file?.path ?? t("sync.conflictMerge")}
        className="mx-auto mt-10 flex h-[80vh] w-[min(1120px,94vw)] flex-col overflow-hidden rounded-xl bg-bg-primary shadow-2xl"
      >
        <ConflictMergeHeader merge={merge} onClose={onClose} />
        <ConflictFailureBanner error={merge.error} onRetry={merge.retry} retrying={merge.resolving} />
        <ConflictMergeBody merge={merge} isMobile={isMobile} />
      </div>
    </div>
  );
}

interface ConflictMergeBodyProps {
  merge: ConflictMergeController;
  isMobile: boolean;
}

/** 主体：先兜住加载/失败/空三态，再按平台选择面板 */
function ConflictMergeBody({ merge, isMobile }: ConflictMergeBodyProps) {
  if (merge.phase !== "ready" || !merge.file) return <ConflictMergePlaceholder merge={merge} />;
  const file = merge.file;
  // key：切换冲突文件时重置移动端面板选择（本地 / 合并 / 远端）
  return isMobile ? (
    <MobileConflictPanes key={file.path} merge={merge} file={file} />
  ) : (
    <DesktopConflictPanes merge={merge} file={file} />
  );
}
