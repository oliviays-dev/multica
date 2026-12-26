"use client";

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@multica/core/auth";
import { issueKeys } from "@multica/core/issues";
import { useIssueUnreadIds, useMarkIssueRead, useMarkIssueUnread } from "@multica/core/issues/unread";
import { issueRouteRef, useCurrentWorkspace, useWorkspacePaths } from "@multica/core/paths";
import { api } from "@multica/core/api";
import type {
  BriefEvidence,
  BriefItem,
  BriefProjectSnapshot,
  WorkbenchDataResponse,
  WorkbenchMetric,
} from "@multica/core/api/schemas";
import type { IssueStatusCategory } from "@multica/core/types";
import { workbenchKeys } from "@multica/core/workbenches";
import { useSetBriefItemRead } from "@multica/core/workbenches";
import { Button } from "@multica/ui/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@multica/ui/components/ui/sheet";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Star,
} from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { AppLink } from "../../navigation";
import { useT } from "../../i18n";
import { StatusIcon } from "../../issues/components/status-icon";
import { useStatusLabel } from "../../issues/utils/status-label";
import { WORKBENCH_METRIC_DEFINITIONS } from "./workbench-metric-definitions";

type WorkbenchIssue = NonNullable<WorkbenchDataResponse["sources"]["issues"]>["items"][number];
type WorkbenchProject = NonNullable<WorkbenchDataResponse["sources"]["projects"]>["items"][number];
type BriefPayload = NonNullable<WorkbenchDataResponse["sources"]["briefs"]>;
export type BriefKind = BriefItem["kind"];
export type WorkbenchReadFilter = "unread" | "all";

const ALL_KINDS: BriefKind[] = ["progress", "exception", "todo"];
const CLOSED_STATUSES = new Set(["done", "cancelled"]);

function booleanProp(props: Record<string, unknown> | undefined, key: string, fallback: boolean) {
  return typeof props?.[key] === "boolean" ? props[key] : fallback;
}

function numberProp(props: Record<string, unknown> | undefined, key: string, fallback: number) {
  return typeof props?.[key] === "number" ? props[key] : fallback;
}

function stringProp(props: Record<string, unknown> | undefined, key: string, fallback: string) {
  return typeof props?.[key] === "string" ? props[key] : fallback;
}

function LabelValue({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-micro font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-caption leading-relaxed text-foreground">{value}</dd>
    </div>
  );
}

function ItemEvidence({ evidence }: { evidence: BriefEvidence[] }) {
  if (!evidence.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {evidence.map((entry) => (
        <span
          key={`${entry.type}:${entry.id}`}
          className="rounded-md bg-muted px-2 py-1 text-caption text-muted-foreground"
        >
          {entry.identifier || entry.label || entry.type}
        </span>
      ))}
    </div>
  );
}

export function TaskFollowButton({
  issue,
  workbenchId,
}: {
  issue: Pick<WorkbenchIssue, "id" | "subscribed">;
  workbenchId: string;
}) {
  const { t } = useT("workbench");
  const qc = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);
  const wsId = useCurrentWorkspace()?.id ?? "";
  const toggle = useMutation({
    mutationFn: async (subscribed: boolean) => {
      if (!userId) return;
      if (subscribed) await api.unsubscribeFromIssue(issue.id, userId, "member");
      else await api.subscribeToIssue(issue.id, userId, "member");
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: issueKeys.subscribers(issue.id) });
      if (wsId && workbenchId) {
        void qc.invalidateQueries({ queryKey: workbenchKeys.data(wsId, workbenchId) });
      }
    },
  });
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      disabled={!userId || toggle.isPending}
      aria-pressed={issue.subscribed}
      aria-label={issue.subscribed ? t(($) => $.unsubscribe_task) : t(($) => $.subscribe_task)}
      onClick={() => toggle.mutate(issue.subscribed)}
    >
      <Star
        aria-hidden="true"
        className={cn(issue.subscribed && "fill-current text-amber-500 [&_.icon-body]:fill-current")}
      />
    </Button>
  );
}

