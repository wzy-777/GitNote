import { useMemo, useState } from "react";
import { isAppError, loginProviderOf, messageOf } from "@/api";
import type { AuthStatusDto, HostingProviderDto, RemoteRepo } from "@/api/types";
import { useAuthStatusQuery } from "@/queries/auth.queries";
import { useRemoteReposQuery, useRepoListQuery } from "@/queries/repo.queries";
import { boundRepoKeys, buildRemoteRepoOptions, isRemoteRepoBound } from "../utils/remoteRepo";
import { useRemoteRepoBind } from "./useRemoteRepoBind";
import { useRemoteRepoSelection } from "./useRemoteRepoSelection";

export type { AddProgress, RemoteRepoFailure } from "./useRemoteRepoSelection";

/** 从已登录平台读取远端仓库，支持多选并逐个绑定（不抢占当前活动仓库）。 */
export function useRemoteRepoPicker(onClose: () => void) {
  const auth = useAuthStatusQuery();
  const connectedProviders = connectedProvidersOf(auth.data);
  const [providerId, setProviderId] = useState<string | null>(null);
  const activeProvider = activeProviderOf(connectedProviders, providerId);
  const activeProviderId = activeProvider?.id ?? null;
  const remote = useRemoteReposQuery(activeProviderId, Boolean(activeProviderId));
  const boundRepos = useRepoListQuery().data;
  const selection = useRemoteRepoSelection();
  const binding = useRemoteRepoBind();
  const boundKeys = useMemo(() => boundRepoKeys(boundRepos ?? []), [boundRepos]);
  const options = useMemo(
    () => buildRemoteRepoOptions(remote.data ?? [], boundKeys, selection.search),
    [remote.data, boundKeys, selection.search]
  );
  const authErrorName = authErrorNameOf(connectedProviders, auth.data, remote.error);

  function selectProvider(id: string) {
    if (binding.busy || id === activeProviderId) return;
    setProviderId(id);
    selection.reset();
  }

  function close() {
    if (!binding.busy) onClose();
  }

  async function addSelected() {
    if (binding.busy) return;
    const targets = Object.values(selection.selected).filter(
      (repo) => !isRemoteRepoBound(repo, boundKeys)
    );
    if (targets.length === 0) return;
    selection.begin();
    const outcome = await binding.bindTargets(targets);
    if (outcome.flushError) {
      selection.setError(outcome.flushError);
      return;
    }
    selection.finish(outcome);
    if (outcome.failures.length === 0) onClose();
  }

  return {
    selection, binding, providers: connectedProviders, authLoading: isAuthLoading(auth),
    activeProviderId, selectProvider, hasProvider: Boolean(activeProvider), options,
    remoteCount: remoteCountOf(remote.data), loading: remote.isLoading, fetching: remote.isFetching,
    loadError: loadErrorOf(remote.error), authErrorName,
    refresh: () => void remote.refetch(), close, addSelected: () => void addSelected(),
  };
}

function connectedProvidersOf(data: AuthStatusDto | undefined): HostingProviderDto[] {
  return (data?.providers ?? []).filter((provider) => provider.hasToken);
}

function activeProviderOf(
  providers: HostingProviderDto[],
  providerId: string | null
): HostingProviderDto | undefined {
  return providers.find((provider) => provider.id === providerId) ?? providers[0];
}

function authErrorNameOf(
  connected: HostingProviderDto[],
  data: AuthStatusDto | undefined,
  error: unknown
): string {
  // 网络类认证错误可重试，不提示重新登录；仅凭证失效（不可重试）才引导重新登录。
  const providerId = isAppError(error) && !error.retriable ? loginProviderOf(error) : null;
  if (!providerId) return "";
  const fromData = data?.providers.find((provider) => provider.id === providerId)?.displayName;
  return fromData ?? connected.find((provider) => provider.id === providerId)?.displayName ?? providerId;
}

function loadErrorOf(error: unknown): string | null {
  return error ? messageOf(error) : null;
}

function remoteCountOf(repos: RemoteRepo[] | undefined): number {
  return repos?.length ?? 0;
}

function isAuthLoading(status: { isLoading: boolean; data: AuthStatusDto | undefined }): boolean {
  return status.isLoading && !status.data;
}
