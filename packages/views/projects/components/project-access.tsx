"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bot, Globe, Lock, Shield, UserPlus, X } from "@multica/ui/icons";
import type { Agent, MemberWithUser, Project, ProjectAgentMember, ProjectEligibleAgent, ProjectVisibility } from "@multica/core/types";
import { useAuthStore } from "@multica/core/auth";
import { useWorkspaceId } from "@multica/core/hooks";
import { memberListOptions } from "@multica/core/workspace/queries";
import { projectAgentMembersOptions, projectMembersOptions } from "@multica/core/projects/queries";
import { canManageProjectAccess, useProjectAccessMutation, useProjectAgentAccessMutation } from "@multica/core/projects/access";
import { usePaidFeatureAccess } from "@multica/core/billing";
import { Button } from "@multica/ui/components/ui/button";
import { Spinner } from "@multica/ui/components/ui/spinner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@multica/ui/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@multica/ui/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@multica/ui/components/ui/command";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@multica/ui/components/ui/alert-dialog";
import { ActorAvatar } from "../../common/actor-avatar";
import { PillButton } from "../../common/pill-button";
import { PaidFeatureNotice, usePaidFeatureErrorMessage } from "../../billing";
import { useLocale, useT } from "../../i18n";

const EMPTY_IDS: string[] = [];