export function ProjectFollowButton({
  projectId,
  subscribed,
  workbenchId,
}: {
  projectId: string;
  subscribed: boolean;
  workbenchId: string;
}) {
  const { t } = useT("workbench");
  const qc = useQueryClient();
  const wsId = useCurrentWorkspace()?.id ?? "";
  const toggle = useMutation({
    mutationFn: (next: boolean) => api.setProjectSubscription(projectId, next),
    onSettled: () => {
      if (wsId && workbenchId) {
        void qc.invalidateQueries({ queryKey: workbenchKeys.data(wsId, workbenchId) });
        void qc.invalidateQueries({ queryKey: ["projects", wsId, "detail", projectId] });
      }
    },
  });
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      disabled={toggle.isPending}
      aria-pressed={subscribed}
      aria-label={subscribed ? t(($) => $.unsubscribe_project) : t(($) => $.subscribe_project)}
      onClick={() => toggle.mutate(!subscribed)}
    >
      <Star
        aria-hidden="true"
        className={cn(subscribed && "fill-current text-amber-500 [&_.icon-body]:fill-current")}
      />
    </Button>
  );
}

function useTaskRead(issueId: string, unread: boolean, workbenchId: string) {
  const qc = useQueryClient();
  const wsId = useCurrentWorkspace()?.id ?? "";
  const markRead = useMarkIssueRead(wsId);
  const markUnread = useMarkIssueUnread(wsId);
  const mutation = unread ? markRead : markUnread;
  return {
    pending: mutation.isPending,
    toggle: async () => {
      if (unread) await markRead.mutateAsync(issueId);
      else await markUnread.mutateAsync(issueId);
      if (wsId && workbenchId) {
        await qc.invalidateQueries({ queryKey: workbenchKeys.data(wsId, workbenchId) });
      }
    },
  };
}

function NonTaskReadButton({
  item,
  workbenchId,
}: {
  item: BriefItem;
  workbenchId: string;
}) {
  const { t } = useT("workbench");
  const wsId = useCurrentWorkspace()?.id ?? "";
  const setRead = useSetBriefItemRead(wsId, workbenchId);
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={setRead.isPending}
      onClick={() => setRead.mutate({ itemId: item.id, read: item.unread })}
    >
      {item.unread ? t(($) => $.mark_read) : t(($) => $.mark_unread)}
    </Button>
  );
}

function BriefReadButton({
  item,
  workbenchId,
}: {
  item: BriefItem;
  workbenchId: string;
}) {
  if (item.issue_id) {
    return (
      <TaskReadButton
        issueId={item.issue_id}
        unread={item.unread}
        workbenchId={workbenchId}
      />
    );
  }
  return <NonTaskReadButton item={item} workbenchId={workbenchId} />;
}

function issueForItem(item: BriefItem, issues: WorkbenchIssue[]) {
  return item.issue_id ? issues.find((issue) => issue.id === item.issue_id) : undefined;
}

function kindLabel(t: ReturnType<typeof useT<"workbench">>["t"], kind: BriefKind) {
  if (kind === "progress") return t(($) => $.project_progress);
  if (kind === "exception") return t(($) => $.exception_alert);
  return t(($) => $.todo);
}

const KIND_CLASS: Record<BriefKind, string> = {
  progress: "bg-emerald-50 text-emerald-700",
  exception: "bg-red-50 text-red-700",
  todo: "bg-amber-50 text-amber-700",
};

