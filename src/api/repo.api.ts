import { call } from "./client";
import type {
  HistoryResetReport,
  IntegrityReport,
  RemoteRepo,
  RepoInfo,
  RepoPathDto,
  RepoSizeDto,
} from "./types";

/** 仓库管理相关 IPC（P0-1 / 设置-多仓库管理） */
export const repoApi = {
  /** 校验给定路径是否为可用 Git 仓库 */
  validate: (repoPath: string) => call<boolean>("validate_repo", { repoPath }),
  /** 读取指定平台账号下的远端仓库列表（不克隆） */
  listRemote: (provider: string) => call<RemoteRepo[]>("list_remote_repos", { provider }),
  /**
   * 绑定已有远端仓库：探测 → clone 到唯一目录 → 注册；
   * activate 缺省为 true（设为活动仓库），显式 false 时仅注册供多选批量添加。
   */
  bind: (repoUrl: string, activate?: boolean) =>
    call<RepoPathDto>("bind_repo", activate === undefined ? { repoUrl } : { repoUrl, activate }),
  /** 在指定平台新建私有/公开仓库并绑定为活动仓库（GitHub / Gitee 支持建仓） */
  create: (provider: string, name: string, isPrivate: boolean) =>
    call<RepoPathDto>("create_repo", { provider, name, isPrivate }),
  /** 当前 config 中的活动 repoPath（未绑定为 null） */
  path: () => call<string | null>("get_repo_path"),
  /** 仓库本地磁盘占用（字节）；缺省为当前活动仓库 */
  size: (repoId?: string) => call<RepoSizeDto>("get_repo_size", repoId ? { repoId } : undefined),
  /** 只读检查仓库完整性；缺省为当前活动仓库 */
  integrity: (repoId?: string) =>
    call<IntegrityReport>("check_repo_integrity", repoId ? { repoId } : undefined),
  /** 破坏性：把仓库重置为「工作区现状 = 唯一一次提交」，并强制推送覆盖远端历史；缺省为当前活动仓库 */
  resetHistory: (message: string, repoId?: string) =>
    call<HistoryResetReport>("reset_repo_history", repoId ? { message, repoId } : { message }),
  /** 列出全部已绑定笔记仓库 */
  list: () => call<RepoInfo[]>("list_repos"),
  /** 重命名仓库展示名 */
  rename: (id: string, name: string) => call<null>("rename_repo", { id, name }),
  /** 移除仓库；返回移除后新的活动仓库路径（无仓库为 null） */
  remove: (id: string) => call<string | null>("remove_repo", { id }),
  /** 切换活动仓库；返回新活动仓库路径 */
  switchRepo: (id: string) => call<string>("switch_repo", { id }),
};
