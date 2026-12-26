"use client";

import { Plug } from "@multica/ui/icons";
import { useWorkspacePaths } from "@multica/core/paths";
import { useT } from "../../i18n";
import { useNavigation } from "../../navigation";
import { useWorkspacePageSurfaces } from "../../plugins/workspace-page-surfaces";
import { PanelBody, PanelHeader, PanelLink, PanelList, isPathWithin } from "../panel-nav";

/** Workspace pages contributed by enabled plugins. */
export function PluginPanel() {
  const { t } = useT("layout");
  const p = useWorkspacePaths();
  const { pathname } = useNavigation();
  const { surfaces } = useWorkspacePageSurfaces();

  return (
    <>
      <PanelHeader title={t(($) => $.nav.plugins)} />
      <PanelBody>
        <PanelList>
          {surfaces.map(({ installation, surfaceKey, surfaceName }) => {
            const href = p.pluginSurface(installation.id, surfaceKey);
            return (
              <PanelLink
                key={`${installation.id}:${surfaceKey}`}
                href={href}
                icon={<Plug />}
                label={surfaceName}
                active={isPathWithin(pathname, href)}
              />
            );
          })}
        </PanelList>
      </PanelBody>
    </>
  );
}