function ItemRow({
  item,
  issues,
  workbenchId,
  onOpen,
  showFollow = true,
}: {
  item: BriefItem;
  issues: WorkbenchIssue[];
  workbenchId: string;
  onOpen: (item: BriefItem) => void;
  showFollow?: boolean;
}) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const issue = issueForItem(item, issues);
  return (
    <article
      className={cn(
        "min-w-0 rounded-lg border p-2.5 transition-colors",
        item.unread ? "border-surface-border bg-background" : "border-transparent bg-muted/30 opacity-75",
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex min-w-0 items-start gap-1">
            {issue ? (
              <AppLink
                href={p.issueDetail(issueRouteRef(issue))}
                className="min-w-0 flex-1 text-body font-semibold hover:underline"
              >
                {item.title}
              </AppLink>
            ) : (
              <p className="min-w-0 flex-1 text-body font-semibold">{item.title}</p>
            )}
            {showFollow && issue && (
              <TaskFollowButton issue={issue} workbenchId={workbenchId} />
            )}
          </div>
          <p className="line-clamp-3 text-caption leading-relaxed text-muted-foreground">{item.summary}</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-micro text-muted-foreground">
            <span className={cn("rounded px-1.5 py-0.5 font-medium", KIND_CLASS[item.kind])}>
              {kindLabel(t, item.kind)}
            </span>
            <span>{item.priority}</span>
            {item.source_updated_at && (
              <span className="inline-flex items-center gap-1">
                <Clock aria-hidden="true" className="size-3" />
                {formatDate(item.source_updated_at)}
              </span>
            )}
            <BriefReadButton item={item} workbenchId={workbenchId} />
            <button
              type="button"
              className="ml-auto font-medium text-foreground hover:underline"
              onClick={() => onOpen(item)}
            >
              {t(($) => $.details)}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function BriefItemSheet({
  item,
  open,
  onOpenChange,
  onOpenChangeComplete,
  issues,
  workbenchId,
  project,
}: {
  item: BriefItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete: (open: boolean) => void;
  issues: WorkbenchIssue[];
  workbenchId: string;
  project?: BriefProjectSnapshot;
}) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const issue = item ? issueForItem(item, issues) : undefined;
  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <SheetContent side="right" className="w-full sm:max-w-xl">
        {item && (
          <>
            <SheetHeader className="p-5 pb-0 pr-14">
              <SheetTitle>{item.title}</SheetTitle>
              <SheetDescription>{item.summary}</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 space-y-5 overflow-y-auto px-5 pb-5">
              <dl className="grid grid-cols-2 gap-4">
                <LabelValue label={t(($) => $.why_here)} value={item.rule_id.replaceAll("_", " ")} />
                <LabelValue label={t(($) => $.priority)} value={item.priority} />
                {issue && (
                  <LabelValue
                    label={t(($) => $.source_task)}
                    value={
                      <AppLink href={p.issueDetail(issueRouteRef(issue))} className="inline-flex items-center gap-1 hover:underline">
                        {issue.identifier}
                        <ArrowUpRight aria-hidden="true" className="size-3" />
                      </AppLink>
                    }
                  />
                )}
                {project && (
                  <LabelValue
                    label={t(($) => $.source)}
                    value={
                      <AppLink href={p.projectDetail(project.project_id)} className="hover:underline">
                        {project.title}
                      </AppLink>
                    }
                  />
                )}
              </dl>
              {item.impact && (
                <section className="space-y-1">
                  <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.impact)}</h3>
                  <p className="text-body">{item.impact}</p>
                </section>
              )}
              {item.next_step && (
                <section className="space-y-1">
                  <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.next_step)}</h3>
                  <p className="text-body">{item.next_step}</p>
                </section>
              )}
              <section className="space-y-2">
                <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.evidence)}</h3>
                <ItemEvidence evidence={item.evidence} />
              </section>
              <div className="flex flex-wrap gap-2">
                <BriefReadButton item={item} workbenchId={workbenchId} />
                {issue && <TaskFollowButton issue={issue} workbenchId={workbenchId} />}
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function useBriefDetail(brief: BriefPayload, issues: WorkbenchIssue[]) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const selected = selectedId
    ? brief.items.find((item) => item.id === selectedId) ?? null
    : null;
  const project = selected?.project_id
    ? brief.projects.find((entry) => entry.project_id === selected.project_id)
    : undefined;
  const sheet = (
    <BriefItemSheet
      item={selected}
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(next) => {
        if (!next) setSelectedId(null);
      }}
      issues={issues}
      workbenchId={brief.run.workbench_id}
      project={project}
    />
  );
  return {
    openItem: (item: BriefItem) => {
      setSelectedId(item.id);
      setOpen(true);
    },
    sheet,
  };
}

