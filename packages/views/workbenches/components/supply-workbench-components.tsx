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
} from "@multica/core/api/schemas";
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
  RefreshCw,
  Star,
} from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { SegmentedToggle } from "../../common/segmented-toggle";
import { AppLink } from "../../navigation";
import { useT } from "../../i18n";

type WorkbenchIssue = NonNullable<WorkbenchDataResponse["sources"]["issues"]>["items"][number];
type WorkbenchProject = NonNullable<WorkbenchDataResponse["sources"]["projects"]>["items"][number];
type BriefPayload = NonNullable<WorkbenchDataResponse["sources"]["briefs"]>;

const CARD_CLASS = "rounded-lg border bg-background p-4";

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
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-body-sm">{value}</dd>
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

function TaskFollowButton({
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
        className={cn(issue.subscribed && "fill-current text-foreground [&_.icon-body]:fill-current")}
      />
    </Button>
  );
}

function ProjectFollowButton({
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
      <Star aria-hidden="true" className={cn(subscribed && "fill-current text-foreground [&_.icon-body]:fill-current")} />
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

function BriefReadButton({
  item,
  workbenchId,
}: {
  item: BriefItem;
  workbenchId: string;
}) {
  if (item.issue_id) {
    return <TaskReadButton issueId={item.issue_id} unread={item.unread} workbenchId={workbenchId} />;
  }
  return <NonTaskReadButton item={item} workbenchId={workbenchId} />;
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
      variant="outline"
      size="xs"
      disabled={setRead.isPending}
      onClick={() => setRead.mutate({ itemId: item.id, read: item.unread })}
    >
      {item.unread ? t(($) => $.mark_read) : t(($) => $.mark_unread)}
    </Button>
  );
}

function issueForItem(item: BriefItem, issues: WorkbenchIssue[]) {
  return item.issue_id ? issues.find((issue) => issue.id === item.issue_id) : undefined;
}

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
        "min-w-0 rounded-md border px-3 py-2.5 transition-colors",
        item.unread ? "border-surface-border bg-background" : "border-transparent bg-muted/35",
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <span
          className={cn(
            "mt-1 size-1.5 shrink-0 rounded-full",
            item.priority === "P0"
              ? "bg-destructive"
              : item.priority === "P1"
                ? "bg-amber-500"
                : "bg-muted-foreground/45",
          )}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex min-w-0 items-start gap-1">
            {issue ? (
              <AppLink
                href={p.issueDetail(issueRouteRef(issue))}
                className="min-w-0 flex-1 text-body-sm font-medium hover:underline"
              >
                {item.title}
              </AppLink>
            ) : (
              <p className="min-w-0 flex-1 text-body-sm font-medium">{item.title}</p>
            )}
            {showFollow && issue && (
              <TaskFollowButton issue={issue} workbenchId={workbenchId} />
            )}
          </div>
          <p className="line-clamp-2 text-caption text-muted-foreground">{item.summary}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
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
              className="font-medium text-foreground hover:underline"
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
                  <p className="text-body-sm">{item.impact}</p>
                </section>
              )}
              {item.next_step && (
                <section className="space-y-1">
                  <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.next_step)}</h3>
                  <p className="text-body-sm">{item.next_step}</p>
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

