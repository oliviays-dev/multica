import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { I18nProvider } from "@multica/core/i18n/react";
import enCommon from "../locales/en/common.json";
import enIssues from "../locales/en/issues.json";
import { NavigationProvider } from "../navigation/context";
import type { NavigationAdapter } from "../navigation/types";

const state = vi.hoisted(() => ({
  launchArgs: [] as unknown[],
}));

const installation = {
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
  surfaces: [{
    key: "my-knowledge",
    type: "workspace_page",
    name: "My Knowledge",
    entry: "ui/main.js",
    platforms: ["web", "desktop"],
  }],
  hooks: [],
  resources: [],
  created_at: "",
  updated_at: "",
};

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      url: "https://plugin-content.example.test/plugin-surfaces/opaque",
      bridge_token: "single-use-proof",
      version: "1.0.0",
      digest: "abc",
    },
    isPending: false,
    isError: false,
  }),
}));
vi.mock("@multica/core/plugins", () => ({
  pluginSurfaceLaunchOptions: (...args: unknown[]) => {
    state.launchArgs = args;
    return { queryKey: ["surface"] };
  },
}));
vi.mock("./workspace-page-surfaces", () => ({
  useWorkspacePageSurfaces: () => ({
    wsId: "workspace-1",
    platform: "web",
    pluginsEnabled: true,
    surfaces: [{
      installation,
      surfaceKey: "my-knowledge",
      surfaceName: "My Knowledge",
      fullLabel: "HiKnowledge — My Knowledge",
    }],
    isLoading: false,
    isError: false,
  }),
}));

import { PluginWorkspacePage } from "./plugin-workspace-page";

function Wrapper({ children }: { children: ReactNode }) {
  const navigation: NavigationAdapter = {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    pathname: "/acme/plugins/installation-1/my-knowledge",
    searchParams: new URLSearchParams(),
    hash: "",
    getShareableUrl: (path) => path,
  };
  return (
    <NavigationProvider value={navigation}>
      <I18nProvider locale="en" resources={{ en: { common: enCommon, issues: enIssues } }}>
        {children}
      </I18nProvider>
    </NavigationProvider>
  );
}

describe("PluginWorkspacePage", () => {
  beforeEach(() => {
    state.launchArgs = [];
  });

  it("launches a workspace_page without an issue context and keeps the opaque sandbox", () => {
    render(
      <PluginWorkspacePage installationId="installation-1" surfaceKey="my-knowledge" />,
      { wrapper: Wrapper },
    );
    const frame = screen.getByTitle("HiKnowledge — My Knowledge");
    expect(frame).toHaveAttribute("srcdoc");
    expect(frame.getAttribute("srcdoc")).toContain('child.setAttribute("sandbox", "allow-scripts")');
    // pluginSurfaceLaunchOptions receives issueId as its last argument.
    expect(state.launchArgs.at(-1)).toBeUndefined();
  });
});