function AccessFields({ visibility, onVisibilityChange, members, selected, leadId, managerId, userId, disabled, canChangeScope, canUsePrivate, canAdd, canRemove, onAdd, onRemove, notice, agentLeadId, agentMembers, eligibleAgents, canEditAgents, onAddAgent, onRemoveAgent }: {
  visibility: ProjectVisibility;
  onVisibilityChange: (value: ProjectVisibility) => void;
  members: MemberWithUser[];
  selected: string[];
  leadId?: string | null;
  // The member who manages access besides owners and admins, when known.
  managerId?: string | null;
  userId?: string;
  disabled: boolean;
  canChangeScope: boolean;
  canUsePrivate: boolean;
  canAdd: boolean;
  canRemove: (id: string) => boolean;
  onAdd: (id: string) => Promise<boolean | void> | void;
  onRemove: (id: string) => Promise<void> | void;
  // Shown under the visibility choice, e.g. the paid-feature notice.
  notice?: ReactNode;
  agentLeadId?: string | null;
  agentMembers?: ProjectAgentMember[];
  eligibleAgents?: ProjectEligibleAgent[];
  canEditAgents?: boolean;
  onAddAgent?: (id: string) => Promise<boolean | void> | void;
  onRemoveAgent?: (id: string) => Promise<void> | void;
}) {
  const { t } = useT("projects");
  const groupId = useId();
  const [adding, setAdding] = useState(false);
  const [addingAgent, setAddingAgent] = useState(false);
  const recipients = members.filter((member) => selected.includes(member.user_id));
  const projectAgents = agentMembers ?? [];
  const agentChoices = eligibleAgents ?? [];
  const addAgent = onAddAgent ?? (async () => {});
  const removeAgent = onRemoveAgent ?? (async () => {});
  return (
    <div className="space-y-5">
      <fieldset disabled={disabled} className="divide-y rounded-lg border">
        <legend className="sr-only">{t(($) => $.access.label)}</legend>
        {(["workspace", "private"] as const).map((value) => {
          const Icon = value === "private" ? Lock : Globe;
          return (
            <label key={value} className={`flex cursor-pointer items-center gap-3 px-4 py-3 has-disabled:cursor-default has-disabled:opacity-60 ${visibility === value ? "bg-muted/60" : "hover:bg-surface-hover"}`}>
              <input type="radio" name={groupId} value={value} checked={visibility === value}
                disabled={!canChangeScope || (value === "private" && !canUsePrivate)}
                onChange={() => onVisibilityChange(value)} className="size-4 accent-foreground" />
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="text-body font-medium">{value === "private" ? t(($) => $.access.private) : t(($) => $.access.workspace)}</span>
            </label>
          );
        })}
      </fieldset>
      {notice}
      <div className="space-y-3">
          <p className="text-caption font-medium">{t(($) => $.access.members_count, { count: recipients.length })}</p>
          {canAdd ? (
            <Popover open={adding} onOpenChange={setAdding}>
              <PopoverTrigger render={<Button type="button" variant="outline" disabled={disabled} className="w-full justify-start text-muted-foreground"><UserPlus />{t(($) => $.access.add)}</Button>} />
              <PopoverContent align="start" className="w-80 p-0">
                <Command>
                  <CommandInput placeholder={t(($) => $.access.search)} aria-label={t(($) => $.access.search)} />
                  <CommandList>
                    <CommandEmpty>{t(($) => $.access.no_members)}</CommandEmpty>
                    {members.filter((member) => !selected.includes(member.user_id)).map((member) => (
                      <CommandItem key={member.user_id} value={`${member.name} ${member.email}`} disabled={disabled}
                        onSelect={async () => { if (await onAdd(member.user_id) !== false) setAdding(false); }}>
                        <ActorAvatar actorType="member" actorId={member.user_id} size="sm" />
                        <div className="min-w-0"><p className="truncate">{member.name}</p><p className="truncate text-caption text-muted-foreground">{member.email}</p></div>
                      </CommandItem>
                    ))}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          ) : null}
          <div className="max-h-64 divide-y overflow-y-auto rounded-lg border">
            {recipients.map((member) => {
              const isLead = member.user_id === leadId;
              const marks = [
                isLead ? t(($) => $.table.lead) : null,
                member.user_id === managerId ? t(($) => $.access.manager) : null,
              ].filter(Boolean);
              return (
                <div key={member.user_id} className="flex items-center gap-3 px-3 py-2.5">
                  <ActorAvatar actorType="member" actorId={member.user_id} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body">{member.name}{member.user_id === userId ? <span className="ml-1.5 text-caption text-muted-foreground">{t(($) => $.access.you)}</span> : null}</p>
                    <p className="truncate text-caption text-muted-foreground">{member.email}</p>
                  </div>
                  {marks.length > 0 ? <span className="shrink-0 text-caption text-muted-foreground">{marks.join(" · ")}</span> : null}
                  {!isLead && canRemove(member.user_id) ? (
                    <Button type="button" variant="ghost" size="icon-xs" disabled={disabled}
                      aria-label={t(($) => $.access.remove, { name: member.name })}
                      onClick={() => void onRemove(member.user_id)}><X /></Button>
                  ) : null}
                </div>
              );
            })}
            {recipients.length === 0 ? <p className="p-3 text-caption text-muted-foreground">{t(($) => $.access.no_selected)}</p> : null}
          </div>
      </div>
      <div className="space-y-3">
          <p className="text-caption font-medium">{t(($) => $.access.agents_count, { count: projectAgents.length })}</p>
          {canEditAgents ? (
            <Popover open={addingAgent} onOpenChange={setAddingAgent}>
              <PopoverTrigger render={<Button type="button" variant="outline" disabled={disabled} className="w-full justify-start text-muted-foreground"><Bot />{t(($) => $.access.add_agent)}</Button>} />
              <PopoverContent align="start" className="w-80 p-0">
                <Command>
                  <CommandInput placeholder={t(($) => $.access.search_agents)} aria-label={t(($) => $.access.search_agents)} />
                  <CommandList>
                    <CommandEmpty>{t(($) => $.access.no_agents)}</CommandEmpty>
                    {agentChoices.filter((agent) => !projectAgents.some((member) => member.agent_id === agent.id)).map((agent) => (
                      <CommandItem key={agent.id} value={`${agent.name} ${agent.owner_name} ${agent.owner_email}`} disabled={disabled}
                        onSelect={async () => { if (await addAgent(agent.id) !== false) setAddingAgent(false); }}>
                        <ActorAvatar actorType="agent" actorId={agent.id} name={agent.name} avatarUrl={agent.avatar_url} size="sm" />
                        <div className="min-w-0"><p className="truncate">{agent.name}</p><p className="truncate text-caption text-muted-foreground">{t(($) => $.access.agent_owner, { name: agent.owner_name })}</p></div>
                      </CommandItem>
                    ))}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          ) : null}
          <div className="max-h-64 divide-y overflow-y-auto rounded-lg border">
            {projectAgents.map((agent) => {
              const active = !agent.archived_at && agent.owner_is_project_member !== false;
              const inactive = !active ? (agent.archived_at ? t(($) => $.access.agent_archived) : t(($) => $.access.agent_owner_inactive)) : null;
              return (
                <div key={agent.agent_id} className={active ? "flex items-center gap-3 px-3 py-2.5" : "flex items-center gap-3 px-3 py-2.5 opacity-60"}>
                  <ActorAvatar actorType="agent" actorId={agent.agent_id} name={agent.name} avatarUrl={agent.avatar_url} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body">{agent.name}{agent.agent_id === agentLeadId ? <span className="ml-1.5 text-caption text-muted-foreground">{t(($) => $.table.lead)}</span> : null}</p>
                    <p className="truncate text-caption text-muted-foreground">{t(($) => $.access.agent_owner, { name: agent.owner_name ?? "" })}</p>
                  </div>
                  {inactive ? <span className="shrink-0 text-caption text-muted-foreground">{inactive}</span> : null}
                  {agent.agent_id !== agentLeadId && canEditAgents ? (
                    <Button type="button" variant="ghost" size="icon-xs" disabled={disabled}
                      aria-label={t(($) => $.access.remove_agent, { name: agent.name })}
                      onClick={() => void removeAgent(agent.agent_id)}><X /></Button>
                  ) : null}
                </div>
              );
            })}
            {projectAgents.length === 0 ? <p className="p-3 text-caption text-muted-foreground">{t(($) => $.access.no_agent_selected)}</p> : null}
          </div>
      </div>
      {visibility === "private" ? (
        <div className="space-y-2">
          <p className="flex items-start gap-2 text-caption text-muted-foreground"><Shield className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t(($) => $.access.members_only_notice)}</p>
          <p className="flex items-start gap-2 text-caption text-muted-foreground"><Bot className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t(($) => $.access.agent_notice)}</p>
        </div>
      ) : null}
    </div>
  );
}

