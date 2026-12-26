"use client";

import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, RefreshCw } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { Button } from "@multica/ui/components/ui/button";
import { useCurrentWorkspace } from "@multica/core/paths";
import {
  useRefreshWorkbenchBrief,
  workbenchDataOptions, workbenchDetailOptions,
} from "@multica/core/workbenches";
import { PageHeader } from "../../layout/page-header";
import { WorkbenchRenderer } from "./workbench-renderer";
import { WorkbenchSettings } from "./workbench-settings";
import { useLocale, useT } from "../../i18n";

export function WorkbenchDetailPage({ workbenchId }: { workbenchId: string }) {
  const { t } = useT("workbench");
  const locale = useLocale();
  const ws = useCurrentWorkspace();
  const wsId = ws?.id ?? "";
  const { data: workbench, isLoading } = useQuery(workbenchDetailOptions(wsId, workbenchId));
  const { data: dataResponse } = useQuery(workbenchDataOptions(wsId, workbenchId));
  const refreshBrief = useRefreshWorkbenchBrief(wsId, workbenchId);

  if (isLoading) {
    return <div className="p-6 text-caption text-muted-foreground">{t(($) => $.loading_detail)}</div>;
  }
  if (!workbench) {
    return <div className="p-6 text-caption text-muted-foreground">{t(($) => $.not_found)}</div>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <PageHeader>
        <LayoutDashboard aria-hidden="true" className="size-4 text-muted-foreground" />
        <h1 className="min-w-0 truncate text-body font-medium">{workbench.title}</h1>
        <div className="ml-auto flex items-center gap-2">
          <WorkbenchSettings workbench={workbench} />
          <Button
            variant="outline"
            size="sm"
            disabled={refreshBrief.isPending}
            aria-busy={refreshBrief.isPending}
            onClick={() => refreshBrief.mutate()}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn(refreshBrief.isPending && "animate-spin motion-reduce:animate-none")}
            />
            {refreshBrief.isPending ? t(($) => $.refreshing) : t(($) => $.refresh)}
          </Button>
        </div>
      </PageHeader>

      <div className="space-y-4 p-4 lg:p-6">
        <WorkbenchRenderer definition={workbench.definition} locale={locale} workbenchId={workbenchId} data={dataResponse} />
      </div>

    </div>
  );
}
