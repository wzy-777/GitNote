/** E2E 种子与记录类型（src/e2e/ipcMock.ts 与 e2e/ 测试共享）。 */

import type { RemoteRepo, RepoInfo, SharedCapture } from "@/api/types";

export interface E2eNoteSeed {
  path: string;
  kind?: "markdown" | "richText";
  content: string;
}

export interface E2eVersionSeed {
  path: string;
  id: string;
  message: string;
  content: string;
}

/** Repo Git Graph 种子：每条提交含直接改动的文件（git_repo_history 返回） */
export interface E2eRepoHistorySeed {
  id: string;
  message: string;
  /** 相对仓库根目录的路径 */
  files: Array<{ path: string; status: "added" | "modified" | "deleted" }>;
}

export interface E2eConflictSeed {
  path: string;
  local: string;
  remote: string;
}

/** 同步文件夹目录项种子（`name` 由路径最后一段推导）。 */
export interface E2eSpaceEntrySeed {
  path: string;
  kind: "dir" | "file";
  size?: number;
  isText?: boolean;
}

/** 同步文件夹只读浏览种子：目录项按父目录路径索引，文件内容或结构化错误按文件路径索引。 */
export interface E2eSyncFolderSeed {
  spaceId: string;
  name: string;
  entries: Record<string, E2eSpaceEntrySeed[]>;
  files: Record<string, string | { error: { code: string; kind: string; message: string; retriable: boolean } }>;
}

export interface E2eState {
  /** 活动仓库路径；null 表示尚未绑定仓库（启动空态用）。 */
  repoPath: string | null;
  /** 覆盖已绑定仓库列表（默认 fixtures 的两个仓库）；单项用于验证单仓库不渲染仓库标识行 */
  repos?: RepoInfo[];
  /** 覆盖「从账号添加仓库」弹窗读取到的远端仓库列表（默认 fixtures） */
  remoteRepos?: RemoteRepo[];
  /** 当前安装版本（`plugin:app|version`，移动端更新检查用） */
  appVersion?: string;
  notes: E2eNoteSeed[];
  /** 仓库相对路径 → data-uri，用于图片加载测试 */
  assets?: Record<string, string>;
  versions?: Record<string, E2eVersionSeed[]>;
  /** 全仓提交历史（Git Graph 用）；缺省时由 versions 聚合 */
  repoHistory?: E2eRepoHistorySeed[];
  /** 模拟有待提交变更（手动提交入口与面板用） */
  uncommitted?: boolean;
  /** 工作区待提交变更（git_status_files 返回） */
  changedFiles?: Array<{ path: string; status: "added" | "modified" | "deleted" }>;
  conflicted?: boolean;
  conflicts?: E2eConflictSeed[];
  /** 注入一次更新包下载失败（download_update 抛错，验证失败态与重试） */
  updateDownloadFails?: boolean;
  /** 前 N 次 download_update 抛错（验证主镜像失败后自动切换备用镜像重试） */
  updateDownloadFailures?: number;
  /** 注入「下载挂住不返回」的后端（弱网 / CDN 不通，验证取消不被阻塞的后端拖住） */
  updateDownloadStalls?: boolean;
  /** 桌面端更新种子：设置后 check_desktop_update 返回该版本并自动弹出升级弹窗 */
  desktopUpdate?: {
    version: string;
    currentVersion?: string;
    body?: string;
    /** 前 N 次 install_desktop_update 抛错（验证失败后重试复用同版本资源） */
    installFailures?: number;
  };
  /** move_note 落盘后延迟返回（验证改名期间旧路径自动保存竞态） */
  moveNoteDelayMs?: number;
  /** 注入一次同步失败（用于验证失败态 UI 与恢复入口） */
  syncFailure?: {
    code: string;
    kind: string;
    message: string;
    retriable: boolean;
    /** 后端定位到的失败阶段（E4-T4） */
    stage?: "commit" | "pull" | "push";
    /** 后端定位到的失败文件（E4-T4） */
    files?: string[];
    /** 后端建议码（E4-T4） */
    hint?: "retry" | "relogin" | "checkPermission" | "resolveConflicts";
  };
  /** 注入一次「拉取自动重试中」：进度下发后保持挂起，直到用户取消 */
  syncRetry?: { retry: number; maxRetries: number; delayMs: number };
  /** Android 冷启动/唤起时待确认的系统分享 */
  pendingShare?: SharedCapture | null;
  /** 注入捕获保存或快捷键注册失败 */
  captureFailure?: { code?: string; message?: string } | null;
  /** 同步文件夹种子（首页「同步文件夹」分组与只读文件树 / 查看器 E2E） */
  syncFolders?: E2eSyncFolderSeed[];
}

export interface E2eRecord {
  cmd: string;
  args: Record<string, unknown>;
}
