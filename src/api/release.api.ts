import { getVersion } from "@tauri-apps/api/app";
import {
  DIST_GITHUB_API_LATEST,
  DIST_GITHUB_TAG_BASE,
  DIST_GITEE_API_BASE,
  DIST_GITEE_REPOSITORY_URL,
  DIST_GITEE_TAG_BASE,
} from "./releaseSources";

/** 公开分发仓库最新版本信息（移动端分发用；不经过 updater 插件）。 */
export interface ReleaseInfo {
  version: string;
  htmlUrl: string;
  body: string | null;
  currentVersion: string;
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
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url: string, headers?: HeadersInit): Promise<unknown> {
  const response = await fetchWithTimeout(url, headers ? { headers } : undefined);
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

async function fetchGithubRelease(currentVersion: string): Promise<ReleaseInfo> {
  const payload = await fetchJson(DIST_GITHUB_API_LATEST, { Accept: "application/vnd.github+json" });
  const tag = stringField(payload, "tag_name");
  if (!tag) throw new Error("RELEASE_PAYLOAD_INVALID");
  const version = normalizeVersion(tag);
  const assets = assetUrls(assetsField(payload));

  return {
    version,
    htmlUrl: stringField(payload, "html_url") ?? `${DIST_GITHUB_TAG_BASE}/v${version}`,
    body: releaseBody(payload),
    currentVersion,
    ...assets,
  };
}

/** Gitee 发行版附件单独接口返回，和 GitHub 的 assets 字段结构不同。 */
async function fetchGiteeRelease(currentVersion: string): Promise<ReleaseInfo> {
  const payload = await fetchJson(`${DIST_GITEE_API_BASE}/releases/latest`);
  const tag = stringField(payload, "tag_name");
  const releaseId = numberField(payload, "id");
  if (!tag || releaseId === null) throw new Error("RELEASE_PAYLOAD_INVALID");

  const attachments = await fetchJson(
    `${DIST_GITEE_API_BASE}/releases/${releaseId}/attach_files?per_page=100`,
  );
  const version = normalizeVersion(tag);
  return {
    version,
    htmlUrl: `${DIST_GITEE_TAG_BASE}/v${version}`,
    body: releaseBody(payload),
    currentVersion,
    ...assetUrls(attachments, true),
  };
}

/** 查询公开分发仓库最新正式版：GitHub 失败（不可达/超时）时回退 Gitee。 */
async function fetchLatestRelease(): Promise<ReleaseInfo> {
  const currentVersion = await getVersion();
  try {
    return await fetchGithubRelease(currentVersion);
  } catch (githubError) {
    try {
      return await fetchGiteeRelease(currentVersion);
    } catch {
      throw githubError;
    }
  }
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
