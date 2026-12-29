import { describe, expect, it } from "vitest";
import type { RemoteRepo, RepoInfo } from "@/api/types";
import {
  boundRepoKeys,
  buildRemoteRepoOptions,
  isRemoteRepoBound,
  remoteRepoKeyFromUrl,
} from "./remoteRepo";

function remote(overrides: Partial<RemoteRepo> = {}): RemoteRepo {
  return {
    providerId: "github",
    fullName: "alice/notes",
    name: "notes",
    cloneUrl: "https://github.com/alice/notes.git",
    description: "笔记仓库",
    isPrivate: false,
    updatedAt: null,
    ...overrides,
  };
}

describe("remoteRepoKeyFromUrl", () => {
  it("归一化 HTTPS / SSH / scp 写法并去除凭证与 .git 后缀", () => {
    expect(remoteRepoKeyFromUrl("https://github.com/Alice/Notes.git")).toBe("alice/notes");
    expect(remoteRepoKeyFromUrl("https://user:token@github.com/alice/notes/")).toBe("alice/notes");
    expect(remoteRepoKeyFromUrl("git@github.com:alice/notes.git")).toBe("alice/notes");
    expect(remoteRepoKeyFromUrl("ssh://git@github.com/alice/notes.git")).toBe("alice/notes");
    expect(remoteRepoKeyFromUrl("http://gitee.com/u/r.git")).toBe("u/r");
  });

  it("无法识别为远端仓库地址时返回 null", () => {
    expect(remoteRepoKeyFromUrl("")).toBeNull();
    expect(remoteRepoKeyFromUrl("/local/path/repo")).toBeNull();
  });
});

describe("已绑定仓库匹配", () => {
  const bound: RepoInfo[] = [
    {
      id: "/a/work",
      name: "工作",
      path: "/a/work",
      remoteUrl: "git@github.com:Alice/Notes.git",
      providerId: "github",
    },
    { id: "/b/local", name: "本地", path: "/b/local", remoteUrl: null, providerId: null },
  ];

  it("按远端路径键识别已添加，忽略协议与大小写差异", () => {
    const keys = boundRepoKeys(bound);
    expect(isRemoteRepoBound(remote(), keys)).toBe(true);
    expect(
      isRemoteRepoBound(remote({ fullName: "bob/other", cloneUrl: "https://github.com/bob/other.git" }), keys)
    ).toBe(false);
  });

  it("不同平台下同名仓库互不影响", () => {
    const keys = boundRepoKeys(bound);
    const giteeSameName = remote({
      providerId: "gitee",
      cloneUrl: "https://gitee.com/alice/notes.git",
    });
    expect(isRemoteRepoBound(giteeSameName, keys)).toBe(false);
  });

  it("clone URL 无法解析时回退比对 full_name", () => {
    const keys = new Set(["github:alice/notes"]);
    expect(isRemoteRepoBound(remote({ cloneUrl: "not a url" }), keys)).toBe(true);
  });
});

describe("buildRemoteRepoOptions", () => {
  const repos = [
    remote(),
    remote({
      fullName: "alice/daily",
      name: "daily",
      cloneUrl: "https://github.com/alice/daily.git",
      description: "日记",
    }),
  ];

  it("标记已添加并按全名 / 短名 / 描述过滤", () => {
    const keys = new Set(["github:alice/notes"]);
    const all = buildRemoteRepoOptions(repos, keys, "");
    expect(all.map((item) => item.added)).toEqual([true, false]);

    expect(buildRemoteRepoOptions(repos, keys, "daily").map((item) => item.repo.fullName)).toEqual([
      "alice/daily",
    ]);
    expect(buildRemoteRepoOptions(repos, keys, "日记").map((item) => item.repo.fullName)).toEqual([
      "alice/daily",
    ]);
    expect(buildRemoteRepoOptions(repos, keys, "  NOTES ").map((item) => item.repo.fullName)).toEqual([
      "alice/notes",
    ]);
    expect(buildRemoteRepoOptions(repos, keys, "missing")).toEqual([]);
  });
});
