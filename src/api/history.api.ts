import { call } from "./client";
import type { FileDiff, RepoCommit } from "./types";

/** Repo Git Graph 的提交 / Diff / 恢复 IPC */
export const historyApi = {
  /** 选中提交相对其父提交的单文件 diff */
  diff: (file: string, commitId: string) =>
    call<FileDiff>("git_file_diff", { file, commitId }),
  /** 把文件恢复到指定提交版本（写入工作区） */
  restore: (file: string, commitId: string) =>
    call<null>("git_restore_file", { file, commitId }),
  /** 全仓提交历史（含每 commit 直接改动的文件），按时间倒序 */
  repoHistory: (limit: number) => call<RepoCommit[]>("git_repo_history", { limit }),
};
