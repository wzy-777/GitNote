/* global Buffer */
import { describe, expect, it } from "vitest";
import {
  DIST_GITEE_OWNER,
  DIST_GITEE_REPO,
  assetNameFromUrl,
  attachmentDownloadUrl,
  buildMultipartBody,
  contentFileSha,
  giteeAttachmentFallbackUrl,
  giteeCreateRepoPayload,
  parsePublishArgs,
  rewriteManifestUrls,
} from "./distribution-config.mjs";

const SOURCE_MANIFEST = {
  version: "0.2.0",
  notes: "说明",
  pub_date: "2026-12-23T00:00:00.000Z",
  platforms: {
    "windows-x86_64": {
      signature: "sig-win",
      url: "https://github.com/wzy-777/GitNote-Releases/releases/download/v0.2.0/GitNote_0.2.0_x64-setup.exe",
    },
    "linux-x86_64": {
      signature: "sig-linux",
      url: "https://github.com/wzy-777/GitNote-Releases/releases/download/v0.2.0/GitNote_0.2.0_amd64.AppImage",
    },
  },
};

describe("distribution-config", () => {
  it("从源清单 URL 解析资产文件名", () => {
    expect(assetNameFromUrl("https://example.com/releases/download/v1/file.exe?token=a")).toBe("file.exe");
    expect(() => assetNameFromUrl("")).toThrow();
  });

  it("按资产文件名重写为 Gitee 附件地址并保留签名", () => {
    const urls = new Map([
      ["GitNote_0.2.0_x64-setup.exe", "https://gitee.com/attach/1"],
      ["GitNote_0.2.0_amd64.AppImage", "https://gitee.com/attach/2"],
    ]);
    const rewritten = rewriteManifestUrls(SOURCE_MANIFEST, (name) => urls.get(name) ?? null);
    expect(rewritten.version).toBe("0.2.0");
    expect(rewritten.notes).toBe("说明");
    expect(rewritten.platforms["windows-x86_64"]).toEqual({
      signature: "sig-win",
      url: "https://gitee.com/attach/1",
    });
    expect(rewritten.platforms["linux-x86_64"].signature).toBe("sig-linux");
  });

  it("缺少平台资产或清单格式错误时抛错阻止发布", () => {
    expect(() => rewriteManifestUrls(SOURCE_MANIFEST, () => null)).toThrow("缺少资产");
    expect(() => rewriteManifestUrls({}, () => "x")).toThrow("platforms");
    expect(() => rewriteManifestUrls({ platforms: { bad: { url: "https://e/x.exe" } } }, () => "x")).toThrow("无效");
  });

  it("Gitee 附件地址优先取接口返回值，缺失时按 ID 拼下载地址", () => {
    expect(attachmentDownloadUrl({ browser_download_url: "https://gitee.com/direct" })).toBe("https://gitee.com/direct");
    expect(attachmentDownloadUrl({ id: 42 })).toBe(
      `https://gitee.com/${DIST_GITEE_OWNER}/${DIST_GITEE_REPO}/releases/attach_files/42/download`,
    );
    expect(attachmentDownloadUrl({})).toBeNull();
    expect(() => giteeAttachmentFallbackUrl(DIST_GITEE_OWNER, DIST_GITEE_REPO, 0)).toThrow();
  });

  it("Gitee 自动建仓请求固定为公开仓库并初始化 README", () => {
    expect(giteeCreateRepoPayload(DIST_GITEE_REPO)).toMatchObject({
      name: DIST_GITEE_REPO,
      private: false,
      auto_init: true,
      has_issues: false,
      has_wiki: false,
    });
  });

  it("兼容 Gitee contents 返回对象或数组并提取已有 sha", () => {
    expect(contentFileSha({ sha: "abc" }, "latest.json")).toBe("abc");
    expect(contentFileSha([{ name: "README.md", sha: "readme" }, { name: "latest.json", sha: "file-sha" }], "latest.json")).toBe("file-sha");
    expect(contentFileSha([{ name: "README.md", sha: "readme" }], "latest.json")).toBeNull();
    expect(contentFileSha(null, "latest.json")).toBeNull();
  });

  it("解析发布脚本参数并拒绝缺值", () => {
    expect(parsePublishArgs(["--tag", "v0.2.0", "--assets", "dist", "--body", "body.md"])).toEqual({
      tag: "v0.2.0",
      assets: "dist",
      body: "body.md",
    });
    expect(() => parsePublishArgs(["--tag", "v0.2.0"])).toThrow();
    expect(() => parsePublishArgs(["--tag", "--assets", "dist"])).toThrow();
  });

  it("拼接 multipart 上传体时保留文件字节并转义文件名", () => {
    const bytes = Buffer.from([0, 1, 2, 255]);
    const body = buildMultipartBody("bound", "file", 'a"b\r\n.exe', bytes);
    const text = body.toString("latin1");
    expect(text).toContain('--bound\r\nContent-Disposition: form-data; name="file"; filename="a_b__.exe"');
    expect(text.endsWith("\r\n--bound--\r\n")).toBe(true);
    expect(body.subarray(body.indexOf(bytes), body.indexOf(bytes) + bytes.length).equals(bytes)).toBe(true);
  });
});
