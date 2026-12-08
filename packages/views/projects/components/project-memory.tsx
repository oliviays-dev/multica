"use client";

// Memory tab (docs/design/project-memory-markdown.md, M1/M2): the decision
// ledger with its evidence timeline, plus the pure-Markdown project memory
// doc. Decision CRUD/state machine came from P1 + decision-thread.md.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, History, Loader2, Pencil, Plus, ScrollText, Sparkles } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import { cn } from "@multica/ui/lib/utils";
import type { Doc, ProjectDecision } from "@multica/core/types";
import { api } from "@multica/core/api";
import {
  projectDecisionThreadOptions,
  projectDecisionsOptions,
  projectKeys,
  projectMemoryDocOptions,
  projectTimelineOptions,
} from "@multica/core/projects/queries";
import { docVersionOptions, docVersionsOptions, useUpdateDoc } from "@multica/core/docs";
import { useWorkspaceId } from "@multica/core/hooks";
import { useActorName } from "@multica/core/workspace/hooks";
import { useAuthStore } from "@multica/core/auth";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@multica/ui/components/ui/dialog";
import { useT } from "../../i18n";
import { ActorAvatar } from "../../common/actor-avatar";
import { ReadonlyContent, ContentEditor } from "../../editor";
type MemorySubTab = "decisions" | "doc";

/**
 * The memory tab: the decision ledger (with its evidence timeline) and the
 * pure-Markdown project memory doc (project-memory-markdown.md M1/M2).
 */
export function ProjectMemoryPage({ projectId }: { projectId: string }) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  const [subTab, setSubTab] = useState<MemorySubTab>("doc");
  const [statusFilter, setStatusFilter] = useState("");
  const decisions = useQuery(projectDecisionsOptions(wsId, projectId, statusFilter || undefined));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className={cn("flex items-center gap-1 border-b px-[var(--page-padding-x,var(--space-md,1rem))] pt-1")}>
        <SubTabButton active={subTab === "doc"} onClick={() => setSubTab("doc")}>
          {t(($) => $.memory.tab_memory_doc)}
        </SubTabButton>
        <SubTabButton active={subTab === "decisions"} onClick={() => setSubTab("decisions")}>
          {t(($) => $.memory.tab_decisions)}
          {decisions.data ? <span className="tabular-nums text-muted-foreground">{decisions.data.counts.total}</span> : null}
        </SubTabButton>
      </div>
      {subTab === "decisions" ? <DecisionsPanel projectId={projectId} statusFilter={statusFilter} onFilterChange={setStatusFilter} /> : null}
      {subTab === "doc" ? <ProjectMemoryDocPanel projectId={projectId} /> : null}
    </div>
  );
}

function SubTabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className={cn("border-b-2 px-3 py-2 text-caption", active ? "border-foreground font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

function DecisionsPanel({ projectId, statusFilter, onFilterChange }: { projectId: string; onFilterChange: (s: string) => void; statusFilter: string }) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const decisions = useQuery(projectDecisionsOptions(wsId, projectId, statusFilter || undefined));

  return (
    <div className="flex flex-col gap-3 px-[var(--page-padding-x,var(--space-md,1rem))] py-4">
      <div className="flex items-center gap-2">
        <Button type="button" variant={showTimeline ? "default" : "outline"} size="sm"
          onClick={() => setShowTimeline(!showTimeline)}>
          <History className="size-4" />{t(($) => $.memory.tab_timeline)}
        </Button>
        {!showTimeline ? (<>
          {[
            { value: "", label: t(($) => $.memory.filter_all) },
            { value: "proposed", label: t(($) => $.memory.status_proposed) },
            { value: "accepted", label: t(($) => $.memory.status_accepted) },
            { value: "rejected", label: t(($) => $.memory.status_rejected) },
            { value: "superseded", label: t(($) => $.memory.status_superseded) },
          ].map((f) => (
            <button key={f.value} type="button" onClick={() => onFilterChange(f.value)}
              className={cn("rounded-md border px-3 py-1 text-caption", statusFilter === f.value ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
              {f.label}
            </button>
          ))}
          <div className="flex-1" />
          <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />{t(($) => $.memory.new_decision)}
          </Button>
        </>) : null}
      </div>
      {showTimeline ? (
        <TimelinePanel projectId={projectId} />
      ) : (
        decisions.isPending ? (
        <div role="status" className="flex justify-center py-10"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : (decisions.data?.decisions.length ?? 0) === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <ScrollText className="mx-auto mb-2 size-6 text-muted-foreground" />
          <p className="text-body font-medium">{t(($) => $.memory.empty_decisions_title)}</p>
          <p className="mt-1 text-caption text-muted-foreground">{t(($) => $.memory.empty_decisions_description)}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          {decisions.data!.decisions.map((decision) => (
            <DecisionRow key={decision.id} decision={decision} expanded={expanded === decision.id}
              onToggle={() => setExpanded(expanded === decision.id ? null : decision.id)} projectId={projectId} />
          ))}
        </div>
      ))}

      <CreateDecisionDialog projectId={projectId} open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

function decisionStatusBadgeClass(status: ProjectDecision["status"]): string {
  switch (status) {
    case "accepted": return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-400";
    case "rejected": return "border-border bg-muted text-muted-foreground";
    case "superseded": return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-400";
    default: return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-400";
  }
}

function DecisionRow({ decision, expanded, onToggle, projectId }: { decision: ProjectDecision; expanded: boolean; onToggle: () => void; projectId: string }) {
  const { t } = useT("projects");
  const { getActorName } = useActorName();
  const drafterName = decision.drafted_by_type === "agent"
    ? t(($) => $.memory.drafted_by_agent_short)
    : getActorName("member", decision.drafted_by_id);
  // The last editor may be a person correcting a record or an agent that
  // refreshed it — the audit pair always names which.
  const updaterName = decision.updated_by_type === "agent"
    ? t(($) => $.memory.drafted_by_agent_short)
    : decision.updated_by_id ? getActorName("member", decision.updated_by_id) : "";
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries();
  };
  const decide = useMutation({
    mutationFn: (input: { action: "accept" | "reject" | "supersede"; body?: { reason?: string; successor_id?: string } }) =>
      api.decideProjectDecision(projectId, decision.id, input.action, input.body),
    onSuccess: invalidate,
  });
  const statusLabel = { proposed: t(($) => $.memory.status_proposed), accepted: t(($) => $.memory.status_accepted), rejected: t(($) => $.memory.status_rejected), superseded: t(($) => $.memory.status_superseded) }[decision.status];

  return (
    <div className={cn("flex items-start gap-3 px-4 py-3", expanded && "bg-muted/40")}>
      <button type="button" onClick={onToggle} aria-label={decision.title}
        className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground" aria-expanded={expanded}>
        {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-caption text-muted-foreground tabular-nums">DEC-{String(decision.number).padStart(3, "0")}</span>
          <span className="text-body font-medium">{decision.title}</span>
          <span className={cn("rounded-full border px-2 py-0.5 text-caption", decisionStatusBadgeClass(decision.status))}>{statusLabel}</span>
          {decision.status === "proposed" && decision.drafted_by_type === "agent" ? (
            <span className="text-caption text-blue-600">{t(($) => $.memory.drafted_by_agent)}</span>
          ) : null}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
          <ActorAvatar actorType={decision.drafted_by_type as "member" | "agent"} actorId={decision.drafted_by_id} size="xs" />
          <span>{drafterName}</span>
          <span>·</span>
          <span>{decision.decided_at ? decision.decided_at.slice(0, 10) : decision.created_at.slice(0, 10)}</span>
          {decision.status === "superseded" && decision.superseded_by ? (
            <span className="text-blue-600">· {t(($) => $.memory.superseded_label)}</span>
          ) : null}
          {decision.reject_reason ? <span>· {t(($) => $.memory.reject_reason_label)}: {decision.reject_reason}</span> : null}
        </div>
        {expanded ? (
          <div className="mt-3 space-y-2 rounded-lg border bg-background p-3">
            <DetailRow label={t(($) => $.memory.field_context)}>{decision.context}</DetailRow>
            {Array.isArray(decision.options) && decision.options.length > 0 ? (
              <DetailRow label={t(($) => $.memory.field_options)}>
                {(decision.options as Array<{ name?: string; tradeoff?: string }>).map((o, i) => (
                  <div key={i} className="text-body">{o?.name ?? "—"}{o?.tradeoff ? ` — ${o.tradeoff}` : ""}</div>
                ))}
              </DetailRow>
            ) : null}
            {decision.consensus_scope ? <DetailRow label={t(($) => $.memory.field_scope)}>{decision.consensus_scope}</DetailRow> : null}
            <DetailRow label={t(($) => $.memory.field_decision)}>{decision.decision}</DetailRow>
            {decision.consequences ? <DetailRow label={t(($) => $.memory.field_consequences)}>{decision.consequences}</DetailRow> : null}
            {decision.status === "superseded" ? (
              <DetailRow label={t(($) => $.memory.field_voided)}>
                {decision.superseded_at ? decision.superseded_at.slice(0, 10) : ""}
                {decision.supersede_reason ? ` · ${decision.supersede_reason}` : ""}
                {!decision.supersede_reason ? t(($) => $.memory.not_filled) : ""}
              </DetailRow>
            ) : null}
            <DetailRow label={t(($) => $.memory.field_last_update)}>
              <span className="inline-flex items-center gap-1.5">
                {decision.updated_by_id ? (
                  <>
                    <ActorAvatar actorType={(decision.updated_by_type as "member" | "agent") ?? "member"} actorId={decision.updated_by_id} size="xs" />
                    <span>{updaterName}</span>
                  </>
                ) : (
                  <span>{t(($) => $.memory.not_filled)}</span>
                )}
                <span>· {decision.updated_at.slice(0, 16).replace("T", " ")}</span>
              </span>
            </DetailRow>
          </div>
        ) : null}
        {expanded ? <DecisionThread projectId={projectId} decision={decision} /> : null}
        {expanded && decision.can_decide ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {decision.status === "proposed" ? (
              <>
                <AcceptButton projectId={projectId} decision={decision} onDone={invalidate} />
                <Button size="sm" variant="outline" disabled={decide.isPending}
                  onClick={() => decide.mutate({ action: "reject", body: { reason: "" } })}>{t(($) => $.memory.reject)}</Button>
              </>
            ) : null}
            {decision.status === "accepted" ? <SupersedeButton projectId={projectId} decision={decision} onDone={invalidate} /> : null}
            <EditDecisionButton projectId={projectId} decision={decision} onDone={invalidate} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Accept with a soft nudge: an empty consensus scope is allowed but questioned once. */
function AcceptButton({ projectId, decision, onDone }: { projectId: string; decision: ProjectDecision; onDone: () => void }) {
  const { t } = useT("projects");
  const qc = useQueryClient();
  const [nudge, setNudge] = useState(false);
  const accept = useMutation({
    mutationFn: () => api.decideProjectDecision(projectId, decision.id, "accept"),
    onSuccess: () => { void qc.invalidateQueries(); onDone(); },
  });
  const hasScope = !!decision.consensus_scope?.trim();
  return (
    <div className="flex items-center gap-2">
      {nudge && !hasScope ? (
        <span className="text-caption text-amber-600">{t(($) => $.memory.scope_nudge)}</span>
      ) : null}
      <Button size="sm" variant="outline" className="border-emerald-300 text-emerald-700" disabled={accept.isPending}
        onClick={() => {
          // First click on a scope-less accept questions it; the second
          // click (any state) goes through — soft prompt, not a wall.
          if (!nudge && !hasScope) { setNudge(true); return; }
          accept.mutate();
        }}>
        {accept.isPending ? <Loader2 className="size-4 animate-spin" /> : null}{t(($) => $.memory.accept)}
      </Button>
    </div>
  );
}

/** Supersede requires the successor (already accepted) and the change reason. */
function SupersedeButton({ projectId, decision, onDone }: { projectId: string; decision: ProjectDecision; onDone: () => void }) {
  const { t } = useT("projects");
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [successorId, setSuccessorId] = useState("");
  const [reason, setReason] = useState("");
  const decisions = useQuery(projectDecisionsOptions(useWorkspaceId(), projectId));
  const successors = (decisions.data?.decisions ?? []).filter(
    (d) => d.id !== decision.id && d.status === "accepted",
  );
  const supersede = useMutation({
    mutationFn: () => api.decideProjectDecision(projectId, decision.id, "supersede", {
      successor_id: successorId, change_reason: reason.trim(),
    }),
    onSuccess: () => { void qc.invalidateQueries(); setOpen(false); setSuccessorId(""); setReason(""); onDone(); },
  });
  const valid = successorId && reason.trim();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline">{t(($) => $.memory.supersede_action)}</Button>} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(($) => $.memory.supersede_title, { number: decision.number })}</DialogTitle>
          <DialogDescription>{t(($) => $.memory.supersede_description)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-caption font-medium text-muted-foreground">{t(($) => $.memory.form_successor)}</span>
            <select value={successorId} onChange={(e) => setSuccessorId(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50">
              <option value="">{t(($) => $.memory.form_successor_placeholder)}</option>
              {successors.map((d) => (
                <option key={d.id} value={d.id}>DEC-{String(d.number).padStart(3, "0")} {d.title}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-caption font-medium text-muted-foreground">{t(($) => $.memory.form_change_reason)}</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500}
              placeholder={t(($) => $.memory.form_change_reason_placeholder)}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </label>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t(($) => $.memory.cancel)}</Button>
          <Button type="button" disabled={!valid || supersede.isPending} onClick={() => supersede.mutate()}>
            {supersede.isPending ? <Loader2 className="size-4 animate-spin" /> : null}{t(($) => $.memory.supersede_confirm)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_1fr] gap-3 border-b border-dashed pb-2 last:border-b-0 last:pb-0">
      <div className="text-caption text-muted-foreground">{label}</div>
      <div className="min-w-0 text-body">{children}</div>
    </div>
  );
}

function CreateDecisionDialog({ projectId, open, onOpenChange }: { projectId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useT("projects");
  const qc = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [decision, setDecision] = useState("");
  const [consequences, setConsequences] = useState("");
  const [consensusScope, setConsensusScope] = useState("");
  const [accepted, setAccepted] = useState(false);
  const create = useMutation({
    mutationFn: () => api.createProjectDecision(projectId, {
      title, context, decision, consequences: consequences || undefined,
      consensus_scope: consensusScope || undefined, accepted,
    }),
    onSuccess: () => {
      void qc.invalidateQueries();
      setTitle(""); setContext(""); setDecision(""); setConsequences(""); setConsensusScope(""); setAccepted(false);
      onOpenChange(false);
    },
  });
  const valid = title.trim() && context.trim() && decision.trim();
  // A human author may file a decision they already made as accepted; the
  // id ties the record to them server-side.
  void userId;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<button type="button" className="hidden" aria-hidden="true" tabIndex={-1} />} />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(($) => $.memory.new_decision)}</DialogTitle>
          <DialogDescription>{t(($) => $.memory.new_decision_description)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label={t(($) => $.memory.form_title)}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300}
              className="w-full rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_context)}>
            <textarea value={context} onChange={(e) => setContext(e.target.value)} rows={2}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_decision)}>
            <textarea value={decision} onChange={(e) => setDecision(e.target.value)} rows={2}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_scope)}>
            <input value={consensusScope} onChange={(e) => setConsensusScope(e.target.value)}
              placeholder={t(($) => $.memory.form_scope_placeholder)}
              className="w-full rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_consequences)}>
            <textarea value={consequences} onChange={(e) => setConsequences(e.target.value)} rows={2}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <label className="flex items-center gap-2 text-caption text-muted-foreground">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="size-4 accent-foreground" />
            {t(($) => $.memory.form_accepted_hint)}
          </label>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t(($) => $.memory.cancel)}</Button>
          <Button type="button" disabled={!valid || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? <Loader2 className="size-4 animate-spin" /> : null}{t(($) => $.memory.save_decision)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-caption font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

function TimelinePanel({ projectId }: { projectId: string }) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const timeline = useQuery(projectTimelineOptions(wsId, projectId, cursor));
  const actionLabel = (action: string): string => {
    const known: Record<string, string> = {
      decision_proposed: t(($) => $.memory.action_decision_proposed),
      decision_accepted: t(($) => $.memory.action_decision_accepted),
      decision_rejected: t(($) => $.memory.action_decision_rejected),
      decision_superseded: t(($) => $.memory.action_decision_superseded),
    };
    return known[action] ?? action;
  };

  return (
    <div className="px-[var(--page-padding-x,var(--space-md,1rem))] py-4">
      {timeline.isPending ? (
        <div role="status" className="flex justify-center py-10"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : (timeline.data?.events.length ?? 0) === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <History className="mx-auto mb-2 size-6 text-muted-foreground" />
          <p className="text-caption text-muted-foreground">{t(($) => $.memory.empty_timeline)}</p>
        </div>
      ) : (
        <div className="space-y-0 overflow-hidden rounded-lg border">
          {timeline.data!.events.map((event, index) => (
            <div key={event.id} className={cn("flex items-center gap-3 px-4 py-2.5", index > 0 && "border-t")}>
              <ActorAvatar actorType={(event.actor_type as "member" | "agent") ?? "member"} actorId={event.actor_id ?? ""} size="xs" />
              <span className="text-body">{actionLabel(event.action)}</span>
              <span className="flex-1 truncate text-caption text-faint-foreground">{event.created_at.slice(0, 16).replace("T", " ")}</span>
            </div>
          ))}
        </div>
      )}
      {timeline.data?.has_more ? (
        <div className="mt-3 text-center">
          <Button variant="outline" size="sm" disabled={timeline.isFetching}
            onClick={() => setCursor(timeline.data!.next_cursor)}>{t(($) => $.memory.load_more)}</Button>
        </div>
      ) : null}
    </div>
  );
}

/** The supersede lineage, rendered as a vertical thread under the ADR block. */
function DecisionThread({ projectId, decision }: { projectId: string; decision: ProjectDecision }) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  const thread = useQuery(projectDecisionThreadOptions(wsId, projectId, decision.id));
  if (thread.isPending || thread.isError || (thread.data?.thread.length ?? 0) < 2) return null;
  const nodes = thread.data!.thread;
  const latestAcceptedId = [...nodes].reverse().find((n) => n.status === "accepted")?.id;
  return (
    <div className="mt-3 rounded-lg border bg-muted/30 p-3">
      <p className="mb-2 text-caption font-medium text-muted-foreground">{t(($) => $.memory.thread_title)}</p>
      <div className="space-y-0">
        {nodes.map((node, i) => {
          const isEntry = node.id === decision.id;
          const isLatest = node.id === latestAcceptedId;
          const isVoided = node.status === "superseded";
          const voidedInto = isVoided ? nodes[i + 1] : null;
          return (
            <div key={node.id}>
              <div className={cn("flex items-start gap-2", isEntry && "rounded-md bg-accent/50 p-2 -mx-2")}>
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", isVoided ? "bg-muted-foreground/40" : "bg-emerald-500")} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption">
                    <span className="tabular-nums text-muted-foreground">DEC-{String(node.number).padStart(3, "0")}</span>
                    <span className="truncate font-medium text-foreground">{node.title}</span>
                    <span className={isVoided ? "text-muted-foreground" : "text-emerald-600"}>
                      {isVoided ? t(($) => $.memory.status_superseded) : isLatest ? t(($) => $.memory.thread_latest) : t(($) => $.memory.status_accepted)}
                    </span>
                    {isEntry ? <span className="rounded-sm bg-foreground px-1.5 text-[11px] text-background">{t(($) => $.memory.thread_entry)}</span> : null}
                  </div>
                  <div className="mt-0.5 text-caption text-muted-foreground">
                    <span>{node.decided_at ? node.decided_at.slice(0, 10) : node.created_at.slice(0, 10)}</span>
                    {node.decision ? <span> · {t(($) => $.memory.field_decision)}: {node.decision}</span> : null}
                    {node.consensus_scope ? <span> · {t(($) => $.memory.field_scope)}: {node.consensus_scope}</span> : null}
                  </div>
                </div>
              </div>
              {voidedInto ? (
                <div className="ml-[5px] border-l-2 border-dashed border-border py-1.5 pl-4 text-caption text-muted-foreground">
                  ↓ {voidedInto.superseded_at ? voidedInto.superseded_at.slice(0, 10) : ""}
                  {voidedInto.supersede_reason ? ` ${t(($) => $.memory.thread_void_reason)}：${voidedInto.supersede_reason}` : ""}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Human correction of an existing record: prefilled, PATCHes the content. */
function EditDecisionButton({ projectId, decision, onDone }: { projectId: string; decision: ProjectDecision; onDone: () => void }) {
  const { t } = useT("projects");
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(decision.title);
  const [context, setContext] = useState(decision.context);
  const [decisionText, setDecisionText] = useState(decision.decision);
  const [consequences, setConsequences] = useState(decision.consequences ?? "");
  const [consensusScope, setConsensusScope] = useState(decision.consensus_scope ?? "");
  const save = useMutation({
    mutationFn: () => api.updateProjectDecision(projectId, decision.id, {
      title: title.trim(), context: context.trim(), decision: decisionText.trim(),
      consequences: consequences || undefined, consensus_scope: consensusScope || undefined,
    }),
    onSuccess: () => { void qc.invalidateQueries(); setOpen(false); onDone(); },
  });
  const dirty = title !== decision.title || context !== decision.context
    || decisionText !== decision.decision || consequences !== (decision.consequences ?? "")
    || consensusScope !== (decision.consensus_scope ?? "");
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setTitle(decision.title); setContext(decision.context); setDecisionText(decision.decision); setConsequences(decision.consequences ?? ""); setConsensusScope(decision.consensus_scope ?? ""); } }}>
      <DialogTrigger render={<Button size="sm" variant="ghost"><Pencil className="size-3.5" />{t(($) => $.memory.edit_action)}</Button>} />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(($) => $.memory.edit_title, { number: decision.number })}</DialogTitle>
          <DialogDescription>{t(($) => $.memory.edit_description)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label={t(($) => $.memory.form_title)}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300}
              className="w-full rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_context)}>
            <textarea value={context} onChange={(e) => setContext(e.target.value)} rows={2}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_decision)}>
            <textarea value={decisionText} onChange={(e) => setDecisionText(e.target.value)} rows={2}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_consequences)}>
            <textarea value={consequences} onChange={(e) => setConsequences(e.target.value)} rows={2}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
          <Field label={t(($) => $.memory.field_scope)}>
            <input value={consensusScope} onChange={(e) => setConsensusScope(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-body outline-none focus:ring-2 focus:ring-ring/50" />
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t(($) => $.memory.cancel)}</Button>
          <Button type="button" disabled={!dirty || !title.trim() || !context.trim() || !decisionText.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 className="size-4 animate-spin" /> : null}{t(($) => $.memory.save_correction)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The distilled project overview card (MemoryAgent output). A human ✎ edit
 * pauses automatic distillation; ↻ is the explicit recovery path.
 */

// ---------------------------------------------------------------------------
// 项目记忆：每项目一篇纯 Markdown doc（复用 doc 存储/版本/编辑器）
// ---------------------------------------------------------------------------

const MEMORY_SKELETON = `# 项目记忆

## 项目背景
（这个项目是什么、为谁做、成功标准）

## 现状
（当前进展到哪、正在做什么、卡在哪）

## 约定与偏好
（团队/干系人的工作方式、术语、沟通习惯）

## 关键结论与原因
（重要判断及其依据；与「关键决策」条目互相引用，如：见 DEC-004）
`;

type DocPanelView = "read" | "edit" | "history";

/** 项目记忆面板：只读渲染 → 编辑（复用 doc 编辑器）→ 版本历史（回看/恢复）。 */
function ProjectMemoryDocPanel({ projectId }: { projectId: string }) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  const qc = useQueryClient();
  const update = useUpdateDoc();
  const doc = useQuery(projectMemoryDocOptions(wsId, projectId));
  const memoryDoc: Doc | null = doc.data ?? null;
  const [view, setView] = useState<DocPanelView>("read");
  const [draft, setDraft] = useState("");
  const create = useMutation({
    mutationFn: () => api.createProjectMemory(projectId),
    onSuccess: (created) => {
      qc.setQueryData(projectMemoryDocOptions(wsId, projectId).queryKey, created);
      setDraft(created.content);
      setView("edit");
    },
  });
  const distill = useMutation({
    mutationFn: () => api.distillProjectMemory(projectId),
    onSuccess: async (result) => {
      // Editing stays editable: the generated text becomes the review draft,
      // while a no-op preserves whatever the user had already typed.
      if (result.updated && result.content) setDraft(result.content);
      if (result.updated) {
        await qc.invalidateQueries({ queryKey: projectKeys.detail(wsId, projectId) });
      }
    },
  });
  const memoryUpToDate = distill.isSuccess && !distill.data.updated;
  const manualMemoryProtected = memoryDoc !== null && (memoryDoc.createdByType === "member" || memoryDoc.updatedByType === "member" || (distill.isSuccess && distill.data.protected));

  if (doc.isPending) {
    return <div role="status" className="flex justify-center py-10"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  }
  if (doc.isError && !(doc.error instanceof Error && doc.error.message === "")) {
    // Non-404 failures surface; 404 flows into the empty state below.
    if (!(doc.error instanceof Object && "status" in doc.error && (doc.error as { status?: number }).status === 404)) {
      return <div role="alert" className="p-6 text-caption text-destructive">{String(doc.error)}</div>;
    }
  }

  // —— 空态：骨架预览 + 开始编写 ——
  if (!memoryDoc) {
    return (
      <div className="flex flex-col gap-4 px-[var(--page-padding-x,var(--space-md,1rem))] py-4">
        <div className="rounded-lg border border-dashed p-6">
          <div className="mb-3 flex items-center gap-2 text-caption text-muted-foreground">
            <ScrollText className="size-4" />{t(($) => $.memory.skeleton_note)}
          </div>
          <ReadonlyContent content={MEMORY_SKELETON} className="opacity-60" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={create.isPending || distill.isPending} onClick={() => create.mutate()}>
            {create.isPending ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
            {t(($) => $.memory.start_writing)}
          </Button>
          <Button variant="outline" disabled={create.isPending || distill.isPending} onClick={() => distill.mutate()}>
            {distill.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {t(($) => $.memory.ai_create_memory)}
          </Button>
        </div>
        {distill.isError ? <p role="alert" className="text-caption text-destructive">{distill.error.message}</p> : null}
        {memoryUpToDate ? <p role="status" aria-live="polite" className="text-caption text-muted-foreground">{t(($) => $.memory.memory_up_to_date)}</p> : null}
        {manualMemoryProtected ? <p className="text-caption text-muted-foreground">{t(($) => $.memory.manual_memory_protected)}</p> : null}
      </div>
    );
  }

  // —— 编辑模式：复用 doc solo 编辑器 ——
  if (view === "edit") {
    return (
      <div className="flex flex-col gap-3 px-[var(--page-padding-x,var(--space-md,1rem))] py-4">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={distill.isPending} onClick={() => distill.mutate()}>
            {distill.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {t(($) => $.memory.ai_update_memory)}
          </Button>
        </div>
        <ContentEditor
          value={draft}
          onUpdate={(content) => setDraft(content)}
          debounceMs={0}
          flushPendingOnUnmount
          className="min-h-80"
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => { setView("read"); setDraft(""); }}>{t(($) => $.memory.cancel)}</Button>
          <Button size="sm" disabled={savePending(update) || draft === memoryDoc.content}
            onClick={async () => {
              const saved = await update.mutateAsync({ id: memoryDoc.id, baseRevision: memoryDoc.revision, content: draft });
              syncMemoryDocCache(qc, wsId, projectId, saved);
              setView("read");
            }}>
            {update.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t(($) => $.memory.save_correction)}
          </Button>
        </div>
      {manualMemoryProtected ? <p className="text-caption text-muted-foreground">{t(($) => $.memory.manual_memory_protected)}</p> : null}
        {distill.isError ? <p role="alert" className="text-caption text-destructive">{distill.error.message}</p> : null}
        {memoryUpToDate ? <p role="status" aria-live="polite" className="text-caption text-muted-foreground">{t(($) => $.memory.memory_up_to_date)}</p> : null}
      </div>
    );
  }

  // —— 历史版本模式：列表 + 回看 + 恢复 ——
  if (view === "history") {
    return <MemoryHistoryView projectId={projectId} memoryDoc={memoryDoc} onBack={() => setView("read")} update={update} onSaved={(saved) => syncMemoryDocCache(qc, wsId, projectId, saved)} />;
  }

  // —— 只读视图 ——
  return (
    <div className="flex flex-col gap-3 px-[var(--page-padding-x,var(--space-md,1rem))] py-4">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={distill.isPending} onClick={() => distill.mutate()}>
          {distill.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {t(($) => $.memory.ai_update_memory)}
        </Button>
        <Button variant="outline" size="sm" onClick={() => { setDraft(memoryDoc.content); setView("edit"); }}>
          <Pencil className="size-4" />{t(($) => $.memory.edit_action)}
        </Button>
        <Button variant="outline" size="sm" onClick={() => { setView("history"); }}>
          <History className="size-4" />{t(($) => $.memory.history)}
        </Button>
      </div>
      <div className="rounded-lg border p-4">
        <ReadonlyContent content={memoryDoc.content} />
      </div>
      <p className="text-caption text-muted-foreground">
        {t(($) => $.memory.updated_line, {
          time: memoryDoc.updatedAt.slice(0, 16).replace("T", " "),
          revision: memoryDoc.revision,
        })}
      </p>
      {manualMemoryProtected ? <p className="text-caption text-muted-foreground">{t(($) => $.memory.manual_memory_protected)}</p> : null}
      {distill.isError ? <p role="alert" className="text-caption text-destructive">{distill.error.message}</p> : null}
      {memoryUpToDate ? <p role="status" aria-live="polite" className="text-caption text-muted-foreground">{t(($) => $.memory.memory_up_to_date)}</p> : null}
    </div>
  );
}

function savePending(update: { isPending: boolean }) { return update.isPending; }

/** The memory panel reads a project-scoped query, which useUpdateDoc's
 *  docs-scoped cache updates do not cover; keep it in sync from the mutation
 *  result so a save/restore is visible without a remount. */
function syncMemoryDocCache(qc: QueryClient, wsId: string, projectId: string, saved: Doc) {
  qc.setQueryData(projectMemoryDocOptions(wsId, projectId).queryKey, saved);
}

/** 版本历史：列表 + 选中版本渲染 + 一键恢复（useUpdateDoc action=restore）。 */
function MemoryHistoryView({ projectId, memoryDoc, onBack, update, onSaved }: {
  projectId: string;
  memoryDoc: Doc;
  onBack: () => void;
  update: ReturnType<typeof useUpdateDoc>;
  onSaved: (saved: Doc) => void;
}) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  void projectId;
  const versions = useQuery(docVersionsOptions(wsId, memoryDoc.id));
  const [number, setNumber] = useState<number | null>(null);
  const selected = number ?? versions.data?.[0]?.number ?? null;
  const version = useQuery({
    ...docVersionOptions(wsId, memoryDoc.id, selected ?? 0),
    enabled: !!selected,
  });
  const restore = async () => {
    if (!selected) return;
    const saved = await update.mutateAsync({
      id: memoryDoc.id,
      baseRevision: memoryDoc.revision,
      action: "restore",
      actionRef: selected,
    });
    onSaved(saved);
    onBack();
  };
  return (
    <div className="flex flex-col gap-3 px-[var(--page-padding-x,var(--space-md,1rem))] py-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>{t(($) => $.memory.back_current)}</Button>
      </div>
      {versions.isPending ? (
        <div role="status" className="flex justify-center py-10"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          {versions.data!.map((v) => (
            <button key={v.number} type="button"
              className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left text-caption", selected === v.number ? "bg-muted/60" : "hover:bg-surface-hover")}
              onClick={() => setNumber(v.number)}>
              <span className="tabular-nums font-medium text-foreground">#{v.number}</span>
              <span className="text-muted-foreground">{v.authorType === "agent" ? t(($) => $.memory.drafted_by_agent_short) : ""}</span>
              <span className="ml-auto text-muted-foreground">{v.createdAt.slice(0, 16).replace("T", " ")}</span>
            </button>
          ))}
        </div>
      )}
      {selected ? (
        <div className="rounded-lg border p-4">
          <ReadonlyContent content={version.data?.content ?? ""} />
          <div className="mt-3 flex justify-end">
            <Button size="sm" disabled={update.isPending} onClick={() => void restore()}>
              {update.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t(($) => $.memory.restore)}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