export function BriefHeaderFilters({
  counts,
  kinds,
  onToggle,
  showCounts = true,
}: {
  counts: BriefPayload["counts"];
  kinds: ReadonlySet<BriefKind>;
  onToggle: (kind: BriefKind) => void;
  showCounts?: boolean;
}) {
  const { t } = useT("workbench");
  return (
    <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
      {ALL_KINDS.map((kind) => {
        const active = kinds.has(kind);
        const count = kind === "exception" ? counts.exception : counts[kind];
        return (
          <button
            key={kind}
            type="button"
            aria-pressed={active}
            className={cn(
              "inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-caption transition-colors",
              active ? "bg-background text-foreground" : "bg-muted/40 text-muted-foreground opacity-65",
            )}
            onClick={() => onToggle(kind)}
          >
            <span>{kindLabel(t, kind)}</span>
            {showCounts && (
              <span className={cn("rounded-full px-1.5 py-0.5 text-micro font-semibold", KIND_CLASS[kind])}>
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function projectState(project: BriefProjectSnapshot) {
  return project.project_status || project.achievement || "—";
}

export function SupplyBrief({
  brief: inputBrief,
  projects,
  issues,
  workbenchId,
  visibleKinds,
  readFilter = "all",
}: {
  brief?: BriefPayload;
  projects: WorkbenchProject[];
  issues: WorkbenchIssue[];
  workbenchId: string;
  visibleKinds?: ReadonlySet<BriefKind>;
  readFilter?: WorkbenchReadFilter;
}) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const brief = inputBrief ?? emptyBrief();
  const kinds = visibleKinds ?? new Set(ALL_KINDS);
  const detail = useBriefDetail(brief, issues);

  const filteredItems = brief.items.filter(
    (item) =>
      kinds.has(item.kind) &&
      (readFilter === "all" || item.unread),
  );
  const projectSubscription = new Map(projects.map((project) => [project.id, project.subscribed]));
  const visibleProjects = brief.projects;
  const globalItems = filteredItems.filter((item) => !item.project_id);

  return (
    <div className="space-y-3">
      {!inputBrief && (
        <p className="rounded-md border border-dashed p-4 text-caption text-muted-foreground">
          {t(($) => $.brief_unavailable)}
        </p>
      )}
      <div className="space-y-3">
        {visibleProjects.map((project) => {
          const currentProject = projects.find(
            (entry) => entry.id === project.project_id,
          );
          const background = currentProject?.description || project.background;
          const progress = filteredItems.filter(
            (item) => item.project_id === project.project_id && item.kind === "progress",
          );
          const exceptions = filteredItems.filter(
            (item) => item.project_id === project.project_id && item.kind === "exception",
          );
          const todo = filteredItems.filter(
            (item) => item.project_id === project.project_id && item.kind === "todo",
          );
          return (
            <article key={project.id} className="overflow-hidden rounded-xl border bg-background">
              <header className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-3 py-2.5">
                <AppLink
                  href={p.projectDetail(project.project_id)}
                  className="min-w-0 flex-1 truncate text-body font-semibold hover:underline"
                >
                  {project.title}
                </AppLink>
                <span className="text-caption text-muted-foreground">{projectState(project)}</span>
                <ProjectFollowButton
                  projectId={project.project_id}
                  subscribed={projectSubscription.get(project.project_id) ?? false}
                  workbenchId={workbenchId}
                />
              </header>
              <div className="grid gap-px bg-border xl:grid-cols-[minmax(220px,300px)_minmax(0,1fr)_minmax(260px,340px)]">
                <section className="space-y-2 bg-background p-3">
                  <p className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
                    {t(($) => $.project_overview)}
                  </p>
                  <dl className="space-y-2">
                    <LabelValue
                      label={t(($) => $.background)}
                      value={(
                        <span className="whitespace-pre-line">
                          {background || t(($) => $.background_not_configured)}
                        </span>
                      )}
                    />
                    <LabelValue label={t(($) => $.members)} value={project.members.length ? project.members.join(" · ") : "—"} />
                    <LabelValue label={t(($) => $.goal)} value={project.goal || t(($) => $.goal_not_configured)} />
                  </dl>
                </section>
                <section className="space-y-2 bg-background p-3">
                  <p className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
                    {t(($) => $.current_progress_brief)}
                  </p>
                  {progress.length ? (
                    progress.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        issues={issues}
                        workbenchId={workbenchId}
                        onOpen={detail.openItem}
                      />
                    ))
                  ) : (
                    <p className="text-caption text-muted-foreground">{t(($) => $.no_progress_items)}</p>
                  )}
                </section>
                <section className="space-y-3 bg-background p-3">
                  <div className="space-y-2">
                    <p className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
                      {t(($) => $.exceptions)}
                    </p>
                    {exceptions.length ? exceptions.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        issues={issues}
                        workbenchId={workbenchId}
                        onOpen={detail.openItem}
                      />
                    )) : <p className="text-caption text-muted-foreground">{t(($) => $.no_exceptions)}</p>}
                  </div>
                  <div className="space-y-2">
                    <p className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
                      {t(($) => $.todo)}
                    </p>
                    {todo.length ? todo.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        issues={issues}
                        workbenchId={workbenchId}
                        onOpen={detail.openItem}
                      />
                    )) : <p className="text-caption text-muted-foreground">{t(($) => $.no_todo_items)}</p>}
                  </div>
                </section>
              </div>
            </article>
          );
        })}
      </div>

      {globalItems.length > 0 && (
        <article className="overflow-hidden rounded-xl border bg-background">
          <header className="border-b bg-muted/20 px-3 py-2.5">
            <p className="text-body font-semibold">{t(($) => $.no_project_items)}</p>
          </header>
          <div className="grid gap-2 p-3 md:grid-cols-2">
            {globalItems.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                issues={issues}
                workbenchId={workbenchId}
                onOpen={detail.openItem}
              />
            ))}
          </div>
        </article>
      )}
      {!visibleProjects.length && !globalItems.length && (
        <p className="rounded-lg border border-dashed p-5 text-center text-caption text-muted-foreground">
          {t(($) => $.brief_empty)}
        </p>
      )}
      {detail.sheet}
    </div>
  );
}

