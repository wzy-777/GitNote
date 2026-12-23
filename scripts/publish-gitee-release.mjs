/* global fetch, FormData, Blob, console, process, URL, Buffer */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  DIST_GITEE_API_BASE,
  DIST_GITEE_OWNER,
  DIST_GITEE_REPO,
  attachmentDownloadUrl,
  contentFileSha,
  giteeCreateRepoPayload,
  parsePublishArgs,
  rewriteManifestUrls,
} from "./distribution-config.mjs";

const GITEE_API_ROOT = "https://gitee.com/api/v5";
const RELEASES_PATH = "/releases";
const PER_PAGE = 100;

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
  const form = new FormData();
  form.append("file", new Blob([bytes]), fileName);
  const response = await fetch(url, { method: "POST", body: form });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`上传 Gitee 附件 ${fileName} 失败: ${response.status} ${text.slice(0, 300)}`);
  }
  const payload = await response.json();
  if (!payload || typeof payload !== "object") throw new Error(`Gitee 附件 ${fileName} 响应无效`);
  return payload;
}

async function deleteAttachment(token, releaseId, attachmentId) {
  await requestJson(token, `${RELEASES_PATH}/${releaseId}/attach_files/${attachmentId}`, { method: "DELETE" });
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
      oldByName.set(attachment.name, attachment.id);
    }
  }

  const assetNames = fs.readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "latest.json")
    .map((entry) => entry.name)
    .sort();
  for (const name of assetNames) {
    const oldId = oldByName.get(name);
    if (oldId !== undefined) await deleteAttachment(token, releaseId, oldId);
    await uploadAttachment(token, releaseId, name, path.join(assetsDir, name));
    console.error(`已上传 Gitee 附件: ${name}`);
  }

  const uploaded = await fetchAllAttachments(token, releaseId);
  const urlByName = attachmentUrlMap(uploaded);
  const sourceManifest = JSON.parse(fs.readFileSync(path.join(assetsDir, "latest.json"), "utf8"));
  const giteeManifest = rewriteManifestUrls(sourceManifest, (name) => urlByName.get(name) ?? null);
  const manifestText = `${JSON.stringify(giteeManifest, null, 2)}\n`;

  const oldManifestId = oldByName.get("latest.json");
  if (oldManifestId !== undefined) await deleteAttachment(token, releaseId, oldManifestId);
  await uploadAttachment(token, releaseId, "latest.json", Buffer.from(manifestText, "utf8"));
  await updateLatestJsonFile(token, tag, manifestText);
  console.error(`Gitee 分发发布完成: ${tag}，资产 ${assetNames.length} 个`);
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