function useBriefDetail(
  brief: BriefPayload,
  issues: WorkbenchIssue[],
) {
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

const KIND_OPTIONS = ["all", "progress", "exception", "todo"] as const;
type KindOption = (typeof KIND_OPTIONS)[number];

export function SupplyBrief({
  brief,
  projects,
  issues,
  props,
}: {
  brief?: BriefPayload;
  projects: WorkbenchProject[];
  issues: WorkbenchIssue[];
  props?: Record<string, unknown>;
}) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const defaultKind = stringProp(props, "defaultKind", "all");
  const [kind, setKind] = useState<KindOption>(
    KIND_OPTIONS.includes(defaultKind as KindOption) ? (defaultKind as KindOption) : "all",
  );
  const showCounts = booleanProp(props, "showCounts", true);
  const detail = useBriefDetail(brief ?? emptyBrief(), issues);
  if (!brief) {
    return <div className={CARD_CLASS}>{t(($) => $.brief_unavailable)}</div>;
  }
  const filtered = kind === "all" ? brief.items : brief.items.filter((item) => item.kind === kind);
  const projectSubscription = new Map(projects.map((project) => [project.id, project.subscribed]));
  const projectRails = brief.projects;
  const globalItems = filtered.filter((item) => !item.project_id);
  return (
    <section className={cn(CARD_CLASS, "space-y-4")}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-heading-sm font-medium">{t(($) => $.brief)}</h2>
          {brief.run.generated_at && (
            <p className="mt-1 text-caption text-muted-foreground">
              {t(($) => $.brief_generated, { time: formatDate(brief.run.generated_at) })}
            </p>
          )}
        </div>
        {showCounts && (
          <div className="flex flex-wrap gap-2 text-caption text-muted-foreground">
            <span>{t(($) => $.progress)} {brief.counts.progress}</span>
            <span>{t(($) => $.exceptions)} {brief.counts.exception}</span>
            <span>{t(($) => $.todo)} {brief.counts.todo}</span>
            <span>{t(($) => $.unread)} {brief.counts.unread}</span>
          </div>
        )}
      </div>
      <SegmentedToggle
        value={kind}
        options={[
          ["all", t(($) => $.all)],
          ["progress", t(($) => $.progress)],
          ["exception", t(($) => $.exceptions)],
          ["todo", t(($) => $.todo)],
        ]}
        onChange={setKind}
      />
      {projectRails.length === 0 && globalItems.length === 0 && (
        <p className="rounded-md bg-muted/40 p-4 text-caption text-muted-foreground">
          {t(($) => $.brief_empty)}
        </p>
      )}
      <div className="space-y-3">
        {projectRails.map((project) => {
          const projectItems = filtered.filter((item) => item.project_id === project.project_id);
          return (
            <article key={project.id} className="overflow-hidden rounded-md border">
              <header className="flex items-center gap-2 border-b px-3 py-2">
                <AppLink href={p.projectDetail(project.project_id)} className="min-w-0 flex-1 truncate text-body-sm font-medium hover:underline">
                  {project.title}
                </AppLink>
                <ProjectFollowButton
                  projectId={project.project_id}
                  subscribed={projectSubscription.get(project.project_id) ?? false}
                  workbenchId={brief.run.workbench_id}
                />
              </header>
              <div className="grid gap-px bg-border md:grid-cols-2 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
                <div className="space-y-3 bg-background p-3">
                  <dl className="grid grid-cols-2 gap-3">
                    <LabelValue
                      label={t(($) => $.background)}
                      value={project.background || t(($) => $.background_not_configured)}
                    />
                    <LabelValue
                      label={t(($) => $.goal)}
                      value={project.goal || t(($) => $.goal_not_configured)}
                    />
                    <LabelValue
                      label={t(($) => $.members)}
                      value={project.members.length ? project.members.join(", ") : "—"}
                    />
                    <LabelValue
                      label={t(($) => $.achievement)}
                      value={project.achievement || "—"}
                    />
                  </dl>
                </div>
                <div className="space-y-2 bg-background p-3">
                  {projectItems.length ? (
                    projectItems.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        issues={issues}
                        workbenchId={brief.run.workbench_id}
                        onOpen={detail.openItem}
                      />
                    ))
                  ) : (
                    <p className="text-caption text-muted-foreground">{t(($) => $.no_items)}</p>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {globalItems.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.source)}</h3>
          {globalItems.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              issues={issues}
              workbenchId={brief.run.workbench_id}
              onOpen={detail.openItem}
            />
          ))}
        </div>
      )}
      {detail.sheet}
    </section>
  );
}

export function IssueTable({
  issues,
  workbenchId,
  props,
}: {
  issues: WorkbenchIssue[];
  workbenchId: string;
  props?: Record<string, unknown>;
}) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  const wsId = useCurrentWorkspace()?.id ?? "";
  const variant = stringProp(props, "variant", "default");
  const [filter, setFilter] = useState<"all" | "unread">(variant === "todo" ? "unread" : "all");
  const { data: unreadIds } = useIssueUnreadIds(wsId);
  const unreadSet = useMemo(() => new Set(unreadIds ?? []), [unreadIds]);
  const showDescription = booleanProp(props, "showDescription", variant === "todo");
  const showPriority = booleanProp(props, "showPriority", true);
  const showSourceTask = booleanProp(props, "showSourceTask", false);
  const showAssignee = booleanProp(props, "showAssignee", true);
  const showDueDate = booleanProp(props, "showDueDate", true);
  const rows = issues
    .filter((issue) => variant !== "todo" || issue.assigned_to_me || issue.status === "in_review")
    .filter((issue) => filter === "all" || unreadSet.has(issue.id) || (!unreadIds && issue.unread))
    .slice(0, 50);
  return (
    <section className={cn(CARD_CLASS, "space-y-3")}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="min-w-0 flex-1 text-caption font-medium text-muted-foreground">
          {variant === "todo" ? t(($) => $.todo) : t(($) => $.tasks)}
        </h3>
        <div className="w-48">
          <SegmentedToggle
            value={filter}
            options={[
              ["unread", t(($) => $.unread)],
              ["all", t(($) => $.all)],
            ]}
            onChange={setFilter}
          />
        </div>
      </div>
      <ul className="divide-y">
        {rows.map((issue) => {
          const unread = unreadIds ? unreadSet.has(issue.id) : issue.unread;
          return (
            <li key={issue.id} className={cn("py-2.5", !unread && "opacity-70")}>
              <div className="flex min-w-0 items-start gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-caption text-muted-foreground">{issue.identifier}</span>
                    <AppLink
                      href={p.issueDetail(issueRouteRef(issue))}
                      className="min-w-0 flex-1 truncate text-body-sm font-medium hover:underline"
                    >
                      {issue.title}
                    </AppLink>
                  </div>
                  {showDescription && issue.description && (
                    <p className="line-clamp-2 text-caption text-muted-foreground">{issue.description}</p>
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
                <TaskFollowButton issue={{ id: issue.id, subscribed: issue.subscribed }} workbenchId={workbenchId} />
              </div>
            </li>
          );
        })}
        {!rows.length && <li className="py-3 text-caption text-muted-foreground">{t(($) => $.no_tasks)}</li>}
      </ul>
    </section>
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
  brief,
  projects,
  issues,
  props,
}: {
  brief?: BriefPayload;
  projects: WorkbenchProject[];
  issues: WorkbenchIssue[];
  props?: Record<string, unknown>;
}) {
  const { t } = useT("workbench");
  const limit = numberProp(props, "limit", 20);
  const detail = useBriefDetail(brief ?? emptyBrief(), issues);
  if (!brief) return <div className={CARD_CLASS}>{t(($) => $.brief_unavailable)}</div>;
  const followedProjects = new Set(projects.filter((project) => project.subscribed).map((project) => project.id));
  const tasks = issues.filter((issue) => issue.subscribed && !["done", "cancelled"].includes(issue.status));
  const briefItems = brief.items.filter((item) =>
    item.unread ||
    item.content_version > 1 ||
    item.subscribed ||
    (item.project_id ? followedProjects.has(item.project_id) : false),
  );
  const total = tasks.length + briefItems.length;
  return (
    <section className={cn(CARD_CLASS, "space-y-3")}>
      <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.watchlist)}</h3>
      {!total && (
        <p className="text-caption text-muted-foreground">{t(($) => $.watchlist_empty)}</p>
      )}
      <div className="space-y-2">
        {tasks.slice(0, limit).map((issue) => (
          <div key={issue.id} className="rounded-md border px-3 py-2">
            <div className="flex min-w-0 items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-body-sm font-medium">{issue.title}</p>
                <p className="mt-0.5 text-caption text-muted-foreground">{issue.identifier}</p>
              </div>
              <TaskFollowButton issue={issue} workbenchId={brief.run.workbench_id} />
            </div>
          </div>
        ))}
        {briefItems.slice(0, Math.max(0, limit - tasks.length)).map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            issues={issues}
            workbenchId={brief.run.workbench_id}
            onOpen={detail.openItem}
            showFollow={false}
          />
        ))}
      </div>
      {detail.sheet}
    </section>
  );
}