export function IssueTable({
  issues,
  workbenchId,
  props,
  readFilter = "all",
}: {
  issues: WorkbenchIssue[];
  workbenchId: string;
  props?: Record<string, unknown>;
  readFilter?: WorkbenchReadFilter;
}) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const wsId = useCurrentWorkspace()?.id ?? "";
  const variant = stringProp(props, "variant", "default");
  const taskCandidates = variant === "todo"
    ? issues.filter((issue) => !CLOSED_STATUSES.has(issue.status))
    : issues;
  const { data: unreadIds } = useIssueUnreadIds(wsId);
  const unreadSet = useMemo(() => new Set(unreadIds ?? []), [unreadIds]);
  const showDescription = booleanProp(props, "showDescription", variant === "todo");
  const showPriority = booleanProp(props, "showPriority", true);
  const showSourceTask = booleanProp(props, "showSourceTask", false);
  const showAssignee = booleanProp(props, "showAssignee", true);
  const showDueDate = booleanProp(props, "showDueDate", true);
  const rows = taskCandidates
    .filter((issue) => {
      if (readFilter === "all") return true;
      return unreadIds ? unreadSet.has(issue.id) : issue.unread;
    })
    .slice(0, 50);

  return (
    <div className="space-y-3">
      <ul className="divide-y">
        {rows.map((issue) => {
          const unread = unreadIds ? unreadSet.has(issue.id) : issue.unread;
          return (
            <li key={issue.id} className={cn("py-2.5", !unread && "opacity-65")}>
              <div className="flex min-w-0 items-start gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-caption text-muted-foreground">{issue.identifier}</span>
                    <AppLink
                      href={p.issueDetail(issueRouteRef(issue))}
                      className="min-w-0 flex-1 truncate text-body font-semibold hover:underline"
                    >
                      {issue.title}
                    </AppLink>
                  </div>
                  {showDescription && issue.description && (
                    <p className="line-clamp-2 text-caption leading-relaxed text-muted-foreground">
                      {issue.description}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted-foreground">
                    {showPriority && <span>{t(($) => $.priority)} {issue.priority}</span>}
                    {showAssignee && issue.assignee_id && (
                      <span>{t(($) => $.assignee)} {issue.assignee_name || issue.assignee_id.slice(0, 8)}</span>
                    )}
                    {showDueDate && issue.due_date && (
                      <span>{t(($) => $.due)} {issue.due_date}</span>
                    )}
                    {showSourceTask && <span>{t(($) => $.source_task)} {issue.identifier}</span>}
                  </div>
                </div>
                <TaskReadButton issueId={issue.id} unread={unread} workbenchId={workbenchId} />
                <TaskFollowButton
                  issue={{ id: issue.id, subscribed: issue.subscribed }}
                  workbenchId={workbenchId}
                />
              </div>
            </li>
          );
        })}
        {!rows.length && <li className="py-4 text-caption text-muted-foreground">{t(($) => $.no_tasks)}</li>}
      </ul>
    </div>
  );
}

function TaskReadButton({
  issueId,
  unread,
  workbenchId,
}: {
  issueId: string;
  unread: boolean;
  workbenchId: string;
}) {
  const { t } = useT("workbench");
  const read = useTaskRead(issueId, unread, workbenchId);
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={read.pending}
      onClick={() => void read.toggle()}
    >
      {unread ? t(($) => $.mark_read) : t(($) => $.mark_unread)}
    </Button>
  );
}

