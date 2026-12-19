import type { SyncStatus } from "@/api/types";
import {
  errorActionOf,
  isAppError,
  messageOf,
  type AppError,
  type ErrorAction,
  type SyncHint,
  type SyncStage,
} from "@/api/error";
import { translate } from "@/i18n";
import type { TranslationKey } from "@/i18n/messages";
import type { Locale } from "@/stores/ui.store";

export type SyncTone = "synced" | "pending" | "conflict" | "offline";
export type SyncOperation = "startup" | "syncing" | "resolving" | null;

export interface SyncLabel {
  text: string;
  tone: SyncTone;
}

export interface SyncHeaderState {
  text: string;
  tone: SyncTone;
  buttonLabel: string;
  busy: boolean;
}

/** 同步失败发生在哪一段（后端补齐 stage 之前由错误码推断） */
export type SyncFailureStage = "commit" | "remote" | "push" | "sync";

export interface SyncFailureState {
  title: string;
  stage: string;
  reason: string;
  suggestion: string;
  /** 可定位到的失败文件；为空表示无法定位 */
  files: string[];
  action: ErrorAction | null;
  retriable: boolean;
}

/** 后端定位到阶段时直接采用，避免前端再猜（E4-T4） */
const BACKEND_STAGE_KEY: Record<SyncStage, TranslationKey> = {
  commit: "sync.stageCommit",
  pull: "sync.stagePull",
  push: "sync.stagePush",
};

/** 后端建议码 → 文案；`retry` 交给错误码表兜底，避免网络错误被泛化 */
const HINT_KEY: Partial<Record<SyncHint, TranslationKey>> = {
  relogin: "error.sync.auth",
  checkPermission: "error.sync.permission",
  resolveConflicts: "sync.failedConflict",
};

const STAGE_KEY: Record<SyncFailureStage, TranslationKey> = {
  commit: "sync.stageCommit",
  remote: "sync.stageRemote",
  push: "sync.stagePush",
  sync: "sync.stageSync",
};

/** 进行中的同步操作各自映射文案：启动 / 同步 / 冲突处理（按钮与状态行一致） */
const OPERATION_KEY: Record<NonNullable<SyncOperation>, TranslationKey> = {
  startup: "sync.starting",
  syncing: "sync.syncing",
  resolving: "sync.resolving",
};

/**
 * 由错误码推断失败阶段：`commit → pull → push` 中只有 push 会产生「远端拒绝」，
 * 网络/凭证错误发生在网络阶段（拉取或推送），本地错误则落在提交阶段。
 */
export function syncStageOf(code: string): SyncFailureStage {
  if (code === "SYNC_4004") return "push";
  if (code === "SYNC_4002" || code === "SYNC_4003" || code.startsWith("AUTH_")) return "remote";
  if (code.startsWith("GIT_") || code.startsWith("IO_") || code.startsWith("NOTE_")) return "commit";
  return "sync";
}

function suggestionKeyOf(error: AppError | null): TranslationKey {
  const hinted = error?.hint ? HINT_KEY[error.hint] : undefined;
  if (hinted) return hinted;
  switch (error?.code) {
    case "SYNC_4001":
      return "sync.failedConflict";
    case "SYNC_4002":
      return "error.sync.network";
    case "SYNC_4003":
      return "error.sync.auth";
    case "SYNC_4004":
      return "error.sync.permission";
    default:
      return "sync.failedGeneric";
  }
}

/** 把同步失败翻译成「阶段 + 原因 + 下一步动作」；无错误时返回 null（纯函数）。 */
export function deriveSyncFailure(error: unknown, locale: Locale = "zh-CN"): SyncFailureState | null {
  if (!error) return null;
  const appError = isAppError(error) ? error : null;
  const code = appError?.code ?? "";
  const stageKey = appError?.stage ? BACKEND_STAGE_KEY[appError.stage] : STAGE_KEY[syncStageOf(code)];
  return {
    title: translate(locale, "sync.failedTitle"),
    stage: translate(locale, stageKey),
    reason: messageOf(error),
    suggestion: translate(locale, suggestionKeyOf(appError)),
    files: appError?.files ?? [],
    action: appError ? errorActionOf(appError) : "retry",
    retriable: appError ? appError.retriable : true,
  };
}

