"use client";

import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard } from "@multica/ui/icons";
import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { workbenchListOptions } from "@multica/core/workbenches";
import { PanelBody, PanelHeader, PanelLink, PanelList, isPathWithin } from "../panel-nav";
import { useT } from "../../i18n";
import { useNavigation } from "../../navigation";

export function WorkbenchPanel() {
  const p = useWorkspacePaths();
  const wsId = useCurrentWorkspace()?.id ?? "";
  const navigation = useNavigation();
  const { data: workbenches = [], isLoading } = useQuery(workbenchListOptions(wsId));
  const { t } = useT("workbench");

  return (
    <>
      <PanelHeader title={t(($) => $.title)} />
      <PanelBody>
        <PanelList>
          {isLoading ? (
            <PanelLink
              href={p.workbenches()}
              icon={<LayoutDashboard />}
              label={t(($) => $.loading)}
              active={isPathWithin(navigation.pathname, p.workbenches())}
            />
          ) : workbenches.length === 0 ? (
            <PanelLink
              href={p.workbenches()}
              icon={<LayoutDashboard />}
              label={t(($) => $.empty_title)}
              active={isPathWithin(navigation.pathname, p.workbenches())}
            />
          ) : (
            workbenches.map((workbench) => (
              <PanelLink
                key={workbench.id}
                href={p.workbenchDetail(workbench.id)}
                icon={<LayoutDashboard />}
                label={workbench.title}
                active={isPathWithin(navigation.pathname, p.workbenchDetail(workbench.id))}
              />
            ))
          )}
        </PanelList>
      </PanelBody>
    </>
  );
}
