/**
 * Space 身份决策的纯函数契约（阶段 0）。
 *
 * 只做输入观测到决策的映射，不读写文件、不访问 Registry、不调用 IPC。
 * 阶段 1 的 Registry/Router 必须消费同一份 `tests/fixtures/space-identity.json`。
 */

export type IdentityStatus = "valid" | "missing" | "invalid" | "unavailable";

export type SpaceIdentityObservation = {
  /** 目标路径是否存在；不存在时优先返回 TargetMissing。 */
  targetExists: boolean;
  worktree: { status: IdentityStatus; spaceId: string | null };
  remote: { status: IdentityStatus; spaceId: string | null };
  registry: {
    /** 当前规范化 mount 已登记的 spaceId。 */
    activeMountSpaceId: string | null;
    /** 同一 spaceId 在其它活跃 mount 上的路径列表。 */
    sameIdOtherActiveMounts: string[];
  };
  /** space.json 是否被 Git 跟踪；null 表示尚未检查。 */
  spaceJsonTracked: boolean | null;
  /** 远端指纹是否与 Registry 记录一致；null 表示无远端或尚未检查。 */
  remoteFingerprintMatches: boolean | null;
  /** 用户是否已确认「这是副本 / 新空间」。 */
  copyConfirmed: boolean;
  /** 副本是否已与源空间远端隔离。 */
  remoteIsolated: boolean;
};

export type SpaceIdentityDecision =
  | { kind: "targetMissing" }
  | { kind: "identityInvalid" }
  | { kind: "copyRequiresIsolation" }
  | { kind: "identityConflict" }
  | { kind: "idempotent" }
  | { kind: "duplicateSpaceId"; reason: "mount" | "remote" }
  | { kind: "identityNotTracked" }
  | { kind: "identityUnavailable" }
  | { kind: "pullThenBind" }
  | { kind: "bind"; spaceId: string }
  | { kind: "assign" };

/**
 * 决策顺序即安全优先级：先拒绝不可定位/损坏状态，再处理副本隔离，
 * 最后才允许绑定或分配新身份。任何「缺失」都不得在远端或 Registry
 * 已持有身份时退化为重新生成。
 */
export function decideSpaceIdentity(observation: SpaceIdentityObservation): SpaceIdentityDecision {
  const { targetExists, worktree } = observation;

  if (!targetExists) return { kind: "targetMissing" };
  if (hasInvalidStatus(observation)) return { kind: "identityInvalid" };
  if (needsCopyIsolation(observation)) return { kind: "copyRequiresIsolation" };

  if (worktree.status === "valid" && worktree.spaceId) {
    return decideWithWorktreeIdentity(observation, worktree.spaceId);
  }
  if (worktree.status === "missing") {
    return decideWithoutWorktreeIdentity(observation);
  }

  return { kind: "identityUnavailable" };
}

function hasInvalidStatus(observation: SpaceIdentityObservation): boolean {
  return observation.worktree.status === "invalid" || observation.remote.status === "invalid";
}

function needsCopyIsolation(observation: SpaceIdentityObservation): boolean {
  return observation.copyConfirmed && !observation.remoteIsolated;
}

function decideWithoutWorktreeIdentity(
  observation: SpaceIdentityObservation,
): SpaceIdentityDecision {
  const { remote, registry, spaceJsonTracked } = observation;

  if (remote.status === "valid" && remote.spaceId) return { kind: "pullThenBind" };
  if (remote.status === "unavailable") return { kind: "identityUnavailable" };
  if (registry.activeMountSpaceId !== null) return { kind: "identityUnavailable" };
  if (spaceJsonTracked === false) return { kind: "identityNotTracked" };
  return { kind: "assign" };
}

function decideWithWorktreeIdentity(
  observation: SpaceIdentityObservation,
  spaceId: string,
): SpaceIdentityDecision {
  const { remote, registry, spaceJsonTracked } = observation;

  if (remote.status === "valid" && remote.spaceId && remote.spaceId !== spaceId) {
    return { kind: "identityConflict" };
  }
  if (registry.activeMountSpaceId === spaceId && registry.sameIdOtherActiveMounts.length === 0) {
    return { kind: "idempotent" };
  }
  if (registry.sameIdOtherActiveMounts.length > 0) {
    return {
      kind: "duplicateSpaceId",
      reason: observation.remoteFingerprintMatches === false ? "remote" : "mount",
    };
  }
  if (spaceJsonTracked === false) return { kind: "identityNotTracked" };
  return { kind: "bind", spaceId };
}
