"use client";

import { useCallback, useEffect, useMemo } from "react";
import { useFeatureEnabled } from "@multica/core/config";
import { usePageContextStore, type KnowledgePageContext } from "@multica/core/chat";
import { PLUGINS_V1_FLAG } from "@multica/core/feature-flags";
import { Plug } from "@multica/ui/icons";
import { useT } from "../i18n";
import { AppLink } from "../navigation";
import { PluginSurfaceFrame } from "./plugin-surface-frame";
import { useWorkspacePageSurfaces } from "./workspace-page-surfaces";
import { useNavigation } from "../navigation";
import { useWorkspacePaths } from "@multica/core/paths";

/**
 * Full-page host for one workspace_page surface. It deliberately has no issue
 * prop: /context returns the current workspace and member, and hooks invoke
 * without an issue scope.
 */
export function PluginWorkspacePage({
  installationId,
  surfaceKey,
}: {
  installationId: string;
  surfaceKey: string;
}) {
  const { t } = useT("issues");
  const { wsId, surfaces, isLoading, isError } = useWorkspacePageSurfaces();
  const { pathname, searchParams } = useNavigation();
  const setPageContext = usePageContextStore((state) => state.setPageContext);
  const clearPageContext = usePageContextStore((state) => state.clearPageContext);
  const ownerId = `${installationId}:${surfaceKey}`;
  const openDocumentId = searchParams.get("document");
  useEffect(() => () => clearPageContext(wsId, ownerId), [clearPageContext, ownerId, wsId]);
  const handlePageContext = useCallback((context: KnowledgePageContext | null) => {
    if (!context) {
      clearPageContext(wsId, ownerId);
      return;
    }
    const route = `${pathname}?document=${encodeURIComponent(context.id)}`;
    setPageContext(wsId, ownerId, context, route);
  }, [clearPageContext, ownerId, pathname, setPageContext, wsId]);
  const selected = useMemo(
    () => surfaces.find(
      (item) => item.installation.id === installationId && item.surfaceKey === surfaceKey,
    ),
    [installationId, surfaceKey, surfaces],
  );

  if (!selected) {
    return (
      <div className="flex min-h-full items-center justify-center p-8 text-body-sm text-muted-foreground">
        {isLoading ? (
          t(($) => $.plugins.surface_loading, { name: "" })
        ) : isError ? (
          t(($) => $.plugins.surface_failed, { name: "" })
        ) : (
          t(($) => $.plugins.surface_unavailable, { name: "" })
        )}
      </div>
    );
  }

  const surface = selected.installation.surfaces.find((item) => item.key === surfaceKey);
  if (!surface) return null;
  return (
    <div className="h-full min-h-0">
      <PluginSurfaceFrame
        fill
        wsId={wsId}
        installation={selected.installation}
        surface={surface}
        openDocumentId={openDocumentId}
        onPageContext={handlePageContext}
        className="h-full rounded-none border-0"
      />
    </div>
  );
}

/** Index reached from search or a direct /{workspace}/plugins link. */
export function PluginWorkspaceIndex() {
  const p = useWorkspacePaths();
  const { t } = useT("layout");
  const { t: tIssues } = useT("issues");
  const enabled = useFeatureEnabled(PLUGINS_V1_FLAG, false);
  const { surfaces, isLoading, isError } = useWorkspacePageSurfaces();

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-4 text-title-lg font-semibold">{t(($) => $.nav.plugins)}</h1>
        {isLoading ? (
          <p className="text-body-sm text-muted-foreground">{tIssues(($) => $.plugins.surface_loading, { name: "" })}</p>
        ) : isError ? (
          <p className="text-body-sm text-muted-foreground">{tIssues(($) => $.plugins.surface_failed, { name: "" })}</p>
        ) : surfaces.length === 0 || !enabled ? (
          <p className="text-body-sm text-muted-foreground">{tIssues(($) => $.plugins.surface_unavailable, { name: "" })}</p>
        ) : (
          <div className="grid gap-2">
            {surfaces.map(({ installation, surfaceKey, surfaceName, fullLabel }) => (
              <AppLink
                key={`${installation.id}:${surfaceKey}`}
                href={p.pluginSurface(installation.id, surfaceKey)}
                newTabTitle={fullLabel}
                className="flex items-center gap-3 rounded-lg border border-surface-border px-4 py-3 text-body hover:bg-surface-hover"
              >
                <Plug className="size-4 shrink-0" />
                <span className="truncate">{surfaceName}</span>
              </AppLink>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
