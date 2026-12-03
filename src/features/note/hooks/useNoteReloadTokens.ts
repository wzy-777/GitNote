import { useNoteReloadStore } from "@/stores/note-reload.store";

/**
 * 编辑器重载令牌：工作区纪元（同步 / 冲突解决 / Git 历史恢复）驱动普通重载，
 * 外加「用户显式丢弃草稿」的强制令牌——后者无视脏草稿守卫，必须与普通重载分开传递。
 */
export function useNoteReloadTokens(): {
  reloadToken: number;
  forceToken: number;
} {
  const workspaceEpoch = useNoteReloadStore((state) => state.epoch);
  const forcedEpoch = useNoteReloadStore((state) => state.forcedEpoch);
  return { reloadToken: workspaceEpoch, forceToken: forcedEpoch };
}
