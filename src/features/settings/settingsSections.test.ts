import { describe, expect, it } from "vitest";
import { visibleSettingsSections } from "./settingsSections";

describe("visibleSettingsSections", () => {
  it("shows MCP only on desktop", () => {
    expect(visibleSettingsSections(true).some((section) => section.id === "mcp")).toBe(true);
    expect(visibleSettingsSections(false).some((section) => section.id === "mcp")).toBe(false);
  });

  it("keeps the existing sections on both shells", () => {
    for (const desktop of [true, false]) {
      const ids = visibleSettingsSections(desktop).map((section) => section.id);
      expect(ids).toContain("repositories");
      expect(ids).toContain("ai");
    }
  });

  it("merges language into general and drops language/support sections on both shells", () => {
    for (const desktop of [true, false]) {
      const ids = visibleSettingsSections(desktop).map((section) => section.id);
      expect(ids).toContain("general");
      expect(ids).not.toContain("language");
      expect(ids).not.toContain("support");
    }
  });

  it("merges account into repositories on both shells", () => {
    for (const desktop of [true, false]) {
      const sections = visibleSettingsSections(desktop);
      const ids = sections.map((section) => section.id);
      expect(ids).toContain("repositories");
      expect(ids).not.toContain("account");
      const merged = sections.find((section) => section.id === "repositories");
      expect(merged?.labelKey).toBe("settings.sectionAccountRepositories");
    }
  });
});
