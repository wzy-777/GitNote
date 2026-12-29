/* global fetch, console, process, URL, Buffer, setTimeout */
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  DIST_GITEE_API_BASE,
  DIST_GITEE_OWNER,
  DIST_GITEE_REPO,
  attachmentDownloadUrl,
  buildMultipartBody,
  canReuseAttachment,
  contentFileSha,
  giteeCreateRepoPayload,
  mapWithConcurrency,
  parsePositiveInt,
  parsePublishArgs,
  rewriteManifestUrls,
} from "./distribution-config.mjs";

const GITEE_API_ROOT = "https://gitee.com/api/v5";
const RELEASES_PATH = "/releases";
const PER_PAGE = 100;
// GitHub runner 到 Gitee 的跨国单连接上传约 20KB/s；多文件并发可显著缩短总耗时。
const UPLOAD_CONCURRENCY = parsePositiveInt(process.env.GITEE_UPLOAD_CONCURRENCY, 4);
const UPLOAD_ATTEMPTS = parsePositiveInt(process.env.GITEE_UPLOAD_ATTEMPTS, 3);
const UPLOAD_IDLE_TIMEOUT_MS = parsePositiveInt(process.env.GITEE_UPLOAD_IDLE_TIMEOUT_MINUTES, 60) * 60 * 1000;

function requireToken() {
  const token = process.env.GITEE_TOKEN?.trim();
  if (!token) throw new Error("缺少 GITEE_TOKEN 环境变量");
  return token;
}

