import { useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { messageOf, repoApi } from "@/api";
import type { RemoteRepo } from "@/api/types";
import { flushPendingDrafts } from "@/features/note/utils/draftRegistry";
import { repoKeys } from "@/queries/repo.queries";
import { spaceKeys } from "@/queries/space.queries";
import { useSessionStore } from "@/stores/session.store";
import type { AddProgress, RemoteRepoFailure } from "./useRemoteRepoSelection";

export interface BindBatchResult {
  succeeded: string[];
  failures: RemoteRepoFailure[];
  flushError: string | null;
}

/** 远端仓库批量绑定：先落盘草稿，再逐个克隆注册（不抢占当前活动仓库）。 */
export function useRemoteRepoBind() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<AddProgress | null>(null);

  async function bindTargets(targets: RemoteRepo[]): Promise<BindBatchResult> {
    setBusy(true);
    try {
      await flushPendingDrafts();
    } catch (err) {
      setBusy(false);
      return { succeeded: [], failures: [], flushError: messageOf(err) };
    }
    const wasEmpty = useSessionStore.getState().repoPath === null;
    const outcome = await bindSequential(targets, setProgress);
    setBusy(false);
    setProgress(null);
    await refreshAfterBind(queryClient, outcome.succeeded.length > 0, wasEmpty, outcome.firstPath);
    return { ...outcome, flushError: null };
  }

  return { busy, progress, bindTargets };
}

interface SequentialOutcome {
  succeeded: string[];
  failures: RemoteRepoFailure[];
  firstPath: string | null;
}

async function bindSequential(
  targets: RemoteRepo[],
  onProgress: (progress: AddProgress) => void
): Promise<SequentialOutcome> {
  const succeeded: string[] = [];
  const failures: RemoteRepoFailure[] = [];
  let firstPath: string | null = null;
  for (const [index, repo] of targets.entries()) {
    onProgress({ current: index + 1, total: targets.length, name: repo.fullName });
    try {
      const result = await repoApi.bind(repo.cloneUrl, false);
      succeeded.push(repo.cloneUrl);
      firstPath ??= result.repoPath;
    } catch (err) {
      failures.push({ name: repo.fullName, message: messageOf(err) });
    }
  }
  return { succeeded, failures, firstPath };
}

async function refreshAfterBind(
  queryClient: QueryClient,
  added: boolean,
  wasEmpty: boolean,
  firstPath: string | null
) {
  if (!added) return;
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: repoKeys.list }),
    queryClient.invalidateQueries({ queryKey: spaceKeys.list }),
  ]);
  if (wasEmpty && firstPath) useSessionStore.getState().switchRepo(firstPath);
}
