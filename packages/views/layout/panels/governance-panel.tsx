"use client";

import { BarChart3 } from "@multica/ui/icons";
import { useWorkspacePaths } from "@multica/core/paths";
import { useNavigation } from "../../navigation";
import { useT } from "../../i18n";
import { PanelBody, PanelHeader, PanelLink, PanelList, isPathWithin } from "../panel-nav";

export function GovernancePanel() {
  const { t } = useT("layout");
  const p = useWorkspacePaths();
  const { pathname } = useNavigation();

  return (
    <>
      <PanelHeader title={t(($) => $.rail.governance)} />
      <PanelBody>
        <PanelList>
          <PanelLink
            href={p.usage()}
            icon={<BarChart3 />}
            label={t(($) => $.nav.usage)}
            active={isPathWithin(pathname, p.usage())}
          />
        </PanelList>
      </PanelBody>
    </>
  );
}