export function SupplyExceptionList({
  brief,
  issues,
  props,
}: {
  brief?: BriefPayload;
  issues: WorkbenchIssue[];
  props?: Record<string, unknown>;
}) {
  const { t } = useT("workbench");
  const limit = numberProp(props, "limit", 20);
  const detail = useBriefDetail(brief ?? emptyBrief(), issues);
  if (!brief) return <div className={CARD_CLASS}>{t(($) => $.brief_unavailable)}</div>;
  const items = brief.items.filter((item) => item.kind === "exception").slice(0, limit);
  return (
    <section className={cn(CARD_CLASS, "space-y-3")}>
      <div className="flex items-center gap-2">
        <AlertTriangle aria-hidden="true" className="size-4 text-muted-foreground" />
        <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.supply_exceptions)}</h3>
        <span className="ml-auto text-caption text-muted-foreground">{items.length}</span>
      </div>
      <div className="space-y-2">
        {items.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            issues={issues}
            workbenchId={brief.run.workbench_id}
            onOpen={detail.openItem}
            showFollow={false}
          />
        ))}
        {!items.length && <p className="text-caption text-muted-foreground">{t(($) => $.no_exceptions)}</p>}
      </div>
      {detail.sheet}
    </section>
  );
}

export function MetricGrid({
  metrics,
  props,
}: {
  metrics?: NonNullable<WorkbenchDataResponse["sources"]["metrics"]>;
  props?: Record<string, unknown>;
}) {
  const { t } = useT("workbench");
  const selectedKeys = Array.isArray(props?.metricKeys)
    ? props.metricKeys.filter((key): key is string => typeof key === "string")
    : [];
  if (!metrics?.available || !metrics.items.length) {
    return (
      <section className={cn(CARD_CLASS, "flex items-center gap-3")}>
        <RefreshCw aria-hidden="true" className="size-4 text-muted-foreground" />
        <div>
          <h3 className="text-body-sm font-medium">{t(($) => $.metric_unavailable)}</h3>
          {metrics?.message && <p className="mt-1 text-caption text-muted-foreground">{metrics.message}</p>}
        </div>
      </section>
    );
  }
  return (
    <div className="grid auto-rows-min grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
      {metrics.items
        .filter((metric) => !selectedKeys.length || selectedKeys.includes(metric.key))
        .map((metric) => (
          <section key={metric.key} className={CARD_CLASS}>
            <p className="text-caption text-muted-foreground">{metric.label}</p>
            <p className="mt-1 text-heading-lg font-semibold">
              {metric.value ?? "—"}{metric.unit}
            </p>
            <div className="mt-2 space-y-0.5 text-caption text-muted-foreground">
              {metric.target != null && <p>{t(($) => $.target)} {metric.target}{metric.unit}</p>}
              {metric.trend && <p>{metric.trend}</p>}
              <p>{t(($) => $.metric_freshness)} {metric.freshness || "—"}</p>
            </div>
          </section>
        ))}
    </div>
  );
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
