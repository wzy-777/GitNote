import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { spaceApi } from "@/api";
import type { SpaceInfo } from "@/api/types";
import { flushPendingDrafts } from "@/features/note/utils/draftRegistry";
import { useSessionStore } from "@/stores/session.store";
import { repoKeys } from "./repo.queries";
import { invalidateWorkspaceQueries } from "./workspace";

export const spaceKeys = {
  list: ["spaces"] as const,
};

/** 统一 Space 列表（笔记仓库 + Sync Folder） */
export function useSpaceListQuery() {
  return useQuery({
    queryKey: spaceKeys.list,
    queryFn: () => spaceApi.list(),
    staleTime: 15_000,
  });
}

/** Sync Folder 目录项；仅对 Sync Folder 启用。 */
export function useSpaceEntriesQuery(spaceId: string | null, path = "") {
  return useQuery({
    queryKey: [...spaceKeys.list, spaceId, "entries", path],
    queryFn: () => spaceApi.listEntries(spaceId as string, path),
    enabled: Boolean(spaceId),
  });
}

/** 文本文件只读预览。 */
export function useSpaceFileQuery(spaceId: string | null, path: string | null) {
  return useQuery({
    queryKey: [...spaceKeys.list, spaceId, "file", path],
    queryFn: () => spaceApi.readFile(spaceId as string, path as string),
    enabled: Boolean(spaceId && path),
    retry: false,
  });
}

/** 登记 Sync Folder；`confirmAssign` 控制是否允许写入新身份。 */
export function useRegisterSyncFolderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { path: string; name?: string; confirmAssign?: boolean }) =>
      spaceApi.registerSyncFolder(input.path, input.name, input.confirmAssign),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.list });
    },
  });
}

/**
 * 切换活动 Space：先落盘草稿再切换。
 * Notebook 会更新会话仓库路径并重挂载工作区；Sync Folder 只更新 Registry 活动项。
 */
export function useSwitchSpaceMutation() {
  const queryClient = useQueryClient();
  const switchRepo = useSessionStore((s) => s.switchRepo);

  return useMutation({
    mutationFn: async (space: SpaceInfo) => {
      await flushPendingDrafts();
      const repoPath = await spaceApi.switchSpace(space.id);
      return { space, repoPath };
    },
    onSuccess: ({ space, repoPath }) => {
      if (space.kind === "notebook" && repoPath) {
        switchRepo(repoPath);
        invalidateWorkspaceQueries(queryClient);
        void queryClient.invalidateQueries({ queryKey: repoKeys.list });
      }
      void queryClient.invalidateQueries({ queryKey: spaceKeys.list });
    },
  });
}

export function useRemoveSpaceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => spaceApi.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.list });
    },
  });
}

export function useRenameSpaceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; name: string }) => spaceApi.rename(input.id, input.name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.list });
      void queryClient.invalidateQueries({ queryKey: repoKeys.list });
    },
  });
}
