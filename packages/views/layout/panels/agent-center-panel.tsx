"use client";

import { Bot, Monitor } from "@multica/ui/icons";
import { useWorkspacePaths } from "@multica/core/paths";
import { useNavigation } from "../../navigation";
import { useT } from "../../i18n";
import {
  PanelBody,
  PanelHeader,
  PanelLink,
  PanelList,
  isPathWithin,
} from "../panel-nav";

/**
 * The agent-platform surfaces that share their own rail space: where agents
 * execute and the reusable expert-template library they can inherit.
 */
export function AgentCenterPanel() {
  const { t } = useT("layout");
  const p = useWorkspacePaths();
  const { pathname } = useNavigation();

  return (
    <>
      <PanelHeader title={t(($) => $.nav.agent_center)} />
      <PanelBody>
        <PanelList>
          <PanelLink
            href={p.runtimes()}
            icon={<Monitor />}
            label={t(($) => $.nav.runtimes)}
            active={isPathWithin(pathname, p.runtimes())}
          />
          <PanelLink
            href={p.agentTemplates()}
            icon={<Bot />}
            label={t(($) => $.nav.agent_templates)}
            active={isPathWithin(pathname, p.agentTemplates())}
          />
        </PanelList>
      </PanelBody>
    </>
  );
}
