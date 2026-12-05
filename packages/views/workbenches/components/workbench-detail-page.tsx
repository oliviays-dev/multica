"use client";

import { useQuery } from "@tanstack/react-query";
import { LayoutDashboard, Trash2 } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { projectListOptions } from "@multica/core/projects/queries";
import {
  useDeleteWorkbench, useUpdateWorkbench, workbenchDataOptions, workbenchDetailOptions,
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
  const scope = workbench?.active_scope;
  const selectedProjects = new Set(scope?.projectIds ?? []);

  const toggleProject = (projectId: string) => {
    const projectIds = selectedProjects.has(projectId)
      ? [...selectedProjects].filter((id) => id !== projectId)
      : [...selectedProjects, projectId];
    update.mutate({
      id: workbenchId,
      activeScope: { ...scope, mode: projectIds.length ? "selected" : "allAccessible", projectIds, statuses: scope?.statuses ?? [], assignee: scope?.assignee ?? "all" },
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
            variant={scope?.mode === "selected" ? "brand" : "outline"}
            size="sm"
            onClick={() => update.mutate({
              id: workbenchId,
              activeScope: { ...scope, mode: scope?.mode === "selected" ? "allAccessible" : "selected", projectIds: scope?.projectIds ?? [], statuses: scope?.statuses ?? [], assignee: scope?.assignee ?? "all" },
            })}
          >
            {scope?.mode === "selected" ? "{t(($) => $.scope_selected)}" : "{t(($) => $.scope_all)}"}
          </Button>
          <Button variant="destructive" size="icon-sm" aria-label={t(($) => $.delete)} onClick={() => void deleteWorkbench()}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </PageHeader>

      <div className="space-y-4 p-4 lg:p-6">
        {scope?.mode === "selected" && (
          <section className="rounded-lg border p-3">
            <h2 className="mb-2 text-caption font-medium text-muted-foreground">{t(($) => $.data_range)}</h2>
            <div className="flex flex-wrap gap-2">
              {projects.map((project) => (
                <Button
                  key={project.id}
                  size="xs"
                  variant={selectedProjects.has(project.id) ? "brand" : "outline"}
                  onClick={() => toggleProject(project.id)}
                >
                  {project.title}
                </Button>
              ))}
            </div>
            {!!dataResponse?.scope.inaccessibleProjectCount && (
              <p className="mt-2 text-caption text-muted-foreground">
                {dataResponse.scope.inaccessibleProjectCount} {t(($) => $.scope_inaccessible, { count: dataResponse.scope.inaccessibleProjectCount })}
              </p>
            )}
          </section>
        )}

        <WorkbenchRenderer
          definition={workbench.definition}
          locale={locale}
          data={dataResponse}
        />
      </div>
    </div>
  );
}
