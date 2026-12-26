"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { pluginInstallationsOptions } from "@multica/core/plugins";
import { useCurrentWorkspace } from "@multica/core/paths";
import { useFeatureEnabled } from "@multica/core/config";
import { PLUGINS_V1_FLAG } from "@multica/core/feature-flags";
import type { PluginInstallation } from "@multica/core/types";
import { isDesktopShell } from "../platform/local-directory";

export interface WorkspacePageSurface {
  installation: PluginInstallation;
  surfaceKey: string;
  surfaceName: string;
  fullLabel: string;
}

export function collectWorkspacePageSurfaces(
  installations: PluginInstallation[],
  platform: "web" | "desktop",
): WorkspacePageSurface[] {
  return installations
    .filter((installation) => installation.enabled === true)
    .flatMap((installation) =>
      installation.surfaces
        .filter((surface) => surface.type === "workspace_page")
        .filter((surface) => (surface.platforms ?? []).length === 0 || (surface.platforms ?? []).includes(platform))
        .map((surface) => ({
          installation,
          surfaceKey: surface.key,
          surfaceName: surface.name,
          fullLabel: `${installation.name} — ${surface.name}`,
        })),
    );
}

/** Enabled workspace-page surfaces for this member on this client platform. */
export function useWorkspacePageSurfaces() {
  const workspace = useCurrentWorkspace();
  const wsId = workspace?.id ?? "";
  const platform = isDesktopShell() ? "desktop" : "web";
  const pluginsEnabled = useFeatureEnabled(PLUGINS_V1_FLAG, false);
  const query = useQuery({
    ...pluginInstallationsOptions(wsId),
    enabled: pluginsEnabled && wsId.length > 0,
  });
  const surfaces = useMemo(
    () => collectWorkspacePageSurfaces(query.data?.plugins ?? [], platform),
    [query.data?.plugins, platform],
  );
  return {
    wsId,
    platform,
    pluginsEnabled,
    surfaces,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
