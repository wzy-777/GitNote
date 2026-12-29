import { useState } from "react";
import type { RemoteRepo } from "@/api/types";

export interface RemoteRepoFailure {
  name: string;
  message: string;
}

export interface AddProgress {
  current: number;
  total: number;
  name: string;
}

export interface BindSummary {
  succeeded: string[];
  failures: RemoteRepoFailure[];
}

/** 远端仓库选择状态：关键词、勾选集合、添加进度汇总与错误。 */
export function useRemoteRepoSelection() {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Record<string, RemoteRepo>>({});
  const [failures, setFailures] = useState<RemoteRepoFailure[]>([]);
  const [addedCount, setAddedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  function toggle(repo: RemoteRepo) {
    setSelected((prev) => toggleRecord(prev, repo));
  }

  function reset() {
    setSearch("");
    setSelected({});
    setFailures([]);
    setAddedCount(0);
    setError(null);
  }

  function begin() {
    setFailures([]);
    setAddedCount(0);
    setError(null);
  }

  function finish(summary: BindSummary) {
    setAddedCount(summary.succeeded.length);
    setFailures(summary.failures);
    if (summary.succeeded.length > 0) {
      setSelected((prev) => omitKeys(prev, summary.succeeded));
    }
  }

  return {
    search,
    setSearch,
    selected,
    selectedCount: Object.keys(selected).length,
    toggle,
    reset,
    begin,
    finish,
    setError,
    failures,
    addedCount,
    error,
  };
}

function toggleRecord(
  record: Record<string, RemoteRepo>,
  repo: RemoteRepo
): Record<string, RemoteRepo> {
  if (record[repo.cloneUrl]) return omitKeys(record, [repo.cloneUrl]);
  return { ...record, [repo.cloneUrl]: repo };
}

function omitKeys(
  record: Record<string, RemoteRepo>,
  keys: string[]
): Record<string, RemoteRepo> {
  const drop = new Set(keys);
  return Object.fromEntries(Object.entries(record).filter(([key]) => !drop.has(key)));
}
