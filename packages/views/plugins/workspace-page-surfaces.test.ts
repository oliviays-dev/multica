import { describe, expect, it } from "vitest";
import type { PluginInstallation } from "@multica/core/types";
import { collectWorkspacePageSurfaces } from "./workspace-page-surfaces";

function installation(overrides: Partial<PluginInstallation> = {}): PluginInstallation {
  return {
    id: "installation-1",
    plugin_key: "ai.hiteam.hiknowledge",
    name: "HiKnowledge",
    version: "1.0.0",
    package_version_id: "version-1",
    enabled: true,
    granted_scopes: ["net:knowledge.example.com"],
    config_schema: [],
    config: {},
    configured_secrets: [],
    surfaces: [
      {
        key: "my-knowledge",
        type: "workspace_page",
        name: "My Knowledge",
        entry: "ui/main.js",
        platforms: ["web", "desktop"],
      },
    ],
    hooks: [],
    resources: [],
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

describe("collectWorkspacePageSurfaces", () => {
  it("collects enabled workspace pages for the current platform", () => {
    const [surface] = collectWorkspacePageSurfaces([installation()], "web");
    expect(surface?.installation.id).toBe("installation-1");
    expect(surface?.surfaceKey).toBe("my-knowledge");
    expect(surface?.fullLabel).toBe("HiKnowledge — My Knowledge");
  });

  it("does not create a navigation entry for a disabled plugin or another surface type", () => {
    expect(collectWorkspacePageSurfaces([installation({ enabled: false })], "web")).toEqual([]);
    expect(collectWorkspacePageSurfaces([
      installation({
        surfaces: [{
          key: "issue",
          type: "issue_panel",
          name: "Issue panel",
          entry: "ui/main.js",
          platforms: [],
        }],
      }),
    ], "web")).toEqual([]);
  });

  it("applies platform filtering as a strict allowlist", () => {
    const desktopOnly = installation({
      surfaces: [{
        key: "my-knowledge",
        type: "workspace_page",
        name: "My Knowledge",
        entry: "ui/main.js",
        platforms: ["desktop"],
      }],
    });
    expect(collectWorkspacePageSurfaces([desktopOnly], "web")).toEqual([]);
    expect(collectWorkspacePageSurfaces([desktopOnly], "desktop")).toHaveLength(1);
  });
});
