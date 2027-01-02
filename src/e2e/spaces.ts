/** E2E mock：多空间列表与同步文件夹只读浏览命令。 */
import type { E2eState } from "./types";
import { E2E_REPOS } from "./fixtures";

interface SpaceCommandContext {
  state: E2eState;
}

type SpaceHandler = (args: Record<string, unknown>, ctx: SpaceCommandContext) => unknown;

function spaceError(message: string, code = "SPACE_9001") {
  return { code, kind: "unknown", message, retriable: false };
}

function findFolder(ctx: SpaceCommandContext, spaceId: string) {
  const folder = (ctx.state.syncFolders ?? []).find((item) => item.spaceId === spaceId);
  if (!folder) throw spaceError("未找到该 Space");
  return folder;
}

export const spaceCommandHandlers: Record<string, SpaceHandler> = {
  space_list: (_args, ctx) => {
    const spaces: Array<Record<string, unknown>> = [];
    if (ctx.state.repoPath !== null) {
      const repo = (ctx.state.repos ?? E2E_REPOS).find((item) => item.path === ctx.state.repoPath);
      const name = repo?.name ?? ctx.state.repoPath.split(/[\\/]/).filter(Boolean).pop() ?? "repo";
      spaces.push({ id: `repo:${ctx.state.repoPath}`, spaceId: null, kind: "notebook", name, remoteUrl: null, identity: "valid", active: true });
    }
    for (const folder of ctx.state.syncFolders ?? []) {
      spaces.push({ id: folder.spaceId, spaceId: folder.spaceId, kind: "syncFolder", name: folder.name, remoteUrl: null, identity: "valid", active: false });
    }
    return spaces;
  },
  space_list_entries: (args, ctx) => {
    const folder = findFolder(ctx, String(args.spaceId ?? ""));
    const path = String(args.path ?? "");
    return (folder.entries[path] ?? []).map((entry) => ({
      name: entry.path.split("/").filter(Boolean).pop() ?? entry.path,
      path: entry.path,
      kind: entry.kind,
      size: entry.kind === "file" ? (entry.size ?? 1) : 0,
      modifiedAt: 0,
      isText: entry.isText ?? entry.kind === "file",
    }));
  },
  space_read_file: (args, ctx) => {
    const folder = findFolder(ctx, String(args.spaceId ?? ""));
    const file = folder.files[String(args.path ?? "")];
    if (file === undefined) throw spaceError("文件不存在");
    if (typeof file === "string") return file;
    throw file.error;
  },
};
