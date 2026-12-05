"use client";

import { BookOpenText, Server } from "@multica/ui/icons";
import { useWorkspacePaths } from "@multica/core/paths";
import { useNavigation } from "../../navigation";
import { useT } from "../../i18n";
import { PanelBody, PanelHeader, PanelLink, PanelList, isPathWithin } from "../panel-nav";

export function ResourcesPanel() {
  const { t } = useT("layout");
  const p = useWorkspacePaths();
  const { pathname } = useNavigation();

  return (
    <>
      <PanelHeader title={t(($) => $.nav.resources)} />
      <PanelBody>
        <PanelList>
          <PanelLink
            href={p.skills()}
            icon={<BookOpenText />}
            label={t(($) => $.nav.skills)}
            active={isPathWithin(pathname, p.skills())}
          />
          <PanelLink
            href={p.mcp()}
            icon={<Server />}
            label={t(($) => $.nav.mcp)}
            active={isPathWithin(pathname, p.mcp())}
          />
        </PanelList>
      </PanelBody>
    </>
  );
}
