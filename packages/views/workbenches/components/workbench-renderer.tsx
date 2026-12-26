"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type {
  BriefPayload,
  WorkbenchDataResponse,
} from "@multica/core/api/schemas";
import { issueRouteRef, useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { cn } from "@multica/ui/lib/utils";
import {
  defaultWorkbenchComponentSize,
  setWorkbenchComponentOrder,
  updateWorkbenchComponent,
  useRefreshWorkbenchBrief,
  useUpdateWorkbench,
  workbenchKeys,
  workbenchPageById,
  workbenchPageTitle,
  type WorkbenchComponentSize,
  type WorkbenchLayoutNode,
} from "@multica/core/workbenches";
import { AppLink } from "../../navigation";
import { useT } from "../../i18n";
import { SegmentedToggle } from "../../common/segmented-toggle";
import {
  BriefHeaderFilters,
  IssueTable,
  MetricGrid,
  ProjectFollowButton,
  SupplyBrief,
  SupplyExceptionList,
  TaskFollowButton,
  Watchlist,
  type BriefKind,
  type WorkbenchReadFilter,
} from "./supply-workbench-components";
import { WORKBENCH_METRIC_DEFINITIONS } from "./workbench-metric-definitions";
import { WorkbenchModuleFrame } from "./workbench-module-frame";

type RendererData = {
  definition: unknown;
  workbenchId?: string;
  pageId?: string;
  locale: string;
  data?: WorkbenchDataResponse;
};

type WorkbenchIssue = NonNullable<WorkbenchDataResponse["sources"]["issues"]>["items"][number];
type WorkbenchProject = NonNullable<WorkbenchDataResponse["sources"]["projects"]>["items"][number];
type MetricSnapshot = NonNullable<WorkbenchDataResponse["sources"]["metrics"]>;

type ResolvedModule = {
  issues: WorkbenchIssue[];
  projects: WorkbenchProject[];
  brief?: BriefPayload;
  metrics?: MetricSnapshot;
  count: number;
};

const SUPPLY_STARTER_ORDER = [
  "MetricGrid",
  "SupplyBrief",
  "IssueTable",
  "Watchlist",
  "SupplyExceptionList",
] as const;

function ReadFilterToggle({
  value,
  onChange,
}: {
  value: WorkbenchReadFilter;
  onChange: (value: WorkbenchReadFilter) => void;
}) {
  const { t } = useT("workbench");
  return (
    <div className="w-36">
      <SegmentedToggle
        value={value}
        options={[
          ["unread", t(($) => $.unread)],
          ["all", t(($) => $.all)],
        ]}
        onChange={onChange}
        buttonClassName="px-2 py-0.5 text-caption"
      />
    </div>
  );
}

function briefHasFocusItems(brief: BriefPayload | undefined, projects: WorkbenchProject[]) {
  if (!brief) return 0;
  const projectsFollowed = new Set(
    projects.filter((project) => project.subscribed).map((project) => project.id),
  );
  return brief.items.filter((item) =>
    item.unread ||
    item.content_version > 1 ||
    item.subscribed ||
    (item.project_id ? projectsFollowed.has(item.project_id) : false),
  ).length;
}

function watchlistCount(
  brief: BriefPayload | undefined,
  projects: WorkbenchProject[],
  issues: WorkbenchIssue[],
) {
  const followedProjects = projects.filter((project) => project.subscribed).length;
  const followedTasks = issues.filter((issue) => issue.subscribed).length;
  return followedProjects + followedTasks + briefHasFocusItems(brief, projects);
}

function selectedMetricItems(metrics: MetricSnapshot, props?: Record<string, unknown>) {
  const selected = Array.isArray(props?.metricKeys)
    ? props.metricKeys.filter((key): key is string => typeof key === "string")
    : [];
  return selected.length
    ? metrics.items.filter((metric) => selected.includes(metric.key))
    : metrics.items;
}

function resolveModule(
  node: WorkbenchLayoutNode,
  data: WorkbenchDataResponse | undefined,
): ResolvedModule {
  const issues = data?.sources.issues?.items ?? [];
  const projects = data?.sources.projects?.items ?? [];
  const brief = data?.sources.briefs;
  const metrics = data?.sources.metrics;

  switch (node.component) {
    case "MetricGrid": {
      const availableMetrics =
        metrics?.available && metrics.items.length ? metrics : undefined;
      return {
        issues,
        projects,
        brief,
        metrics,
        count: selectedMetricItems(
          availableMetrics ?? {
            available: false,
            provider: "unavailable",
            fetched_at: null,
            message: null,
            items: WORKBENCH_METRIC_DEFINITIONS,
          },
          node.props,
        ).length,
      };
    }
    case "SupplyBrief": {
      return {
        issues,
        projects,
        brief,
        metrics,
        count: brief?.items.length ?? 0,
      };
    }
    case "IssueTable": {
      const candidates = node.props?.variant === "todo"
        ? issues.filter((issue) => !["done", "cancelled"].includes(issue.status))
        : issues;
      return {
        issues,
        projects,
        brief,
        metrics,
        count: candidates.length,
      };
    }
    case "Watchlist": {
      const realCount = watchlistCount(brief, projects, issues);
      return {
        issues,
        projects,
        brief,
        metrics,
        count: realCount,
      };
    }
    case "SupplyExceptionList": {
      const exceptions = brief?.items.filter((item) => item.kind === "exception") ?? [];
      return {
        issues,
        projects,
        brief,
        metrics,
        count: exceptions.length,
      };
    }
    case "ProjectList":
    case "ProjectProgress": {
      return {
        issues,
        projects,
        brief,
        metrics,
        count: projects.length,
      };
    }
    case "IssueBoard": {
      return {
        issues,
        projects,
        brief,
        metrics,
        count: issues.length,
      };
    }
    default:
      return {
        issues,
        projects,
        brief,
        metrics,
        count: 0,
      };
  }
}

function moduleTitle(
  node: WorkbenchLayoutNode,
  t: ReturnType<typeof useT<"workbench">>["t"],
) {
  switch (node.component) {
    case "MetricGrid":
      return t(($) => $.component_metric_grid);
    case "SupplyBrief":
      return t(($) => $.component_supply_brief);
    case "IssueTable":
      return node.props?.variant === "todo"
        ? t(($) => $.todo)
        : t(($) => $.component_issue_table);
    case "Watchlist":
      return t(($) => $.component_watchlist);
    case "SupplyExceptionList":
      return t(($) => $.component_supply_exceptions);
    case "ProjectList":
    case "ProjectProgress":
      return t(($) => $.projects);
    case "IssueBoard":
      return t(($) => $.tasks);
    default:
      return node.component ?? t(($) => $.unsupported);
  }
}

function orderedNodes(children: WorkbenchLayoutNode[], manual = false) {
  if (manual) return children;
  const components = new Set(children.map((node) => node.component));
  const isSupplyStarter = SUPPLY_STARTER_ORDER.every((component) => components.has(component));
  if (!isSupplyStarter) return children;
  const order = new Map<string, number>(
    SUPPLY_STARTER_ORDER.map((component, index) => [component, index]),
  );
  return [...children].sort(
    (a, b) =>
      (order.get(a.component ?? "") ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.component ?? "") ?? Number.MAX_SAFE_INTEGER),
  );
}

