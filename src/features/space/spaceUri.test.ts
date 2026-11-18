import fixtures from "../../../tests/fixtures/space-uri.json";
import { describe, expect, it } from "vitest";
import { buildSpaceResourceUri, parseSpaceResourceUri } from "./spaceUri";

type Fixture = {
  name: string;
  uri: string;
  valid: boolean;
  spaceId?: string;
  path?: string;
  kind?: "file" | "folder";
};

describe("Space Resource URI fixtures", () => {
  it.each(fixtures as Fixture[])('$name', (fixture) => {
    const parsed = parseSpaceResourceUri(fixture.uri);
    expect(parsed !== null).toBe(fixture.valid);
    if (!fixture.valid || !parsed) return;

    expect(parsed).toEqual({
      spaceId: fixture.spaceId,
      path: fixture.path,
      kind: fixture.kind,
    });
    expect(buildSpaceResourceUri(parsed)).toBe(fixture.uri);
  });

  it("rejects windows drive paths and malformed unicode in builder", () => {
    const spaceId = "01J00000000000000000000000";
    expect(buildSpaceResourceUri({ spaceId, path: "C:/Windows/win.ini", kind: "file" })).toBeNull();
    expect(buildSpaceResourceUri({ spaceId, path: "C:foo", kind: "file" })).toBeNull();
    expect(buildSpaceResourceUri({ spaceId, path: "a\uD800b", kind: "file" })).toBeNull();
  });
});
