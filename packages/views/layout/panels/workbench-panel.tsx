"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Workbench } from "@multica/core/api/schemas";
import {
  ChevronDown,
  Filter,
  LayoutDashboard,
  PanelLeftIcon,
  Pencil,
  Trash2,
} from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@multica/ui/components/ui/dialog";
import { Input } from "@multica/ui/components/ui/input";
import { cn } from "@multica/ui/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@multica/ui/components/ui/popover";
import { useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { projectListOptions } from "@multica/core/projects/queries";
import {
  useDeleteWorkbench,
  useUpdateWorkbench,
  workbenchDataOptions,
  workbenchListOptions,
} from "@multica/core/workbenches";
import {
  PanelBody,
  PanelDisclosure,
  PanelHeader,
  PanelLink,
  PanelList,
  isPathWithin,
} from "../panel-nav";
import { useT } from "../../i18n";
import { useNavigation } from "../../navigation";
import { useAppShell } from "../app-shell-context";

export function WorkbenchPanel() {
  const p = useWorkspacePaths();
  const wsId = useCurrentWorkspace()?.id ?? "";
  const navigation = useNavigation();
  const shell = useAppShell();
  const { data: workbenches = [], isLoading } = useQuery(workbenchListOptions(wsId));
  const activeWorkbench = workbenches.find((workbench) =>
    isPathWithin(navigation.pathname, p.workbenchDetail(workbench.id)),
  );
  const activeWorkbenchId = activeWorkbench?.id ?? "";
  const { data: dataResponse } = useQuery(workbenchDataOptions(wsId, activeWorkbenchId));
  const { data: projects = [] } = useQuery({
    ...projectListOptions(wsId),
    select: (data) => data.projects.filter((project) => !project.archived_at),
    enabled: !!activeWorkbenchId,
  });
  const update = useUpdateWorkbench(wsId);
  const remove = useDeleteWorkbench(wsId);
  const { t } = useT("workbench");
  const scope = activeWorkbench?.active_scope;
  const selectedProjects = new Set(scope?.projectIds ?? []);
  const isScoped = scope?.mode === "selected";
  const [expanded, setExpanded] = useState(false);
  const [editTarget, setEditTarget] = useState<Workbench | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Workbench | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const selectedProjectEntries = (scope?.projectIds ?? []).map((id) => ({
    id,
    title: projects.find((project) => project.id === id)?.title
      ?? t(($) => $.inaccessible_project),
  }));
  const visibleProjectEntries = selectedProjectEntries.slice(0, 3);
  const remainingProjectEntries = selectedProjectEntries.slice(3);

  const setMode = (mode: "allAccessible" | "selected") => {
    if (!activeWorkbenchId) return;
    update.mutate({
      id: activeWorkbenchId,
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
    if (!activeWorkbenchId) return;
    const projectIds = selectedProjects.has(projectId)
      ? [...selectedProjects].filter((id) => id !== projectId)
      : [...selectedProjects, projectId];
    update.mutate({
      id: activeWorkbenchId,
      activeScope: {
        ...scope,
        mode: projectIds.length ? "selected" : "allAccessible",
        projectIds,
        statuses: scope?.statuses ?? [],
        assignee: scope?.assignee ?? "all",
      },
    });
  };

  const renameWorkbench = async () => {
    if (!editTarget || !titleDraft.trim() || update.isPending) return;
    await update.mutateAsync({ id: editTarget.id, title: titleDraft.trim() });
    setEditTarget(null);
  };

  const deleteWorkbench = async () => {
    if (!deleteTarget || remove.isPending) return;
    const id = deleteTarget.id;
    await remove.mutateAsync(id);
    setDeleteTarget(null);
    if (activeWorkbenchId === id) navigation.push(p.workbenches());
  };

  return (
    <>
      <PanelHeader title={t(($) => $.title)}>
        {shell && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t(($) => $.collapse_workbench_list)}
            onClick={shell.toggleNav}
          >
            <PanelLeftIcon aria-hidden="true" />
          </Button>
        )}
      </PanelHeader>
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
                actions={
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t(($) => $.edit_named_workbench, { name: workbench.title })}
                      onClick={() => {
                        setTitleDraft(workbench.title);
                        setEditTarget(workbench);
                      }}
                    >
                      <Pencil aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={t(($) => $.delete_named_workbench, { name: workbench.title })}
                      onClick={() => setDeleteTarget(workbench)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </>
                }
              />
            ))
          )}
        </PanelList>
      </PanelBody>
      {activeWorkbench && (
        <div className="shrink-0 border-t px-3 py-3">
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={update.isPending}
                  aria-label={t(($) => $.data_range)}
                  className="h-auto w-full justify-start px-2 py-2 text-left"
                />
              }
            >
              <Filter aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-micro text-muted-foreground">
                  {t(($) => $.data_range)}
                </span>
                <span className="block truncate text-label font-medium text-foreground" aria-live="polite">
                  {isScoped
                    ? t(($) => $.selected_project_count, { count: selectedProjectEntries.length })
                    : t(($) => $.scope_all_projects)}
                </span>
              </span>
              <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            </PopoverTrigger>
            {isScoped && (
              <div className="mt-1 space-y-0.5">
                <ul aria-label={t(($) => $.scope_selected)} className="space-y-0.5">
                  {visibleProjectEntries.map((project) => (
                    <li
                      key={project.id}
                      data-testid="scope-project"
                      className="flex min-w-0 items-center gap-2 px-2 py-1 text-caption text-muted-foreground"
                    >
                      <span className="size-1 shrink-0 rounded-full bg-muted-foreground/55" aria-hidden="true" />
                      <span className="min-w-0 truncate">{project.title}</span>
                    </li>
                  ))}
                </ul>
                {remainingProjectEntries.length > 0 && (
                  <>
                    <PanelDisclosure open={expanded}>
                      <ul aria-label={t(($) => $.scope_selected)} className="space-y-0.5">
                        {remainingProjectEntries.map((project) => (
                          <li
                            key={project.id}
                            data-testid="scope-project"
                            className="flex min-w-0 items-center gap-2 px-2 py-1 text-caption text-muted-foreground"
                          >
                            <span className="size-1 shrink-0 rounded-full bg-muted-foreground/55" aria-hidden="true" />
                            <span className="min-w-0 truncate">{project.title}</span>
                          </li>
                        ))}
                      </ul>
                    </PanelDisclosure>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-expanded={expanded}
                      className="w-full justify-start px-2 text-muted-foreground"
                      onClick={() => setExpanded((current) => !current)}
                    >
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "transition-transform duration-150 motion-reduce:transition-none",
                          expanded && "rotate-180",
                        )}
                      />
                      {expanded
                        ? t(($) => $.show_less_projects)
                        : t(($) => $.show_all_projects, {
                            count: selectedProjectEntries.length,
                          })}
                    </Button>
                  </>
                )}
              </div>
            )}
            <PopoverContent side="top" align="start" sideOffset={8} className="w-80 max-w-[calc(100vw-2rem)]">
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
                  disabled={!selectedProjects.size}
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
                  {t(($) => $.scope_inaccessible, {
                    count: dataResponse.scope.inaccessibleProjectCount,
                  })}
                </p>
              )}
            </PopoverContent>
          </Popover>
        </div>
      )}

      <Dialog open={Boolean(editTarget)} onOpenChange={(open) => {
        if (!open) setEditTarget(null);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $.edit_title)}</DialogTitle>
          </DialogHeader>
          <label className="block space-y-1">
            <span className="text-caption">{t(($) => $.name_label)}</span>
            <Input
              value={titleDraft}
              maxLength={120}
              autoFocus
              onChange={(event) => setTitleDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void renameWorkbench();
              }}
            />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              {t(($) => $.cancel)}
            </Button>
            <Button
              disabled={
                !titleDraft.trim() ||
                titleDraft.trim() === editTarget?.title ||
                update.isPending
              }
              aria-busy={update.isPending}
              onClick={() => void renameWorkbench()}
            >
              {t(($) => $.save)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => {
        if (!open) setDeleteTarget(null);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $.delete_confirm_title)}</DialogTitle>
          </DialogHeader>
          <p className="text-body text-muted-foreground">
            {t(($) => $.delete_confirm_description, { name: deleteTarget?.title ?? "" })}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              {t(($) => $.cancel)}
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              aria-busy={remove.isPending}
              onClick={() => void deleteWorkbench()}
            >
              {t(($) => $.delete_confirm_action)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