export function Watchlist({
  brief: inputBrief,
  projects,
  issues,
  workbenchId,
  props,
  readFilter = "all",
}: {
  brief?: BriefPayload;
  projects: WorkbenchProject[];
  issues: WorkbenchIssue[];
  workbenchId: string;
  props?: Record<string, unknown>;
  readFilter?: WorkbenchReadFilter;
}) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const statusLabel = useStatusLabel(useCurrentWorkspace()?.id ?? "");
  const limit = numberProp(props, "limit", 20);
  const brief = inputBrief ?? emptyBrief();
  const detail = useBriefDetail(brief, issues);
  const followedProjects = projects.filter((project) => project.subscribed);
  const followedProjectIds = new Set(followedProjects.map((project) => project.id));
  const tasks = issues
    .filter(
      (issue) =>
        issue.subscribed &&
        (readFilter === "all" || issue.unread),
    )
    .sort((a, b) => {
      return Number(CLOSED_STATUSES.has(a.status)) - Number(CLOSED_STATUSES.has(b.status));
    });
  const briefItems = brief.items
    .filter((item) =>
      item.unread ||
      item.content_version > 1 ||
      item.subscribed ||
      (item.project_id ? followedProjectIds.has(item.project_id) : false),
    )
    .filter((item) => readFilter === "all" || item.unread);

  return (
    <div className="space-y-3">
      {followedProjects.slice(0, limit).map((project) => (
        <div key={project.id} className="rounded-lg border p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <AppLink href={p.projectDetail(project.id)} className="min-w-0 flex-1 truncate text-body font-semibold hover:underline">
              {project.title}
            </AppLink>
            <ProjectFollowButton
              projectId={project.id}
              subscribed={project.subscribed}
              workbenchId={workbenchId}
            />
          </div>
          <p className="mt-1 text-caption text-muted-foreground">
            {project.description || project.status}
          </p>
        </div>
      ))}
      {tasks.slice(0, Math.max(0, limit - followedProjects.length)).map((issue) => (
        <div key={issue.id} className="rounded-lg border p-2.5">
          <div className="flex min-w-0 items-start gap-2">
            <div className="min-w-0 flex-1">
              <AppLink href={p.issueDetail(issueRouteRef(issue))} className="block truncate text-body font-semibold hover:underline">
                {issue.title}
              </AppLink>
              {issue.description && (
                <p className="mt-1 line-clamp-2 text-caption leading-relaxed text-muted-foreground">
                  {issue.description}
                </p>
              )}
              <div className="mt-1 flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-caption text-muted-foreground">
                <span className="shrink-0">{issue.identifier}</span>
                <span className="min-w-0 truncate">
                  {t(($) => $.assignee)} {issue.assignee_name || issue.assignee_id?.slice(0, 8) || "—"}
                </span>
                <span className="shrink-0">{t(($) => $.priority)} {issue.priority}</span>
                <span className="shrink-0">{t(($) => $.due)} {issue.due_date || "—"}</span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                <StatusIcon
                  status={issue.status}
                  category={issue.status_category as IssueStatusCategory | undefined}
                  className="size-3.5"
                />
                {statusLabel(issue.status)}
              </span>
              <TaskFollowButton issue={issue} workbenchId={workbenchId} />
            </div>
          </div>
        </div>
      ))}
      {briefItems
        .slice(0, Math.max(0, limit - followedProjects.length - tasks.length))
        .map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            issues={issues}
            workbenchId={workbenchId}
            onOpen={detail.openItem}
          />
        ))}
      {!followedProjects.length && !tasks.length && !briefItems.length && (
        <p className="text-caption text-muted-foreground">{t(($) => $.watchlist_empty)}</p>
      )}
      {detail.sheet}
    </div>
  );
}