function CustomCard({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border bg-background p-3">{children}</div>;
}

function IssueBoard({
  issues,
  workbenchId,
}: {
  issues: WorkbenchIssue[];
  workbenchId: string;
}) {
  const p = useWorkspacePaths();
  const groups = new Map<string, WorkbenchIssue[]>();
  for (const issue of issues) {
    groups.set(issue.status, [...(groups.get(issue.status) ?? []), issue]);
  }
  return (
    <div className="grid auto-rows-min grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
      {[...groups.entries()].map(([status, items]) => (
        <CustomCard key={status}>
          <p className="mb-2 text-caption font-medium text-muted-foreground">{status}</p>
          <ul className="space-y-1">
            {items.map((issue) => (
              <li key={issue.id} className="flex min-w-0 items-center gap-1">
                <AppLink
                  href={p.issueDetail(issueRouteRef(issue))}
                  className="block min-w-0 flex-1 rounded px-1 py-1 text-body transition-colors hover:bg-muted"
                >
                  <span className="text-muted-foreground">{issue.identifier}</span> · {issue.title}
                </AppLink>
                <TaskFollowButton issue={issue} workbenchId={workbenchId} />
              </li>
            ))}
          </ul>
        </CustomCard>
      ))}
    </div>
  );
}

function ProjectList({
  projects,
  workbenchId,
}: {
  projects: WorkbenchProject[];
  workbenchId: string;
}) {
  const p = useWorkspacePaths();
  return (
    <div className="space-y-2">
      {projects.map((project) => (
        <div key={project.id} className="flex min-w-0 items-center gap-2 rounded-md border px-3 py-2">
          <AppLink href={p.projectDetail(project.id)} className="min-w-0 flex-1 truncate text-body hover:underline">
            {project.title}
          </AppLink>
          <span className="text-caption text-muted-foreground">{project.issue_count}</span>
          <ProjectFollowButton
            projectId={project.id}
            subscribed={project.subscribed}
            workbenchId={workbenchId}
          />
        </div>
      ))}
    </div>
  );
}

function Unsupported({ name }: { name?: string }) {
  const { t } = useT("workbench");
  return (
    <CustomCard>
      <p className="text-caption text-muted-foreground">
        {name ? `${name} ` : ""}
        {t(($) => $.unsupported)}
      </p>
    </CustomCard>
  );
}

export function WorkbenchRenderer({
  definition,
  pageId,
  locale,
  workbenchId,
  data,
}: RendererData) {
  const { t } = useT("workbench");
  const wsId = useCurrentWorkspace()?.id ?? "";
  const queryClient = useQueryClient();
  const update = useUpdateWorkbench(wsId);
  const refreshBrief = useRefreshWorkbenchBrief(wsId, workbenchId ?? "");
  const [briefKinds, setBriefKinds] = useState<Set<BriefKind>>(
    () => new Set(["progress", "exception", "todo"]),
  );
  const [briefReadFilter, setBriefReadFilter] = useState<WorkbenchReadFilter>("unread");
  const [todoReadFilter, setTodoReadFilter] = useState<WorkbenchReadFilter>("unread");
  const [watchlistReadFilter, setWatchlistReadFilter] = useState<WorkbenchReadFilter>("all");
  const [liveSizes, setLiveSizes] = useState<
    Record<string, Required<WorkbenchComponentSize>>
  >({});
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const page = workbenchPageById(definition, pageId);
  if (!page) {
    return <div className="p-6 text-caption text-muted-foreground">{t(($) => $.no_pages)}</div>;
  }
  const nodes = orderedNodes(page.layout.children ?? [], page.layout.order === "manual");

  const saveModule = async (
    nodeId: string,
    size: Required<NonNullable<WorkbenchLayoutNode["size"]>>,
    props: Record<string, unknown>,
  ) => {
    if (!workbenchId) return;
    const next = updateWorkbenchComponent(definition, nodeId, { size, props });
    if (!next) return;
    await update.mutateAsync({ id: workbenchId, definition: next });
  };

  const refreshModule = async (component?: string) => {
    if (!workbenchId || !wsId) return;
    if (component === "SupplyBrief") {
      await refreshBrief.mutateAsync();
      return;
    }
    await queryClient.refetchQueries({
      queryKey: workbenchKeys.data(wsId, workbenchId),
      type: "active",
    });
  };

  const toggleBriefKind = (kind: BriefKind) => {
    setBriefKinds((current) => {
      const next = new Set(current);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next.size ? next : current;
    });
  };

  const commitSize = async (
    node: WorkbenchLayoutNode,
    size: Required<WorkbenchComponentSize>,
  ) => {
    const defaults = defaultWorkbenchComponentSize(node.component);
    const current = {
      columns: node.size?.columns ?? defaults.columns,
      minHeight: node.size?.minHeight ?? defaults.minHeight,
    };
    try {
      await saveModule(node.id, size, node.props ?? {});
      setLiveSizes((sizes) => {
        const next = { ...sizes };
        delete next[node.id];
        return next;
      });
    } catch {
      setLiveSizes((sizes) => ({ ...sizes, [node.id]: current }));
    }
  };

  const dropNode = async (targetId: string) => {
    const sourceId = draggingIdRef.current;
    if (!sourceId || sourceId === targetId || !workbenchId) {
      setDraggingId(null);
      draggingIdRef.current = null;
      setDropTargetId(null);
      return;
    }
    const currentIds = nodes.map((node) => node.id);
    const sourceIndex = currentIds.indexOf(sourceId);
    const targetIndex = currentIds.indexOf(targetId);
    const ids = currentIds.filter((id) => id !== sourceId);
    let insertionIndex = ids.indexOf(targetId);
    if (insertionIndex < 0) insertionIndex = ids.length;
    else if (sourceIndex >= 0 && sourceIndex < targetIndex) insertionIndex += 1;
    ids.splice(insertionIndex, 0, sourceId);
    const nextDefinition = setWorkbenchComponentOrder(definition, ids);
    setDraggingId(null);
    draggingIdRef.current = null;
    setDropTargetId(null);
    if (nextDefinition) {
      await update.mutateAsync({ id: workbenchId, definition: nextDefinition });
    }
  };

  const beginMove = (
    event: React.PointerEvent<HTMLDivElement>,
    sourceId: string,
  ) => {
    event.preventDefault();
    draggingIdRef.current = sourceId;
    setDraggingId(sourceId);
    const targetAt = (x: number, y: number) => {
      const element = document.elementFromPoint(x, y);
      return element
        ?.closest<HTMLElement>("[data-workbench-component]")
        ?.dataset.workbenchComponent ?? null;
    };
    const move = (moveEvent: PointerEvent) => {
      const target = targetAt(moveEvent.clientX, moveEvent.clientY);
      setDropTargetId(target && target !== sourceId ? target : null);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    const up = (upEvent: PointerEvent) => {
      const target = targetAt(upEvent.clientX, upEvent.clientY);
      cleanup();
      if (target) void dropNode(target);
      else {
        draggingIdRef.current = null;
        setDraggingId(null);
        setDropTargetId(null);
      }
    };
    const cancel = () => {
      cleanup();
      draggingIdRef.current = null;
      setDraggingId(null);
      setDropTargetId(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  return (
    <div className="space-y-4">
      <h2 className="text-title-sm font-medium">{workbenchPageTitle(page, locale)}</h2>
      <div
        data-workbench-grid
        className="grid grid-cols-1 items-start gap-3.5 md:grid-cols-2 xl:grid-cols-6"
      >
        {nodes.map((node) => {
          const resolved = resolveModule(node, data);
          const defaults = defaultWorkbenchComponentSize(node.component);
          const size = liveSizes[node.id] ?? {
            columns: Math.max(1, Math.min(6, node.size?.columns ?? defaults.columns)),
            minHeight: Math.max(
              190,
              Math.min(900, node.size?.minHeight ?? defaults.minHeight),
            ),
          };
          const columns = size.columns;
          const title = moduleTitle(node, t);
          const headerControls =
            node.component === "SupplyBrief" ? (
              <div className="flex items-center justify-end gap-2">
                <BriefHeaderFilters
                  counts={resolved.brief?.counts ?? {
                    progress: 0,
                    exception: 0,
                    todo: 0,
                    unread: 0,
                  }}
                  kinds={briefKinds}
                  onToggle={toggleBriefKind}
                  showCounts={node.props?.showCounts !== false}
                />
                <ReadFilterToggle value={briefReadFilter} onChange={setBriefReadFilter} />
              </div>
            ) : node.component === "IssueTable" ? (
              <div className="flex justify-end">
                <ReadFilterToggle value={todoReadFilter} onChange={setTodoReadFilter} />
              </div>
            ) : node.component === "Watchlist" ? (
              <div className="flex justify-end">
                <ReadFilterToggle value={watchlistReadFilter} onChange={setWatchlistReadFilter} />
              </div>
            ) : undefined;
          let body: React.ReactNode;
          switch (node.component) {
            case "MetricGrid":
              body = (
                <MetricGrid
                  metrics={resolved.metrics}
                  props={node.props}
                />
              );
              break;
            case "SupplyBrief":
              body = (
                <SupplyBrief
                  brief={resolved.brief}
                  projects={resolved.projects}
                  issues={resolved.issues}
                  workbenchId={workbenchId ?? ""}
                  visibleKinds={briefKinds}
                  readFilter={briefReadFilter}
                />
              );
              break;
            case "IssueTable":
              body = (
                <IssueTable
                  issues={resolved.issues}
                  workbenchId={workbenchId ?? ""}
                  props={node.props}
                  readFilter={todoReadFilter}
                />
              );
              break;
            case "Watchlist":
              body = (
                <Watchlist
                  brief={resolved.brief}
                  projects={resolved.projects}
                  issues={resolved.issues}
                  workbenchId={workbenchId ?? ""}
                  props={node.props}
                  readFilter={watchlistReadFilter}
                />
              );
              break;
            case "SupplyExceptionList":
              body = (
                <SupplyExceptionList
                  brief={resolved.brief}
                  issues={resolved.issues}
                  workbenchId={workbenchId ?? ""}
                  props={node.props}
                />
              );
              break;
            case "IssueBoard":
              body = (
                <IssueBoard
                  issues={resolved.issues}
                  workbenchId={workbenchId ?? ""}
                />
              );
              break;
            case "ProjectList":
            case "ProjectProgress":
              body = (
                <ProjectList
                  projects={resolved.projects}
                  workbenchId={workbenchId ?? ""}
                />
              );
              break;
            default:
              body = <Unsupported name={node.component} />;
          }
          return (
            <div
              key={node.id}
              data-workbench-component={node.id}
              style={{ gridColumn: `span ${columns}` }}
              className={cn(
                "min-w-0 transition-opacity",
                draggingId === node.id && "opacity-45",
                dropTargetId === node.id && "rounded-xl ring-2 ring-brand/50",
              )}
            >
              <WorkbenchModuleFrame
                node={node}
                title={title}
                count={resolved.count}
                headerControls={headerControls}
                size={size}
                dragHandleProps={{
                  onPointerDown: (event) => beginMove(event, node.id),
                }}
                onResizePreview={(next) =>
                  setLiveSizes((sizes) => ({ ...sizes, [node.id]: next }))
                }
                onResizeCommit={(next) => void commitSize(node, next)}
                onRefresh={() => refreshModule(node.component)}
                onSave={saveModule}
              >
                {body}
              </WorkbenchModuleFrame>
            </div>
          );
        })}
      </div>
    </div>
  );
}
