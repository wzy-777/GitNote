export type ResourceKind = "file" | "folder";

export type SpaceResourceRef = {
  spaceId: string;
  path: string;
  kind: ResourceKind;
};

const SPACE_ID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const WINDOWS_DRIVE_PREFIX = /^[A-Za-z]:/u;

/** Windows 盘符形式（`C:/...` 与 `C:foo`）不属于仓库相对路径，必须与绝对路径一起拒绝。 */
function isWindowsDrivePrefix(segment: string | undefined): boolean {
  return segment !== undefined && WINDOWS_DRIVE_PREFIX.test(segment);
}

function hasForbiddenCharacter(value: string): boolean {
  return [...value].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    // C0、DEL 与 C1 控制字符一律拒绝；Rust 侧 char::is_control() 采用同一口径。
    return char === "\\" || code <= 0x1f || (code >= 0x7f && code <= 0x9f);
  });
}

function decodeSegment(segment: string): string | null {
  if (!/^(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+$/u.test(segment)) return null;
  try {
    const decoded = decodeURIComponent(segment);
    if (!decoded || decoded === "." || decoded === ".." || decoded.includes("/") || hasForbiddenCharacter(decoded)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function parseSpaceResourceUri(uri: string): SpaceResourceRef | null {
  const match = /^gitnote:\/\/space\/([^/?#]+)\/([^?#]+)\?kind=(file|folder)$/u.exec(uri);
  if (!match) return null;

  const spaceId = match[1];
  const encodedPath = match[2];
  const kind = match[3];
  if (!spaceId || !encodedPath || !kind) return null;
  if (!SPACE_ID_PATTERN.test(spaceId)) return null;

  const segments: string[] = [];
  for (const encoded of encodedPath.split("/")) {
    const decoded = decodeSegment(encoded);
    if (decoded === null) return null;
    segments.push(decoded);
  }
  if (isWindowsDrivePrefix(segments[0])) return null;

  return { spaceId, path: segments.join("/"), kind: kind as ResourceKind };
}

function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/gu, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function buildSpaceResourceUri(ref: SpaceResourceRef): string | null {
  if (
    !SPACE_ID_PATTERN.test(ref.spaceId) ||
    !ref.path ||
    (ref.kind !== "file" && ref.kind !== "folder") ||
    hasForbiddenCharacter(ref.path)
  ) {
    return null;
  }
  const segments = ref.path.split("/");
  if (
    segments.some((segment) => !segment || segment === "." || segment === "..") ||
    isWindowsDrivePrefix(segments[0])
  ) {
    return null;
  }
  try {
    return `gitnote://space/${ref.spaceId}/${segments.map(encodeSegment).join("/")}?kind=${ref.kind}`;
  } catch {
    // 孤立 UTF-16 surrogate 无法编码为 UTF-8；按失败返回 null，不向上抛异常。
    return null;
  }
}