async function requestJson(token, apiPath, { method = "GET", body, allow404 = false, base = DIST_GITEE_API_BASE } = {}) {
  const url = new URL(`${base}${apiPath}`);
  url.searchParams.set("access_token", token);
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (allow404 && response.status === 404) return null;
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Gitee API ${method} ${apiPath} 失败: ${response.status} ${text.slice(0, 300)}`);
  }
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function fetchAllAttachments(token, releaseId) {
  const all = [];
  for (let page = 1; page <= PER_PAGE; page += 1) {
    const batch = await requestJson(
      token,
      `${RELEASES_PATH}/${releaseId}/attach_files?per_page=${PER_PAGE}&page=${page}`,
    );
    if (!Array.isArray(batch)) throw new Error("Gitee 附件列表格式无效");
    all.push(...batch);
    if (batch.length < PER_PAGE) break;
  }
  return all;
}

async function ensureRepository(token, owner, repo) {
  const existing = await requestJson(token, "", { allow404: true });
  if (existing) {
    if (existing.private === true) throw new Error(`Gitee 分发仓库 ${owner}/${repo} 必须为公开仓库`);
    return;
  }
  if (existing === null && owner && repo) {
    // 404：仓库不存在时自动创建公开仓库并初始化 README
    const created = await requestJson(token, "/user/repos", {
      base: GITEE_API_ROOT,
      method: "POST",
      body: giteeCreateRepoPayload(repo),
    });
    const fullName = created && typeof created === "object" ? created.full_name : null;
    if (fullName !== `${owner}/${repo}`) {
      throw new Error(`Gitee 自动创建仓库结果不符：期望 ${owner}/${repo}，实际 ${String(fullName)}`);
    }
    if (created.private === true) {
      // Gitee 个别账号创建接口会忽略 private=false，创建后再次显式设为公开并校验。
      const updated = await requestJson(token, "", { method: "PATCH", body: { name: repo, private: false } });
      if (updated?.private !== false) throw new Error(`Gitee 分发仓库 ${owner}/${repo} 设为公开失败`);
    }
    console.error(`Gitee 已自动创建公开分发仓库: ${owner}/${repo}`);
  }
}

async function ensureRelease(token, tag, body) {
  const existing = await requestJson(token, `${RELEASES_PATH}/tags/${encodeURIComponent(tag)}`, { allow404: true });
  const name = `GitNote ${tag}`;
  if (existing?.id) {
    await requestJson(token, `${RELEASES_PATH}/${existing.id}`, {
      method: "PATCH",
      body: { tag_name: tag, name, body, prerelease: false },
    });
    return existing.id;
  }
  const repo = await requestJson(token, "");
  const branch = typeof repo?.default_branch === "string" && repo.default_branch ? repo.default_branch : "master";
  const created = await requestJson(token, "/releases", {
    method: "POST",
    body: { tag_name: tag, name, body, prerelease: false, target_commitish: branch },
  });
  if (!Number.isInteger(created?.id)) throw new Error("Gitee 创建 Release 未返回 id");
  return created.id;
}

async function uploadAttachment(token, releaseId, fileName, content) {
  const url = new URL(`${DIST_GITEE_API_BASE}${RELEASES_PATH}/${releaseId}/attach_files`);
  url.searchParams.set("access_token", token);
  const bytes = Buffer.isBuffer(content) ? content : fs.readFileSync(content);
  const boundary = `----gitnote${crypto.randomBytes(12).toString("hex")}`;
  const body = buildMultipartBody(boundary, "file", fileName, bytes);
  const started = Date.now();
  const { status, text } = await postMultipart(url, boundary, body, fileName);
  if (status < 200 || status >= 300) {
    throw new Error(`上传 Gitee 附件 ${fileName} 失败: ${status} ${text.slice(0, 300)}`);
  }
  const payload = text ? JSON.parse(text) : null;
  if (!payload || typeof payload !== "object") throw new Error(`Gitee 附件 ${fileName} 响应无效`);
  console.error(
    `已上传 Gitee 附件: ${fileName}（${(bytes.length / 1024 / 1024).toFixed(1)} MB，${((Date.now() - started) / 1000).toFixed(1)}s）`,
  );
  return payload;
}

/** 附件上传用原生 https 请求：不设默认 headersTimeout，避免大附件上传超过 5 分钟被 undici 掐断。 */
function postMultipart(url, boundary, body, fileName) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": body.length,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    // 只要持续有数据写入就继续等待，仅限制连接空闲时间。
    req.setTimeout(UPLOAD_IDLE_TIMEOUT_MS, () => req.destroy(new Error(`上传 Gitee 附件 ${fileName} 超时`)));
    req.on("error", reject);
    req.end(body);
  });
}

async function deleteAttachment(token, releaseId, attachmentId) {
  await requestJson(token, `${RELEASES_PATH}/${releaseId}/attach_files/${attachmentId}`, { method: "DELETE" });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function deleteAttachmentsByName(token, releaseId, fileName) {
  try {
    const attachments = await fetchAllAttachments(token, releaseId);
    for (const attachment of attachments) {
      if (attachment?.name === fileName && Number.isInteger(attachment.id)) {
        await deleteAttachment(token, releaseId, attachment.id);
      }
    }
  } catch (error) {
    console.error(`清理失败附件 ${fileName} 时出错: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 单文件失败（超时/断连）时清理残留并重试，避免整批资产从头重传。 */
async function uploadWithRetry(token, releaseId, fileName, content) {
  let lastError = null;
  for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt += 1) {
    try {
      return await uploadAttachment(token, releaseId, fileName, content);
    } catch (error) {
      lastError = error;
      console.error(
        `Gitee 附件 ${fileName} 上传失败（第 ${attempt}/${UPLOAD_ATTEMPTS} 次）: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (attempt >= UPLOAD_ATTEMPTS) break;
      await sleep(Math.min(30_000, attempt * 5_000));
      await deleteAttachmentsByName(token, releaseId, fileName);
    }
  }
  throw lastError;
}

async function updateLatestJsonFile(token, tag, manifestText) {
  const repo = await requestJson(token, "");
  const branch = typeof repo?.default_branch === "string" && repo.default_branch ? repo.default_branch : "master";
  const existing = await requestJson(
    token,
    `/contents/latest.json?ref=${encodeURIComponent(branch)}`,
    { allow404: true },
  );
  const existingSha = contentFileSha(existing, "latest.json");
  const payload = {
    content: Buffer.from(manifestText, "utf8").toString("base64"),
    message: `chore(release): ${tag} 更新分发清单`,
    branch,
  };
  if (existingSha) payload.sha = existingSha;
  await requestJson(token, "/contents/latest.json", {
    method: existingSha ? "PUT" : "POST",
    body: payload,
  });
}

function attachmentUrlMap(attachments) {
  const byName = new Map();
  for (const attachment of attachments) {
    const name = attachment && typeof attachment === "object" ? attachment.name : null;
    const url = attachmentDownloadUrl(attachment, DIST_GITEE_OWNER, DIST_GITEE_REPO);
    if (typeof name === "string" && name && url) byName.set(name, url);
  }
  return byName;
}

async function publish(args) {
  const token = requireToken();
  const { tag } = args;
  const assetsDir = path.resolve(args.assets);
  const body = fs.readFileSync(path.resolve(args.body), "utf8");
  await ensureRepository(token, DIST_GITEE_OWNER, DIST_GITEE_REPO);
  const releaseId = await ensureRelease(token, tag, body);

  const existing = await fetchAllAttachments(token, releaseId);
  const oldByName = new Map();
  for (const attachment of existing) {
    if (Number.isInteger(attachment?.id) && typeof attachment.name === "string") {
      oldByName.set(attachment.name, attachment);
    }
  }

  const assetFiles = fs.readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "latest.json")
    .map((entry) => {
      const filePath = path.join(assetsDir, entry.name);
      return { name: entry.name, path: filePath, size: fs.statSync(filePath).size };
    })
    // 大文件（如 AppImage）先开始，与其余附件并发上传，避免末尾再串行等 1 小时以上。
    .sort((left, right) => right.size - left.size || left.name.localeCompare(right.name));
  await mapWithConcurrency(assetFiles, UPLOAD_CONCURRENCY, async (asset) => {
    const old = oldByName.get(asset.name);
    if (canReuseAttachment(old, asset.size)) {
      console.error(`跳过已上传的 Gitee 附件: ${asset.name}`);
      return;
    }
    if (old) await deleteAttachment(token, releaseId, old.id);
    await uploadWithRetry(token, releaseId, asset.name, asset.path);
  });

  const uploaded = await fetchAllAttachments(token, releaseId);
  const urlByName = attachmentUrlMap(uploaded);
  const sourceManifest = JSON.parse(fs.readFileSync(path.join(assetsDir, "latest.json"), "utf8"));
  const giteeManifest = rewriteManifestUrls(sourceManifest, (name) => urlByName.get(name) ?? null);
  const manifestText = `${JSON.stringify(giteeManifest, null, 2)}\n`;

  const oldManifest = oldByName.get("latest.json");
  if (oldManifest) await deleteAttachment(token, releaseId, oldManifest.id);
  await uploadWithRetry(token, releaseId, "latest.json", Buffer.from(manifestText, "utf8"));
  await updateLatestJsonFile(token, tag, manifestText);
  console.error(`Gitee 分发发布完成: ${tag}，资产 ${assetFiles.length} 个`);
}

async function main() {
  const args = parsePublishArgs(process.argv.slice(2));
  await publish(args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
