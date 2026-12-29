/* global URL, Buffer */
/** 公开分发仓库配置与清单改写纯函数（发布流水线与测试共用）。 */
export const DIST_GITHUB_REPO = "wzy-777/GitNote-Releases";
export const DIST_GITEE_OWNER = "Zhiyuan_WZY";
export const DIST_GITEE_REPO = "GitNote-Releases";
export const DIST_GITEE_API_BASE = `https://gitee.com/api/v5/repos/${DIST_GITEE_OWNER}/${DIST_GITEE_REPO}`;
export const DIST_GITEE_WEB_BASE = `https://gitee.com/${DIST_GITEE_OWNER}/${DIST_GITEE_REPO}`;

/** 从源清单的资产 URL 取文件名（忽略查询参数）。 */
export function assetNameFromUrl(url) {
  if (typeof url !== "string" || !url) throw new Error("资产 URL 为空");
  const path = new URL(url).pathname;
  const name = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
  if (!name) throw new Error(`无法从 URL 解析资产名: ${url}`);
  return name;
}

/** 把清单里每个平台的 url 按资产文件名映射到目标镜像地址；签名保持原样。 */
export function rewriteManifestUrls(manifest, resolveUrl) {
  if (!manifest || typeof manifest !== "object" || typeof manifest.platforms !== "object" || manifest.platforms === null) {
    throw new Error("更新清单缺少 platforms");
  }
  const platforms = {};
  for (const [target, entry] of Object.entries(manifest.platforms)) {
    if (!entry || typeof entry !== "object" || typeof entry.url !== "string" || typeof entry.signature !== "string") {
      throw new Error(`更新清单平台条目无效: ${target}`);
    }
    const assetName = assetNameFromUrl(entry.url);
    const url = resolveUrl(assetName);
    if (typeof url !== "string" || !url) throw new Error(`缺少资产 ${assetName} 的镜像下载地址`);
    platforms[target] = { ...entry, url };
  }
  return { ...manifest, platforms };
}

/** Gitee 附件 API 未返回 browser_download_url 时的下载地址兜底。 */
export function giteeAttachmentFallbackUrl(owner, repo, attachmentId) {
  if (!Number.isInteger(attachmentId) || attachmentId <= 0) {
    throw new Error(`无效的 Gitee 附件 ID: ${attachmentId}`);
  }
  return `https://gitee.com/${owner}/${repo}/releases/attach_files/${attachmentId}/download`;
}

/** 取 Gitee 附件的下载地址；不信任接口结构，逐项校验类型。 */
export function attachmentDownloadUrl(attachment, owner = DIST_GITEE_OWNER, repo = DIST_GITEE_REPO) {
  if (!attachment || typeof attachment !== "object") return null;
  const direct = attachment.browser_download_url;
  if (typeof direct === "string" && direct.trim()) return direct;
  const id = attachment.id;
  return Number.isInteger(id) && id > 0 ? giteeAttachmentFallbackUrl(owner, repo, id) : null;
}

/** Gitee 公开分发仓库不存在时由发布账号自动创建（公开 + README 初始化）。 */
export function giteeCreateRepoPayload(repo) {
  return {
    name: repo,
    description: "GitNote 公开分发仓库：仅存放签名安装包与更新清单，不含源码",
    has_issues: false,
    has_wiki: false,
    auto_init: true,
    private: false,
  };
}

/** 手动拼 multipart/form-data 请求体：显式 Content-Length，避免大附件上传在默认 5 分钟
 *  headersTimeout 或 chunked 传输下被 Gitee 挂起（跨国上传耗时可能超过 5 分钟）。 */
export function buildMultipartBody(boundary, fieldName, fileName, bytes) {
  const safeName = String(fileName).replace(/["\r\n]/g, "_");
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${safeName}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return Buffer.concat([head, bytes, tail]);
}

/** Gitee contents 接口可能返回单文件对象或文件数组，统一取出已有文件 sha。 */
export function contentFileSha(payload, fileName) {
  if (Array.isArray(payload)) {
    const match = payload.find((item) => item && item.name === fileName);
    return typeof match?.sha === "string" && match.sha ? match.sha : null;
  }
  return typeof payload?.sha === "string" && payload.sha ? payload.sha : null;
}

/** 解析正整数环境变量/配置项，缺失或非法时回退默认值。 */
export function parsePositiveInt(value, fallback) {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** 已有同名 Gitee 附件且大小一致时可直接复用，避免重试时从头重传全部资产。 */
export function canReuseAttachment(existing, localSize) {
  return Boolean(existing && Number.isFinite(existing.size) && existing.size === localSize);
}

/** 按并发上限执行异步任务并保持结果顺序；任一任务失败后停止调度新任务并抛出该错误。 */
export async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  let aborted = false;
  const concurrency = Math.max(1, Math.min(parsePositiveInt(limit, 1), items.length || 1));
  const run = async () => {
    while (!aborted) {
      const index = cursor++;
      if (index >= items.length) return;
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        aborted = true;
        throw error;
      }
    }
  };
  const settled = await Promise.allSettled(Array.from({ length: concurrency }, run));
  const rejected = settled.find((item) => item.status === "rejected");
  if (rejected) throw rejected.reason;
  return results;
}

/** 解析发布脚本命令行参数：--tag / --assets / --body。 */
export function parsePublishArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) throw new Error(`无法识别的参数: ${key}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`参数缺少值: ${key}`);
    args[key.slice(2)] = value;
    index += 1;
  }
  if (!args.tag || !args.assets || !args.body) {
    throw new Error("缺少必要参数：--tag <tag> --assets <dir> --body <file>");
  }
  return args;
}
