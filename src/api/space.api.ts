import { call } from "./client";
import type {
  RegisterSpaceResult,
  ResolvedSpaceResource,
  SpaceEntry,
  SpaceInfo,
} from "./types";

/** 多空间相关 IPC：统一列表、Sync Folder 登记、切换与 URI 解析。 */
export const spaceApi = {
  /** 统一 Space 视图（笔记仓库 + Sync Folder） */
  list: () => call<SpaceInfo[]>("space_list"),
  /**
   * 登记普通 Git 文件夹为 Sync Folder。
   * `confirmAssign=false` 只返回 assign 决策，不写身份文件。
   */
  registerSyncFolder: (path: string, name?: string, confirmAssign = false) =>
    call<RegisterSpaceResult>("space_register_sync_folder", {
      path,
      name: name ?? null,
      confirmAssign,
    }),
  remove: (id: string) => call<null>("space_remove", { id }),
  rename: (id: string, name: string) => call<null>("space_rename", { id, name }),
  /** 切换活动 Space；Notebook 返回新仓库路径，Sync Folder 返回 null */
  switchSpace: (id: string) => call<string | null>("space_switch", { id }),
  /** 解析 `gitnote://space/...`；只返回逻辑资源，不含本机绝对路径 */
  resolveUri: (uri: string) => call<ResolvedSpaceResource>("space_resolve_uri", { uri }),
  /** 列出 Sync Folder 目录项；`path` 为空表示根目录 */
  listEntries: (spaceId: string, path = "") =>
    call<SpaceEntry[]>("space_list_entries", { spaceId, path }),
  /** 读取文本文件用于只读预览（后端限 2 MiB） */
  readFile: (spaceId: string, path: string) =>
    call<string>("space_read_file", { spaceId, path }),
  /** 选择本机 Git 文件夹；用户取消时返回 null */
  pickDirectory: () => call<string | null>("space_pick_directory"),
};