/** 是否存在尚未同步到远端的内容（待推送 / 待拉取 / 待保存变更）。 */
export function hasPendingSync(status: SyncStatus): boolean {
  return status.ahead > 0 || status.behind > 0 || status.hasUncommitted;
}

/**
 * 工作台按钮右上角状态点颜色语义：
 * 冲突或同步失败红、未同步（含同步进行中）黄、在线且已同步绿、离线且无待同步内容灰。
 */
export function deriveSyncIndicator(
  status: SyncStatus,
  online: boolean,
  options: { busy?: boolean; failed?: boolean } = {},
): SyncTone {
  if (status.conflicted || options.failed) return "conflict";
  if (options.busy || hasPendingSync(status)) return "pending";
  return online ? "synced" : "offline";
}

export interface WorkbenchSyncView {
  label: string;
  tip: string;
  dotTone: SyncTone;
  busy: boolean;
  syncOnClick: boolean;
  conflict: boolean;
}

/** 桌面导航轨「工作台」按钮的同步视图：状态点、提示、无障碍标签与点击行为（纯函数）。 */
export function deriveWorkbenchSyncView(
  status: SyncStatus,
  online: boolean,
  operation: SyncOperation,
  failure: SyncFailureState | null,
  locale: Locale = "zh-CN",
): WorkbenchSyncView {
  const header = deriveSyncHeader(status, online, operation, locale);
  const conflict = status.conflicted;
  const label = conflict
    ? translate(locale, "sync.resolveConflict")
    : (failure?.title ?? translate(locale, "app.notes"));
  const statusText = failure
    ? `${failure.title} · ${translate(locale, "sync.failedStage", { stage: failure.stage })}`
    : header.text;
  const action = online && !header.busy && !conflict && (hasPendingSync(status) || failure !== null);
  return {
    label,
    tip: `${translate(locale, "app.notes")} · ${statusText}`,
    dotTone: deriveSyncIndicator(status, online, { busy: header.busy, failed: failure !== null }),
    busy: header.busy,
    syncOnClick: action,
    conflict,
  };
}

/** 由后端 SyncStatus + 联网状态推导 UI 文案与语义（纯函数，便于单测） */
export function deriveSyncLabel(status: SyncStatus, online: boolean, locale: Locale = "zh-CN"): SyncLabel {
  if (status.conflicted) return { text: translate(locale, "sync.conflict"), tone: "conflict" };
  return online ? onlineLabel(status, locale) : offlineLabel(status, locale);
}

export function deriveSyncHeader(status: SyncStatus, online: boolean, operation: SyncOperation, locale: Locale = "zh-CN"): SyncHeaderState {
  const label = deriveSyncLabel(status, online, locale);
  if (!operation) {
    return {
      text: label.text,
      tone: label.tone,
      buttonLabel: translate(locale, "sync.now"),
      busy: false,
    };
  }

  const operationText = translate(locale, OPERATION_KEY[operation]);
  return {
    text: operationText,
    tone: "pending",
    buttonLabel: operationText,
    busy: true,
  };
}

function offlineLabel(status: SyncStatus, locale: Locale): SyncLabel {
  if (status.ahead > 0 || status.hasUncommitted) return { text: translate(locale, "sync.offlinePending"), tone: "offline" };
  return { text: translate(locale, "sync.offline"), tone: "offline" };
}

function onlineLabel(status: SyncStatus, locale: Locale): SyncLabel {
  if (status.ahead > 0 && status.behind > 0) return { text: translate(locale, "sync.pushPull"), tone: "pending" };
  if (status.ahead > 0) return { text: translate(locale, "sync.push", { count: status.ahead }), tone: "pending" };
  if (status.behind > 0) return { text: translate(locale, "sync.pull", { count: status.behind }), tone: "pending" };
  if (status.hasUncommitted) return { text: translate(locale, "sync.unsaved"), tone: "pending" };
  return { text: translate(locale, "sync.synced"), tone: "synced" };
}
