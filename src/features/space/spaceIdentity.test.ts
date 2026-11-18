import fixtures from "../../../tests/fixtures/space-identity.json";
import { describe, expect, it } from "vitest";
import { decideSpaceIdentity, type SpaceIdentityObservation } from "./spaceIdentity";

type Fixture = {
  name: string;
  observation: SpaceIdentityObservation;
  expected: ReturnType<typeof decideSpaceIdentity>;
};

describe("Space identity fixtures", () => {
  it.each(fixtures as Fixture[])("$name", (fixture) => {
    expect(decideSpaceIdentity(fixture.observation)).toEqual(fixture.expected);
  });
});
