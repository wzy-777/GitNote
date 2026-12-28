import { getVersion } from "@tauri-apps/api/app";
import {
  DIST_GITHUB_API_LATEST,
  DIST_GITHUB_TAG_BASE,
  DIST_GITEE_API_BASE,
  DIST_GITEE_REPOSITORY_URL,
  DIST_GITEE_TAG_BASE,
} from "./releaseSources";
import type { RequestedUpdateSource, UpdateSource } from "./releaseSources";

/** 公开分发仓库最新版本信息（移动端分发用；不经过 updater 插件）。 */
export interface ReleaseInfo {
  version: string;
  htmlUrl: string;
  body: string | null;
  currentVersion: string;
  /** 本次结果实际来自哪个镜像；下载失败时据此切换到另一镜像 */
  source: UpdateSource;
  /** Android APK 资产下载地址；缺失（旧版本 Release）时降级为浏览器下载 */
  apkUrl: string | null;
  /** APK 对应的 .sha256 资产地址；与 apkUrl 同时存在才支持应用内更新 */
  apkSha256Url: string | null;
}

const REQUEST_TIMEOUT_MS = 6000;
const APK_ASSET_SUFFIX = "-android-arm64.apk";

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const external = init?.signal;
  const onAbort = () => controller.abort();
  if (external?.aborted) controller.abort();
  else external?.addEventListener("abort", onAbort);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", onAbort);
  }
}

async function fetchJson(url: string, headers?: HeadersInit, signal?: AbortSignal): Promise<unknown> {
  const init: RequestInit = { ...(headers ? { headers } : {}), ...(signal ? { signal } : {}) };
  const response = await fetchWithTimeout(url, init);
  if (!response.ok) throw new Error("RELEASE_FETCH_FAILED");
  return response.json();
}

function normalizeVersion(tag: string): string {
  return tag.replace(/^[vV]/, "");
}

/** 从 assets 中定位 APK 与其校验和文件；不信任接口结构，逐项校验类型。 */
function assetUrls(assets: unknown, allowGiteeFallback = false): { apkUrl: string | null; apkSha256Url: string | null } {
  if (!Array.isArray(assets)) return { apkUrl: null, apkSha256Url: null };

  const byName = new Map<string, string>();
  for (const asset of assets) {
    const name = stringField(asset, "name");
    const url = assetUrl(asset, allowGiteeFallback);
    if (name && url) byName.set(name, url);
  }

  const apkName = [...byName.keys()].find((name) => name.endsWith(APK_ASSET_SUFFIX)) ?? null;
  return {
    apkUrl: apkName ? byName.get(apkName) ?? null : null,
    apkSha256Url: apkName ? byName.get(`${apkName}.sha256`) ?? null : null,
  };
}

function assetUrl(asset: unknown, allowGiteeFallback: boolean): string | null {
  const direct = stringField(asset, "browser_download_url");
  if (direct || !allowGiteeFallback) return direct;
  const id = numberField(asset, "id");
  return id === null ? null : `${DIST_GITEE_REPOSITORY_URL}/releases/attach_files/${id}/download`;
}

function releaseBody(payload: unknown): string | null {
  return stringField(payload, "body");
}

function assetsField(payload: unknown): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>).assets
    : undefined;
}

async function fetchGithubRelease(currentVersion: string, signal?: AbortSignal): Promise<ReleaseInfo> {
  const payload = await fetchJson(DIST_GITHUB_API_LATEST, { Accept: "application/vnd.github+json" }, signal);
  const tag = stringField(payload, "tag_name");
  if (!tag) throw new Error("RELEASE_PAYLOAD_INVALID");
  const version = normalizeVersion(tag);
  const assets = assetUrls(assetsField(payload));

  return {
    version,
    htmlUrl: stringField(payload, "html_url") ?? `${DIST_GITHUB_TAG_BASE}/v${version}`,
    body: releaseBody(payload),
    currentVersion,
    source: "github",
    ...assets,
  };
}

/** Gitee 发行版附件单独接口返回，和 GitHub 的 assets 字段结构不同。 */
async function fetchGiteeRelease(currentVersion: string, signal?: AbortSignal): Promise<ReleaseInfo> {
  const payload = await fetchJson(`${DIST_GITEE_API_BASE}/releases/latest`, undefined, signal);
  const tag = stringField(payload, "tag_name");
  const releaseId = numberField(payload, "id");
  if (!tag || releaseId === null) throw new Error("RELEASE_PAYLOAD_INVALID");

  const attachments = await fetchJson(
    `${DIST_GITEE_API_BASE}/releases/${releaseId}/attach_files?per_page=100`,
    undefined,
    signal,
  );
  const version = normalizeVersion(tag);
  return {
    version,
    htmlUrl: `${DIST_GITEE_TAG_BASE}/v${version}`,
    body: releaseBody(payload),
    currentVersion,
    source: "gitee",
    ...assetUrls(attachments, true),
  };
}

function fetchFromSource(source: UpdateSource, currentVersion: string, signal?: AbortSignal): Promise<ReleaseInfo> {
  return source === "github"
    ? fetchGithubRelease(currentVersion, signal)
    : fetchGiteeRelease(currentVersion, signal);
}

/**
 * 并发请求 GitHub 与 Gitee，采用最先成功返回的镜像并中止另一个请求。
 * 国内网络通常命中 Gitee、海外网络通常命中 GitHub，无需依赖 IP 归属判断。
 */
function fetchFastestRelease(currentVersion: string): Promise<ReleaseInfo> {
  const controllers: Record<UpdateSource, AbortController> = {
    github: new AbortController(),
    gitee: new AbortController(),
  };
  const sources: UpdateSource[] = ["github", "gitee"];
  return new Promise((resolve, reject) => {
    let failures = 0;
    let lastError: unknown = new Error("RELEASE_FETCH_FAILED");
    for (const source of sources) {
      fetchFromSource(source, currentVersion, controllers[source].signal).then(
        (release) => {
          for (const other of sources) {
            if (other !== source) controllers[other].abort();
          }
          resolve(release);
        },
        (error) => {
          failures += 1;
          lastError = error;
          if (failures === sources.length) reject(lastError);
        },
      );
    }
  });
}

/**
 * 查询公开分发仓库最新正式版。
 * `auto`（默认）并发探测两个镜像并优先使用最快响应者；显式传入时只使用指定镜像。
 */
async function fetchLatestRelease(source: RequestedUpdateSource = "auto"): Promise<ReleaseInfo> {
  const currentVersion = await getVersion();
  if (source === "auto") return fetchFastestRelease(currentVersion);
  return fetchFromSource(source, currentVersion);
}

/** 读取对象的字符串字段；缺失或类型不符时返回 null（不信任接口结构）。 */
function stringField(payload: unknown, key: string): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const value: unknown = (payload as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function numberField(payload: unknown, key: string): number | null {
  if (typeof payload !== "object" || payload === null) return null;
  const value: unknown = (payload as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

export const releaseApi = { fetchLatestRelease };