export function SupplyExceptionList({
  brief: inputBrief,
  issues,
  workbenchId,
  props,
}: {
  brief?: BriefPayload;
  issues: WorkbenchIssue[];
  workbenchId: string;
  props?: Record<string, unknown>;
}) {
  const { t } = useT("workbench");
  const limit = numberProp(props, "limit", 20);
  const brief = inputBrief ?? emptyBrief();
  const detail = useBriefDetail(brief, issues);
  const items = brief.items.filter((item) => item.kind === "exception").slice(0, limit);
  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.id} className="space-y-2">
          <div className="flex items-center gap-2">
            <AlertTriangle aria-hidden="true" className="size-4 text-warning" />
            <span className="text-caption text-muted-foreground">{item.priority}</span>
          </div>
          <ItemRow
            item={item}
            issues={issues}
            workbenchId={workbenchId}
            onOpen={detail.openItem}
          />
        </div>
      ))}
      {!items.length && <p className="text-caption text-muted-foreground">{t(($) => $.no_exceptions)}</p>}
      {detail.sheet}
    </div>
  );
}

function MetricCard({ metric }: { metric: WorkbenchMetric }) {
  const { t } = useT("workbench");
  const positive = metric.rule_state !== "warning";
  return (
    <section className="rounded-lg border bg-background p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-caption text-muted-foreground">{metric.label}</p>
          <p className="mt-1 text-title-lg font-semibold">
            {metric.value ?? "—"}
            <span className="ml-1 text-caption font-medium text-muted-foreground">{metric.unit}</span>
          </p>
        </div>
        {metric.trend && (
          <span className={cn("text-caption font-medium", positive ? "text-success" : "text-destructive")}>
            {metric.trend}
          </span>
        )}
      </div>
      <p className="mt-2 text-caption text-muted-foreground">{metric.description}</p>
      <div className="mt-2 space-y-0.5 text-micro text-muted-foreground">
        {metric.target != null && <p>{t(($) => $.target)} {metric.target}{metric.unit}</p>}
        <p>{t(($) => $.metric_freshness)} {metric.freshness || "—"}</p>
      </div>
    </section>
  );
}

export function MetricGrid({
  metrics: inputMetrics,
  props,
}: {
  metrics?: NonNullable<WorkbenchDataResponse["sources"]["metrics"]>;
  props?: Record<string, unknown>;
}) {
  const { t } = useT("workbench");
  const selectedKeys = Array.isArray(props?.metricKeys)
    ? props.metricKeys.filter((key): key is string => typeof key === "string")
    : [];
  const available = Boolean(inputMetrics?.available && inputMetrics.items.length);
  const items = available ? inputMetrics!.items : WORKBENCH_METRIC_DEFINITIONS;
  const visible = selectedKeys.length ? items.filter((metric) => selectedKeys.includes(metric.key)) : items;
  return (
    <div className="space-y-3">
      {!available && (
        <div className="rounded-md border bg-muted/30 px-3 py-2 text-caption text-muted-foreground">
          <span className="font-medium text-foreground">{t(($) => $.metric_unavailable)}</span>
          {inputMetrics?.message ? ` ${inputMetrics.message}` : ""}
        </div>
      )}
      <div className="grid auto-rows-min grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-3">
        {visible.map((metric) => (
          <MetricCard key={metric.key} metric={metric} />
        ))}
      </div>
    </div>
  );
}

function emptyBrief(): BriefPayload {
  return {
    run: {
      id: "",
      workspace_id: "",
      workbench_id: "",
      brief_date: "",
      timezone: "Asia/Shanghai",
      status: "failed",
      generated_at: null,
      enhanced_at: null,
    },
    projects: [],
    items: [],
    counts: { progress: 0, exception: 0, todo: 0, unread: 0 },
  };
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
