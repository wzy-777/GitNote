/** 仓库目录末段作为展示名（`/a/b/notes` → `notes`）。 */
export function repoDisplayName(repoPath: string | null): string | null {
  return repoPath?.split(/[\\/]/).filter(Boolean).pop() ?? null;
}
