import { Channel, invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { call } from "./client";
import { DIST_GITHUB_API_TAG_BASE, DIST_GITEE_API_BASE } from "./releaseSources";
import type { RequestedUpdateSource, UpdateSource } from "./releaseSources";

export interface UpdateInfo {
  version: string;
  body: string | null;
  date: string | null;
  currentVersion: string;
}

export interface UpdateProgress {
  receivedBytes: number;
  totalBytes: number | null;
  percent: number | null;
}

export type UpdateInstallEvent =
  | { phase: "downloading"; progress: UpdateProgress }
  | { phase: "preparingInstall" };

interface PendingUpdate {
  update: Update;
  source: UpdateSource;
  /** Rust 资源表里的 Update 资源 id，供断点续传下载 / 安装命令使用 */
  rid: number;
}

interface DesktopUpdateMetadata {
  rid: number;
  currentVersion: string;
  version: string;
  date?: string | null;
  body?: string | null;
  rawJson: Record<string, unknown>;
  source?: string;
}

let pendingUpdate: PendingUpdate | null = null;
const NOTES_TIMEOUT_MS = 5000;

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NOTES_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchReleaseNotesFrom(url: string, headers?: HeadersInit): Promise<string | null> {
  const response = await fetchWithTimeout(url, headers ? { headers } : undefined);
  if (!response.ok) throw new Error("UPDATE_RELEASE_NOTES_UNAVAILABLE");
  const release: unknown = await response.json();
  const body = typeof release === "object" && release !== null && "body" in release
    ? (release as { body?: unknown }).body
    : null;
  return typeof body === "string" && body.trim() ? body : null;
}

async function fetchReleaseNotes(version: string, preferred: UpdateSource): Promise<string | null> {
  const loaders: Record<UpdateSource, () => Promise<string | null>> = {
    github: () => fetchReleaseNotesFrom(`${DIST_GITHUB_API_TAG_BASE}/v${version}`, { Accept: "application/vnd.github+json" }),
    gitee: () => fetchReleaseNotesFrom(`${DIST_GITEE_API_BASE}/releases/tags/v${version}`),
  };
  const sources = preferred === "gitee"
    ? [loaders.gitee, loaders.github]
    : [loaders.github, loaders.gitee];
  for (const load of sources) {
    try {
      return await load();
    } catch {
      // 继续下一个镜像；全部失败时静默降级
    }
  }
  return null;
}

/**
 * 释放待安装更新资源；先清引用再关闭，关闭失败（资源已失效等）不向上抛，
 * 避免阻断镜像回退或重启流程。
 */
async function closePendingUpdate(): Promise<void> {
  if (!pendingUpdate) return;
  const { update } = pendingUpdate;
  pendingUpdate = null;
  await update.close().catch(() => undefined);
}

/** 兜底读取发布说明：仅当 updater 清单没带 notes 时才走这条路，失败不影响「发现新版本」。 */
async function loadReleaseNotes(version: string, preferred: UpdateSource): Promise<string | null> {
  try {
    return await fetchReleaseNotes(version, preferred);
  } catch {
    return null;
  }
}

/** 读取应用自身版本，供更新页在检查前展示当前状态。 */
async function getCurrentVersion(): Promise<string> {
  return getVersion();
}

async function checkFromSource(source: RequestedUpdateSource): Promise<PendingUpdate | null> {
  const metadata = await invoke<DesktopUpdateMetadata | null>("check_desktop_update", { source });
  if (!metadata) return null;
  const update = new Update({
    rid: metadata.rid,
    currentVersion: metadata.currentVersion,
    version: metadata.version,
    ...(metadata.date ? { date: metadata.date } : {}),
    ...(metadata.body ? { body: metadata.body } : {}),
    rawJson: metadata.rawJson,
  });
  return {
    update,
    source: metadata.source === "gitee" ? "gitee" : "github",
    rid: metadata.rid,
  };
}

/**
 * 检查公开分发仓库是否有已签名的新版本。
 * 默认 `auto` 并发探测 GitHub / Gitee 并采用最快镜像；也可由设置显式固定为某一镜像。
 */
async function checkForUpdate(source: RequestedUpdateSource = "auto"): Promise<UpdateInfo | null> {
  const next = await checkFromSource(source);
  if (pendingUpdate && pendingUpdate.update !== next?.update) await closePendingUpdate();
  pendingUpdate = next;
  if (!next) return null;
  const { update } = next;
  const body = update.body || await loadReleaseNotes(update.version, next.source);
  return {
    version: update.version,
    body,
    date: update.date ?? null,
    currentVersion: update.currentVersion,
  };
}

/** 断点续传下载、验签并安装更新；进度由 Rust 命令经 Channel 回传。 */
async function runInstall(pending: PendingUpdate, onEvent?: (event: UpdateInstallEvent) => void): Promise<void> {
  const channel = new Channel<UpdateProgress>();
  channel.onmessage = (progress) => onEvent?.({ phase: "downloading", progress });
  await call("install_desktop_update", { rid: pending.rid, onEvent: channel });
}

/** 当前镜像下载失败时，以另一镜像重新检查并安装同版本，避免国内资产域名不可达卡死。 */
async function runInstallWithFallback(current: PendingUpdate, onEvent?: (event: UpdateInstallEvent) => void): Promise<void> {
  try {
    await runInstall(current, onEvent);
    return;
  } catch (error) {
    const fallbackSource: UpdateSource = current.source === "github" ? "gitee" : "github";
    const fallback = await checkFromSource(fallbackSource).catch(() => null);
    if (!fallback || fallback.update.version !== current.update.version) {
      if (fallback) await fallback.update.close().catch(() => undefined);
      throw error;
    }
    await closePendingUpdate();
    pendingUpdate = fallback;
    await runInstall(fallback, onEvent);
  }
}

/**
 * 下载、校验签名、安装并重启应用；进度事件只传递给更新页。
 * 失败时保留 pendingUpdate（Update 资源不关闭），弹窗点「重试」可直接复用同版本资源继续断点续传下载。
 */
async function installUpdate(onEvent?: (event: UpdateInstallEvent) => void): Promise<void> {
  if (!pendingUpdate) throw new Error("UPDATE_INSTALL_UNAVAILABLE");
  await runInstallWithFallback(pendingUpdate, onEvent);
  await closePendingUpdate();
  onEvent?.({ phase: "preparingInstall" });
  await relaunch();
}

export const updateApi = { getCurrentVersion, checkForUpdate, installUpdate };