export function ProjectAccessControl({ project, renderTrigger }: { project: Project; renderTrigger?: () => ReactNode }) {
  const { t } = useT("projects");
  const [open, setOpen] = useState(false);
  const wsId = useWorkspaceId();
  const changeAccess = useProjectAccessMutation(wsId, project.id);
  const changeAgentAccess = useProjectAgentAccessMutation(wsId, project.id);
  const Icon = project.visibility === "private" ? Lock : Globe;
  const defaultTrigger = <Button type="button" variant="ghost" size="sm" className="h-auto min-h-7 max-w-full justify-start gap-1.5 px-0 text-caption font-normal hover:bg-transparent dark:hover:bg-transparent" aria-label={t(($) => $.access.label)}><Icon className="size-3.5 text-muted-foreground" /><span className="truncate">{project.visibility === "private" ? t(($) => $.access.private) : t(($) => $.access.workspace)}</span></Button>;
  return (
    <Dialog open={open} onOpenChange={(value) => { if (!changeAccess.isPending && !changeAgentAccess.isPending) setOpen(value); }}>
      <DialogTrigger render={renderTrigger
        ? <button type="button" className="flex min-w-0 items-center gap-1.5 rounded-sm text-caption outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50" aria-label={t(($) => $.access.label)}>{renderTrigger()}</button>
        : defaultTrigger} />
      <DialogContent className="flex max-h-[90%] flex-col sm:max-w-lg">
        <DialogHeader><DialogTitle>{t(($) => $.access.title, { title: project.title })}</DialogTitle><DialogDescription>{t(($) => $.access.description)}</DialogDescription></DialogHeader>
        {open ? <ProjectAccessEditor project={project} onClose={() => setOpen(false)} changeAccess={changeAccess} changeAgentAccess={changeAgentAccess} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function ProjectAccessEditor({ project, onClose, changeAccess, changeAgentAccess }: { project: Project; onClose: () => void; changeAccess: ReturnType<typeof useProjectAccessMutation>; changeAgentAccess: ReturnType<typeof useProjectAgentAccessMutation> }) {
  const { t } = useT("projects");
  const { t: tc } = useT("common");
  const wsId = useWorkspaceId();
  const userId = useAuthStore((s) => s.user?.id);
  const workspaceMembers = useQuery(memberListOptions(wsId));
  const projectMembers = useQuery(projectMembersOptions(wsId, project.id));
  const [visibility, setVisibility] = useState<ProjectVisibility>(project.visibility ?? "workspace");
  const projectAgentMembers = useQuery(projectAgentMembersOptions(wsId, project.id));
  const [draftIds, setDraftIds] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [confirmPublic, setConfirmPublic] = useState(false);
  const paidFeatureError = usePaidFeatureErrorMessage();
  const members = workspaceMembers.data ?? [];
  const role = members.find((member) => member.user_id === userId)?.role;
  const isPrivate = project.visibility === "private";
  // Without the private_projects feature an existing private project keeps
  // its members and access: people can still be removed and the project made
  // public, but nobody can be added and a public one cannot be made private.
  const privateProjects = usePaidFeatureAccess(wsId, "private_projects", { hasExistingConfig: isPrivate });
  const projectLeadId = project.lead_type === "member" ? project.lead_id : null;
  const agentLeadId = project.lead_type === "agent" ? project.lead_id : null;
  // A person who leads the project joins it when it turns private, unless
  // they have left the workspace: the draft list cannot name them then.
  const leadId = isPrivate || members.some((member) => member.user_id === projectLeadId) ? projectLeadId : null;
  const managerId = isPrivate ? projectMembers.data?.manager_id : null;
  const canManage = canManageProjectAccess(project, userId, role, managerId);
  const currentIds = projectMembers.data?.members.map((member) => member.user_id) ?? EMPTY_IDS;
  const selected = visibility === "private"
    ? (draftIds ?? Array.from(new Set([...currentIds, ...(userId ? [userId] : []), ...(leadId ? [leadId] : [])])))
    : currentIds;
  const loading = workspaceMembers.isPending || projectMembers.isPending || projectAgentMembers.isPending;
  const loadFailed = workspaceMembers.isError || projectMembers.isError || projectAgentMembers.isError;
  const dirty = visibility !== (project.visibility ?? "workspace");
  const pending = changeAccess.isPending || changeAgentAccess.isPending;
  const run = async (change: Parameters<typeof changeAccess.mutateAsync>[0]) => {
    setError("");
    try { await changeAccess.mutateAsync(change); return true; }
    catch (err) { setError(paidFeatureError(err, err instanceof Error ? err.message : t(($) => $.access.failed))); return false; }
  };
  const runAgent = async (change: Parameters<typeof changeAgentAccess.mutateAsync>[0]) => {
    setError("");
    try { await changeAgentAccess.mutateAsync(change); return true; }
    catch (err) { setError(paidFeatureError(err, err instanceof Error ? err.message : t(($) => $.access.failed))); return false; }
  };
  const saveScope = async () => {
    if (await run({ type: "visibility", visibility, memberIds: selected })) { setConfirmPublic(false); onClose(); }
  };
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? <div role="status" className="flex justify-center py-8"><Spinner /></div> : loadFailed ? (
          <div role="alert" className="space-y-2 text-body"><p>{t(($) => $.access.load_failed)}</p><Button variant="outline" size="sm" onClick={() => { void workspaceMembers.refetch(); void projectMembers.refetch(); void projectAgentMembers.refetch(); }}>{t(($) => $.access.retry)}</Button></div>
        ) : (
          <AccessFields visibility={visibility} onVisibilityChange={setVisibility} members={members} selected={selected} userId={userId} leadId={leadId} managerId={managerId}
            disabled={pending} canChangeScope={canManage} canUsePrivate={isPrivate || privateProjects.canAdd}
            canAdd={canManage && (!isPrivate || privateProjects.canAdd)}
            notice={privateProjects.state === "read_only" || privateProjects.state === "unavailable"
              ? <PaidFeatureNotice state={privateProjects.state} /> : null}
            canRemove={(id) => canManage && id !== leadId && (isPrivate || id !== userId)}
            onAdd={async (id) => {
              if (visibility === "private") {
                await run({ type: "add", userId: id });
                return;
              }
              if (isPrivate) {
                setDraftIds([...selected, id]);
                return;
              }
              await run({ type: "add", userId: id });
            }}
            onRemove={async (id) => {
              if (visibility === "private" && !isPrivate) { setDraftIds(selected.filter((value) => value !== id)); return; }
              await run({ type: "remove", userId: id });
            }}
            agentLeadId={agentLeadId}
            agentMembers={projectAgentMembers.data?.agents}
            eligibleAgents={projectAgentMembers.data?.eligible_agents}
            canEditAgents={canManage && (!isPrivate || privateProjects.canAdd)}
            onAddAgent={async (id) => {
              await runAgent({ type: "add-agent", agentId: id });
            }}
            onRemoveAgent={async (id) => {
              await runAgent({ type: "remove-agent", agentId: id });
            }} />
        )}
        {error ? <p role="alert" className="mt-3 text-body text-destructive">{error}</p> : null}
      </div>
      <DialogFooter>
        <Button type="button" disabled={pending || (dirty && (loading || loadFailed))} aria-busy={pending} onClick={() => {
          if (!dirty) onClose();
          else if (visibility === "workspace") setConfirmPublic(true);
          else void saveScope();
        }}>{pending ? <Spinner /> : null}{dirty ? tc(($) => $.save) : t(($) => $.access.done)}</Button>
      </DialogFooter>
      <AlertDialog open={confirmPublic} onOpenChange={setConfirmPublic}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t(($) => $.access.publish_title)}</AlertDialogTitle><AlertDialogDescription>{t(($) => $.access.publish_description)}</AlertDialogDescription></AlertDialogHeader>
          {error ? <p role="alert" className="text-body text-destructive">{error}</p> : null}
          <AlertDialogFooter><AlertDialogCancel disabled={pending}>{tc(($) => $.cancel)}</AlertDialogCancel><AlertDialogAction disabled={pending} aria-busy={pending} onClick={async (event) => { event.preventDefault(); await saveScope(); }}>{tc(($) => $.confirm)}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function ProjectAccessDraftPicker({ visibility, memberIds, leadId, leadType, members, agents, agentIds, onChange, onAgentIdsChange }: {
  visibility: ProjectVisibility;
  memberIds: string[];
  leadId?: string;
  leadType?: "member" | "agent";
  members: MemberWithUser[];
  /** Optional so older call sites keep showing people only. */
  agents?: Agent[];
  agentIds?: string[];
  onChange: (visibility: ProjectVisibility, ids: string[]) => void;
  onAgentIdsChange?: (ids: string[]) => void;
}) {
  const { t } = useT("projects");
  const wsId = useWorkspaceId();
  const userId = useAuthStore((s) => s.user?.id);
  // A project being created has no configuration yet, so a locked feature is
  // unavailable here rather than read-only.
  const privateProjects = usePaidFeatureAccess(wsId, "private_projects", { hasExistingConfig: false });
  const fixed = [userId, leadId].filter((id): id is string => !!id);
  const selected = Array.from(new Set([...memberIds, ...fixed]));
  // A person named as lead manages the new project's access; with an agent
  // or nobody leading it, whoever creates it does.
  const managerId = leadId ?? userId;
  const agentLeadId = leadType === "agent" ? leadId : null;
  const selectedAgentIds = Array.from(new Set(agentIds ?? []));
  const canEditAgents = !!agents && !!onAgentIdsChange;
  const ownerById = new Map(members.map((member) => [member.user_id, member]));
  const eligibleAgents: ProjectEligibleAgent[] = (agents ?? [])
    .filter((agent) => !agent.archived_at && !!agent.owner_id && selected.includes(agent.owner_id))
    .map((agent) => ({
      id: agent.id,
      name: agent.name,
      avatar_url: agent.avatar_url,
      owner_id: agent.owner_id as string,
      owner_name: ownerById.get(agent.owner_id as string)?.name ?? "",
      owner_email: ownerById.get(agent.owner_id as string)?.email ?? "",
      is_member: selectedAgentIds.includes(agent.id),
    }));
  const draftAgentMembers: ProjectAgentMember[] = (agents ?? [])
    .filter((agent) => selectedAgentIds.includes(agent.id))
    .map((agent) => ({
      project_id: "",
      agent_id: agent.id,
      name: agent.name,
      avatar_url: agent.avatar_url,
      owner_id: agent.owner_id,
      owner_name: ownerById.get(agent.owner_id ?? "")?.name ?? "",
      owner_email: ownerById.get(agent.owner_id ?? "")?.email ?? "",
      owner_is_project_member: !!agent.owner_id && selected.includes(agent.owner_id),
      archived_at: agent.archived_at,
      created_at: "",
    }));
  const Icon = visibility === "private" ? Lock : Globe;
  return (
    <Popover>
      <PopoverTrigger render={
        <PillButton aria-label={t(($) => $.access.label)}>
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{visibility === "private" ? t(($) => $.access.private) : t(($) => $.access.workspace)}</span>
        </PillButton>
      } />
      <PopoverContent side="top" align="end" className="max-h-[70dvh] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <AccessFields visibility={visibility} onVisibilityChange={(value) => onChange(value, selected)} members={members} selected={selected} leadId={leadId} managerId={managerId} userId={userId}
          disabled={false} canChangeScope canUsePrivate={privateProjects.canAdd} canAdd={privateProjects.canAdd}
          notice={privateProjects.state === "unavailable" ? <PaidFeatureNotice state="unavailable" /> : null}
          canRemove={(id) => !fixed.includes(id)}
          onAdd={(id) => onChange(visibility, [...selected, id])}
          onRemove={(id) => onChange(visibility, selected.filter((value) => value !== id)) }
          agentLeadId={agentLeadId}
          agentMembers={draftAgentMembers}
          eligibleAgents={eligibleAgents}
          canEditAgents={canEditAgents}
          onAddAgent={(id) => onAgentIdsChange?.([...selectedAgentIds, id])}
          onRemoveAgent={(id) => onAgentIdsChange?.(selectedAgentIds.filter((value) => value !== id))} />
      </PopoverContent>
    </Popover>
  );
}


/** Two wrapped lines at text-caption leading-5 before names fold into “等 N 人”. */
const MEMBERS_FIELD_MAX_HEIGHT_PX = 40;

/**
 * Property-panel row content for a project: every member's full name,
 * wrapping to at most two lines; anything past that folds into a count
 * (“等 6 人” / “and 6 more”). Clicking opens the same access dialog as the
 * Access row.
 */
export function ProjectMembersField({ project }: { project: Project }) {
  const { t } = useT("projects");
  const locale = useLocale();
  const wsId = useWorkspaceId();
  const userId = useAuthStore((s) => s.user?.id);
  const workspaceMembers = useQuery(memberListOptions(wsId));
  // A guest may be shared a private project but never sees its member list:
  // the field stays silent for them, like the server-side privacy contract.
  const role = workspaceMembers.data?.find((member) => member.user_id === userId)?.role;
  const canSeeMembers = !!role && role !== "guest";
  const projectMembers = useQuery({ ...projectMembersOptions(wsId, project.id), enabled: canSeeMembers });
  const projectAgents = useQuery({ ...projectAgentMembersOptions(wsId, project.id), enabled: canSeeMembers });
  const members = [
    ...(projectMembers.data?.members ?? []).map((member) => ({
      id: `member:${member.user_id}`,
      name: member.name,
    })),
    ...(projectAgents.data?.agents ?? []).map((agent) => ({
      id: `agent:${agent.agent_id}`,
      name: `${agent.name} (${t(($) => $.access.agent_badge)})`,
    })),
  ];

  // Start showing every name; if the block outgrows two lines, drop the last
  // name and re-measure (the fold label itself counts toward the height) until
  // the row fits. One state per render pass, so the loop converges quickly.
  const [limit, setLimit] = useState<number | null>(null);
  const boxRef = useRef<HTMLSpanElement>(null);
  const memberIdsKey = members.map((member) => member.id).join(",");
  useEffect(() => { setLimit(null); }, [memberIdsKey]);

  const effectiveLimit = limit ?? members.length;
  const shown = members.slice(0, effectiveLimit);
  const hidden = members.length - shown.length;
  const separator = locale.startsWith("zh") ? "、" : ", ";
  const names = shown.map((member) => member.name).join(separator);
  const foldLabel = hidden > 0 ? t(($) => $.access.members_more, { count: hidden }) : null;

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || members.length === 0) return;
    if (el.scrollHeight <= MEMBERS_FIELD_MAX_HEIGHT_PX + 1) return;
    if (effectiveLimit <= 1) return;
    setLimit(effectiveLimit - 1);
  }, [members.length, effectiveLimit]);

  return (
    <ProjectAccessControl
      project={project}
      renderTrigger={() =>
        projectMembers.isPending || projectAgents.isPending ? (
          <span className="text-muted-foreground"><Spinner className="size-3.5" /></span>
        ) : members.length === 0 ? (
          <span className="text-muted-foreground">{t(($) => $.access.no_selected)}</span>
        ) : (
          <span
            ref={boxRef}
            className="block min-w-0 flex-1 whitespace-normal break-words text-left leading-5"
            style={{ maxHeight: MEMBERS_FIELD_MAX_HEIGHT_PX, overflow: "hidden" }}
          >
            {names}
            {foldLabel ? <span className="text-muted-foreground"> {foldLabel}</span> : null}
          </span>
        )
      }
    />
  );
}
