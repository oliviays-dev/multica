"use client";

import { useQuery } from "@tanstack/react-query";
import { Filter, LayoutDashboard, RefreshCw, Trash2 } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { Button } from "@multica/ui/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@multica/ui/components/ui/popover";
import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { projectListOptions } from "@multica/core/projects/queries";
import {
  useDeleteWorkbench, useRefreshWorkbenchBrief, useUpdateWorkbench,
  workbenchDataOptions, workbenchDetailOptions,
} from "@multica/core/workbenches";
import { PageHeader } from "../../layout/page-header";
import { useNavigation } from "../../navigation";
import { WorkbenchRenderer } from "./workbench-renderer";
import { useLocale, useT } from "../../i18n";

export function WorkbenchDetailPage({ workbenchId }: { workbenchId: string }) {
  const { t } = useT("workbench");
  const locale = useLocale();
  const navigation = useNavigation();
  const p = useWorkspacePaths();
  const ws = useCurrentWorkspace();
  const wsId = ws?.id ?? "";
  const { data: workbench, isLoading } = useQuery(workbenchDetailOptions(wsId, workbenchId));
  const { data: dataResponse } = useQuery(workbenchDataOptions(wsId, workbenchId));
  const { data: projects = [] } = useQuery({
    ...projectListOptions(wsId),
    select: (data) => data.projects.filter((project) => !project.archived_at),
  });
  const update = useUpdateWorkbench(wsId);
  const remove = useDeleteWorkbench(wsId);
  const refreshBrief = useRefreshWorkbenchBrief(wsId, workbenchId);
  const scope = workbench?.active_scope;
  const selectedProjects = new Set(scope?.projectIds ?? []);
  const isScoped = scope?.mode === "selected";

  const setMode = (mode: "allAccessible" | "selected") => {
    update.mutate({
      id: workbenchId,
      activeScope: {
        ...scope,
        mode,
        projectIds: scope?.projectIds ?? [],
        statuses: scope?.statuses ?? [],
        assignee: scope?.assignee ?? "all",
      },
    });
  };

  const toggleProject = (projectId: string) => {
    const projectIds = selectedProjects.has(projectId)
      ? [...selectedProjects].filter((id) => id !== projectId)
      : [...selectedProjects, projectId];
    update.mutate({
      id: workbenchId,
      activeScope: {
        ...scope,
        mode: projectIds.length ? "selected" : "allAccessible",
        projectIds,
        statuses: scope?.statuses ?? [],
        assignee: scope?.assignee ?? "all",
      },
    });
  };

  const deleteWorkbench = async () => {
    await remove.mutateAsync(workbenchId);
    navigation.push(p.workbenches());
  };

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
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant={isScoped ? "brand" : "outline"}
                  size="sm"
                  aria-label={t(($) => $.data_range)}
                />
              }
            >
              <Filter aria-hidden="true" />
              {isScoped ? t(($) => $.scope_selected) : t(($) => $.scope_all)}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80">
              <PopoverTitle>{t(($) => $.data_range)}</PopoverTitle>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="xs"
                  variant={!isScoped ? "brand" : "outline"}
                  onClick={() => setMode("allAccessible")}
                >
                  {t(($) => $.scope_all)}
                </Button>
                <Button
                  size="xs"
                  variant={isScoped ? "brand" : "outline"}
                  disabled={!projects.length}
                  onClick={() => setMode("selected")}
                >
                  {t(($) => $.scope_selected)}
                </Button>
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {projects.map((project) => (
                  <Button
                    key={project.id}
                    size="xs"
                    variant={selectedProjects.has(project.id) ? "brand" : "outline"}
                    className="w-full justify-start"
                    onClick={() => toggleProject(project.id)}
                  >
                    <span className="min-w-0 truncate">{project.title}</span>
                  </Button>
                ))}
                {!projects.length && (
                  <p className="text-caption text-muted-foreground">{t(($) => $.no_projects)}</p>
                )}
              </div>
              {!!dataResponse?.scope.inaccessibleProjectCount && (
                <p className="text-caption text-muted-foreground">
                  {t(($) => $.scope_inaccessible, { count: dataResponse.scope.inaccessibleProjectCount })}
                </p>
              )}
            </PopoverContent>
          </Popover>
          <Button variant="destructive" size="icon-sm" aria-label={t(($) => $.delete)} onClick={() => void deleteWorkbench()}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </PageHeader>

      <div className="space-y-4 p-4 lg:p-6">
        <WorkbenchRenderer definition={workbench.definition} locale={locale} workbenchId={workbenchId} data={dataResponse} />
      </div>
    </div>
  );
}
