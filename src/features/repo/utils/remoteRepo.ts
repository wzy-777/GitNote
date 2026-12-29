import type { RemoteRepo, RepoInfo } from "@/api/types";

export interface RemoteRepoOption {
  repo: RemoteRepo;
  /** 已绑定到本地（弹窗中置灰并标记「已添加」） */
  added: boolean;
}

/** 远端仓库地址 → 平台内路径键（owner/repo，小写）；无法识别时返回 null。 */
export function remoteRepoKeyFromUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const scp = /^git@([^:]+):(.+)$/i.exec(trimmed);
  let normalized = scp ? `https://${scp[1]}/${scp[2]}` : trimmed;
  normalized = normalized.replace(/^ssh:\/\/(?:[^@/]+@)?([^/]+)\//i, "https://$1/");
  normalized = normalized.replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]+@)?/i, "https://");
  normalized = normalized.replace(/\/+$/, "").replace(/\.git$/i, "");
  const match = /^https:\/\/[^/]+\/(.+)$/i.exec(normalized);
  const path = (match?.[1] ?? "").replace(/^\/+|\/+$/g, "").toLowerCase();
  return path || null;
}

/** 已绑定仓库的远端标识集合（平台 + owner/repo）：用于在远端列表里识别并禁用重复仓库。 */
export function boundRepoKeys(repos: RepoInfo[]): Set<string> {
  const keys = new Set<string>();
  for (const repo of repos) {
    if (!repo.remoteUrl || !repo.providerId) continue;
    const key = remoteRepoKeyFromUrl(repo.remoteUrl);
    if (key) keys.add(identityKey(repo.providerId, key));
  }
  return keys;
}

/** 远端仓库是否已在本地绑定（平台内比对 clone URL 与 full_name，跨平台同名仓库互不影响）。 */
export function isRemoteRepoBound(repo: RemoteRepo, boundKeys: ReadonlySet<string>): boolean {
  const paths = [
    remoteRepoKeyFromUrl(repo.cloneUrl),
    repo.fullName.trim().replace(/^\/+|\/+$/g, "").toLowerCase(),
  ];
  return paths.some((path) => Boolean(path && boundKeys.has(identityKey(repo.providerId, path))));
}

/** 组装弹窗列表：标记已添加并按关键词（全名 / 短名 / 描述）过滤。 */
export function buildRemoteRepoOptions(
  repos: RemoteRepo[],
  boundKeys: ReadonlySet<string>,
  query: string
): RemoteRepoOption[] {
  const needle = query.trim().toLowerCase();
  return repos
    .map((repo) => ({ repo, added: isRemoteRepoBound(repo, boundKeys) }))
    .filter(({ repo }) => !needle || matchesQuery(repo, needle));
}

function identityKey(providerId: string, path: string): string {
  return `${providerId.trim().toLowerCase()}:${path}`;
}

function matchesQuery(repo: RemoteRepo, needle: string): boolean {
  return [repo.fullName, repo.name, repo.description ?? ""].some((value) =>
    value.toLowerCase().includes(needle)
  );
}
