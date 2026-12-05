"use client";

import { Fragment, useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Bot, MessageSquare, Plus, User, UserPlus } from "@multica/ui/icons";
import { DropdownMenuItem } from "@multica/ui/components/ui/dropdown-menu";
import { cn } from "@multica/ui/lib/utils";
import { ActorAvatar } from "@multica/ui/components/common/actor-avatar";
import { IconButton } from "@multica/ui/components/common/icon-button";
import { agentTaskSnapshotOptions, type AgentPresenceDetail } from "@multica/core/agents";
import { api } from "@multica/core/api";
import { useAuthStore } from "@multica/core/auth";
import { useChatStore } from "@multica/core/chat";
import { useModalStore } from "@multica/core/modals";
import { canAssignAgentToIssue } from "@multica/core/permissions";
import { issueDetailOptions } from "@multica/core/issues/queries";
import { useSidebarTreeStore } from "@multica/core/issues/stores/sidebar-tree-store";
import { useCurrentWorkspace, useWorkspacePaths, issueRouteRef } from "@multica/core/paths";
import { runtimeListOptions } from "@multica/core/runtimes/queries";
import {
  agentTemplatesOptions,
  SYSTEM_AGENT_TEMPLATE_ROLE_KEYS,
  type AgentTemplate,
} from "@multica/core/agents/templates";
import {
  memberListOptions,
  squadListOptions,
  workspaceKeys,
} from "@multica/core/workspace/queries";
import { resolvePublicFileUrl } from "@multica/core/workspace/avatar-url";
import type { Agent, AgentTask, Squad } from "@multica/core/types";
import { AppLink, useNavigation } from "../../navigation";
import { isFloatingChatRouteSuppressed } from "../../chat/floating-chat-visibility";
import { AgentRowActions } from "../../agents/components/agent-row-actions";
import { shouldOpenRowMenu, useRowMenu } from "../../common/point-menu";
import { CollectionRowContext } from "../collection-list/row-context";
import { TreeRow } from "./sidebar-tree";
import { availabilityConfig } from "../../agents/presence";
import { useLocale, useT } from "../../i18n";
import { useAgentsViewStore } from "@multica/core/agents/stores";
import {
  PanelBody,
  PanelCount,
  PanelHeader,
  PanelLink,
  PanelList,
  PanelSection,
  PANEL_ROW_CLASS,
  isPathWithin,
  panelRowStateClass,
} from "../panel-nav";
import { useTeamAgentStatus } from "./team-status";

const EMPTY_TASKS: AgentTask[] = [];
const AGENT_PREVIEW_LIMIT = 5;

function AgentStatusSection({
  label,
  agents,
  collapsed,
  onCollapsedChange,
  countClassName,
  renderAgent,
}: {
  label: string;
  agents: Agent[];
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  countClassName?: string;
  renderAgent: (agent: Agent) => ReactNode;
}) {
  const { t } = useT("layout");
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const displayed = expanded ? agents : agents.slice(0, AGENT_PREVIEW_LIMIT);

  return (
    <PanelSection
      label={label}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      action={<PanelCount value={agents.length} className={cn("pr-2", countClassName)} />}
    >
      <PanelList id={listId}>{displayed.map(renderAgent)}</PanelList>
      {agents.length > AGENT_PREVIEW_LIMIT && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          className={cn(PANEL_ROW_CLASS, panelRowStateClass(false), "pl-[2.375rem] text-caption")}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t(($) => $.panels.team.show_fewer_agents)
            : t(($) => $.panels.team.show_more_agents, { count: agents.length - AGENT_PREVIEW_LIMIT })}
        </button>
      )}
    </PanelSection>
  );
}

function AgentAvatar({ agent, detail }: { agent: Agent; detail: AgentPresenceDetail | undefined }) {
  return (
    <span className="relative shrink-0">
      <ActorAvatar
        name={agent.name}
        initials={agent.name.charAt(0).toUpperCase()}
        avatarUrl={resolvePublicFileUrl(agent.avatar_url)}
        isAgent
        size="md"
      />
      {detail && (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-page-canvas",
            availabilityConfig[detail.availability].dotClass,
          )}
        />
      )}
    </span>
  );
}

/** "MUL-8317 Redesign the sidebar" for the issue the agent is running, if any. */
function useRunningIssue(wsId: string, task: AgentTask | undefined) {
  const issueId = task?.issue_id ?? "";
  const { data: issue } = useQuery({ ...issueDetailOptions(wsId, issueId), enabled: !!issueId });
  return issue ?? null;
}

/**
 * An agent's row in the status sections. Right-click opens the agents page's
 * row menu at the cursor; it mounts on the first right-click, so idle rows
 * hold no menu.
 */
function AgentPanelLink({
  agent,
  detail,
  active,
  description,
  canManage,
  canChat,
  currentIssue,
  className = undefined,
}: {
  agent: Agent;
  detail: AgentPresenceDetail | undefined;
  active: boolean;
  description: ReactNode;
  canManage: boolean;
  canChat: boolean;
  /** The issue the agent is working on, when it works on exactly one. */
  currentIssue?: { id: string; identifier: string } | null;
  className?: string | undefined;
}) {
  const { t } = useT("layout");
  const { t: tChat } = useT("chat");
  const p = useWorkspacePaths();
  const { pathname, push } = useNavigation();
  const rowMenu = useRowMenu();
  const startChat = () => {
    const chat = useChatStore.getState();
    chat.setSelectedAgentId(agent.id);
    chat.setSelectedProjectId(null);
    chat.setActiveSession(null);
    if (chat.floatingChatEnabled && !isFloatingChatRouteSuppressed(pathname, p.chat())) {
      chat.setOpen(true);
    } else {
      push(p.chat());
    }
  };
  const leading =
    canChat || currentIssue ? (
      <>
        {canChat && (
          <DropdownMenuItem onClick={startChat}>
            <MessageSquare className="h-3.5 w-3.5" />
            {tChat(($) => $.empty_state.chat_with_named, { name: agent.name })}
          </DropdownMenuItem>
        )}
        {currentIssue && (
          <DropdownMenuItem onClick={() => push(p.issueDetail(issueRouteRef(currentIssue)))}>
            <ArrowUpRight className="h-3.5 w-3.5" />
            {t(($) => $.panels.team.open_issue, { identifier: currentIssue.identifier })}
          </DropdownMenuItem>
        )}
      </>
    ) : undefined;
  const rowMenuContext = useMemo(
    () => ({ menu: rowMenu.menu, setMenu: rowMenu.setMenu }),
    [rowMenu.menu, rowMenu.setMenu],
  );
  return (
    <PanelLink
      href={`${p.agentDetail(agent.id)}?mode=work`}
      label={agent.name}
      active={active}
      icon={<AgentAvatar agent={agent} detail={detail} />}
      className={className}
      description={description}
      onContextMenu={(event) => {
        if (shouldOpenRowMenu(event)) rowMenu.openAtPointer(event);
      }}
      menu={
        rowMenu.menu.point && (
          <CollectionRowContext.Provider value={rowMenuContext}>
            <AgentRowActions
              agent={agent}
              presence={detail}
              canManage={canManage}
              duplicateHref={`${p.newAgentManual()}?duplicate=${encodeURIComponent(agent.id)}`}
              leading={leading}
              triggerHidden
            />
          </CollectionRowContext.Provider>
        )
      }
    />
  );
}

function WorkingAgentRow({
  agent,
  detail,
  task,
  wsId,
  active,
  canManage,
  canChat,
}: {
  agent: Agent;
  detail: AgentPresenceDetail | undefined;
  task: AgentTask | undefined;
  wsId: string;
  active: boolean;
  canManage: boolean;
  canChat: boolean;
}) {
  const { t } = useT("layout");
  const issue = useRunningIssue(wsId, task);
  const issueLabel = issue ? `${issue.identifier} ${issue.title}` : null;
  const running = detail?.runningCount ?? 0;
  return (
    <AgentPanelLink
      agent={agent}
      detail={detail}
      active={active}
      canManage={canManage}
      canChat={canChat}
      currentIssue={running === 1 ? issue : null}
      description={
        running > 1 || !issueLabel ? t(($) => $.panels.team.running_tasks, { count: running }) : issueLabel
      }
    />
  );
}

function WorkingSquadRow({
  squad,
  tasks,
  agentNameById,
  wsId,
  active,
}: {
  squad: Squad;
  tasks: AgentTask[];
  agentNameById: ReadonlyMap<string, string>;
  wsId: string;
  active: boolean;
}) {
  const { t } = useT("layout");
  const locale = useLocale();
  const p = useWorkspacePaths();
  const primaryTask = tasks[0];
  const issue = useRunningIssue(wsId, tasks.length === 1 ? primaryTask : undefined);
  const memberNames = [
    ...new Set(
      tasks
        .map((task) => agentNameById.get(task.agent_id))
        .filter((name): name is string => Boolean(name)),
    ),
  ];
  const memberSeparator =
    locale.startsWith("zh") || locale.startsWith("ja") ? "、" : ", ";
  const singleMember = memberNames[0] ?? null;
  const description =
    tasks.length === 1 && issue && singleMember
      ? `${issue.identifier} · ${singleMember}`
      : tasks.length === 1 && issue
        ? `${issue.identifier} ${issue.title}`
        : memberNames.length > 0
          ? `${t(($) => $.panels.team.running_tasks, { count: tasks.length })} · ${memberNames.join(memberSeparator)}`
          : t(($) => $.panels.team.running_tasks, { count: tasks.length });

  return (
    <PanelLink
      href={p.squadDetail(squad.id)}
      label={squad.name}
      active={active}
      icon={
        <span className="relative shrink-0">
          <ActorAvatar
            name={squad.name}
            initials={squad.name.slice(0, 2).toUpperCase()}
            avatarUrl={resolvePublicFileUrl(squad.avatar_url)}
            isSquad
            size="md"
          />
          <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-brand ring-2 ring-page-canvas" />
        </span>
      }
      description={description}
    />
  );
}

/** Named squad members shown under an expanded squad row. */
function SquadMembersRow({
  squad,
  agents,
  members,
  currentUserId,
}: {
  squad: Squad;
  agents: Agent[];
  members: { user_id: string; name: string; avatar_url: string | null }[];
  currentUserId: string | null;
}) {
  const { t } = useT("layout");
  const p = useWorkspacePaths();
  const { pathname } = useNavigation();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const squadMembers = squad.member_preview ?? [];

  const memberById = useMemo(
    () => new Map(members.map((member) => [member.user_id, member] as const)),
    [members],
  );
  const agentById = useMemo(
    () => new Map(agents.map((agent) => [agent.id, agent] as const)),
    [agents],
  );

  return (
    <Fragment key={squad.id}>
      <li>
        <TreeRow
          href={p.squadDetail(squad.id)}
          label={squad.name}
          active={pathname === p.squadDetail(squad.id)}
          icon={
            <span className="flex size-4 items-center justify-center">
              <ActorAvatar
                name={squad.name}
                initials={squad.name.slice(0, 2).toUpperCase()}
                avatarUrl={resolvePublicFileUrl(squad.avatar_url)}
                isSquad
                size="xs"
              />
            </span>
          }
          expanded={expanded}
          onExpandedChange={setExpanded}
          listId={listId}
          toggleLabel={t(($) => $.panels.team.toggle_squad_members, { name: squad.name })}
          trailing={<PanelCount value={squad.member_count ?? squadMembers.length} />}
        />
      </li>
      {expanded && squadMembers.map((member) => {
            const isAgent = member.member_type === "agent";
            const actor = isAgent ? agentById.get(member.member_id) : memberById.get(member.member_id);
            const actorAgent = isAgent ? agentById.get(member.member_id) : null;
            const name = actor?.name ?? member.member_id.slice(0, 8);
            const isLeader = member.role === "leader" || member.member_id === squad.leader_id;
            const ownerMember = actorAgent?.owner_id ? memberById.get(actorAgent.owner_id) : null;
            const ownerLabel = !actorAgent
              ? null
              : ownerMember?.user_id === currentUserId
                ? t(($) => $.panels.team.badge_owner_me)
                : ownerMember?.name
                  ? t(($) => $.panels.team.badge_owner, { name: ownerMember.name })
                  : null;
            const isViewer = member.member_id === currentUserId;
            const baseLabel = isAgent ? `${name}·AI` : name;
            const badges = [
              ...(ownerLabel ? [ownerLabel] : []),
              ...(!isAgent && isViewer ? [t(($) => $.panels.team.badge_me)] : []),
            ];
            const label = badges.length
              ? `${baseLabel} (${badges.join(" · ")})`
              : baseLabel;
            const href = isAgent ? `${p.agentDetail(member.member_id)}?mode=work` : p.memberDetail(member.member_id);
            const avatarUrl = isAgent
              ? agentById.get(member.member_id)?.avatar_url
              : memberById.get(member.member_id)?.avatar_url;
            return (
              <PanelLink
                key={`${member.member_type}:${member.member_id}`}
                href={href}
                label={label}
                active={pathname === href}
                description={member.role || null}
                icon={
                  isLeader ? (
                    <span
                      data-leader-avatar="true"
                      className="inline-flex rounded-full bg-[linear-gradient(135deg,#6366f1,#a855f7,#ec4899,#f97316)] p-[2px]"
                    >
                      <ActorAvatar
                        name={name}
                        initials={name.charAt(0).toUpperCase()}
                        avatarUrl={resolvePublicFileUrl(avatarUrl)}
                        isAgent={isAgent}
                        size="xs"
                      />
                    </span>
                  ) : (
                    <ActorAvatar
                      name={name}
                      initials={name.charAt(0).toUpperCase()}
                      avatarUrl={resolvePublicFileUrl(avatarUrl)}
                      isAgent={isAgent}
                      size="xs"
                    />
                  )
                }
                className="ml-5 min-h-[26px] px-2 py-[3px] text-label"
              />
            );
      })}
    </Fragment>
  );
}

/** The workspace's human members were removed from the group; squads now own
 *  the member tree so a large workspace does not flatten everyone into it. */
export function TeamPanel() {
  const { t } = useT("layout");
  const p = useWorkspacePaths();
  const { pathname, push } = useNavigation();
  const wsId = useCurrentWorkspace()?.id ?? "";
  const userId = useAuthStore((s) => s.user?.id);
  const setAgentsScope = useAgentsViewStore((s) => s.setScope);
  const agentsScope = useAgentsViewStore((s) => s.scope);
  const queryClient = useQueryClient();
  const { agents, stuck, working, byAgent } = useTeamAgentStatus(wsId || undefined);
  const workingCollapsed = useSidebarTreeStore((s) => s.workingCollapsed);
  const setWorkingCollapsed = useSidebarTreeStore((s) => s.setWorkingCollapsed);
  const needsAttentionCollapsed = useSidebarTreeStore((s) => s.needsAttentionCollapsed);
  const setNeedsAttentionCollapsed = useSidebarTreeStore((s) => s.setNeedsAttentionCollapsed);
  const [squadsCollapsed, setSquadsCollapsed] = useState(true);
  const [myBotsExpanded, setMyBotsExpanded] = useState(true);
  const [genericBotsExpanded, setGenericBotsExpanded] = useState(true);
  const myBotsListId = useId();
  const genericBotsListId = useId();

  const { data: snapshot = EMPTY_TASKS } = useQuery({
    ...agentTaskSnapshotOptions(wsId),
    enabled: !!wsId,
  });
  const runningTaskByAgent = useMemo(() => {
    const map = new Map<string, AgentTask>();
    for (const task of snapshot) {
      if (task.status === "running" && !map.has(task.agent_id)) map.set(task.agent_id, task);
    }
    return map;
  }, [snapshot]);

  const { data: squads = [] } = useQuery({ ...squadListOptions(wsId), enabled: !!wsId });
  const liveSquads = useMemo(() => squads.filter((squad) => !squad.archived_at), [squads]);
  const liveSquadById = useMemo(
    () => new Map(liveSquads.map((squad) => [squad.id, squad] as const)),
    [liveSquads],
  );
  const agentNameById = useMemo(
    () => new Map(agents.map((agent) => [agent.id, agent.name] as const)),
    [agents],
  );
  const myAgents = useMemo(
    () =>
      userId
        ? agents.filter(
            (agent) =>
              agent.owner_id === userId &&
              !agent.archived_at &&
              !(agent.system_key ?? "").startsWith("generic_agent:"),
          )
        : [],
    [agents, userId],
  );
  // Collapse running tasks belonging to a live Squad into a single Squad entry
  // in "Working now". Agents whose running work is entirely inside squads are
  // folded into those squad rows; agents with standalone running tasks remain
  // listed individually alongside the squads.
  const { workingSquadEntries, standaloneWorkingAgents, standaloneRunningTaskByAgent } = useMemo(() => {
    const tasksBySquad = new Map<string, AgentTask[]>();
    const standaloneTaskByAgent = new Map<string, AgentTask>();
    const squadOnlyAgentIds = new Set<string>();
    const standaloneAgentIds = new Set<string>();

    for (const task of snapshot) {
      if (task.status !== "running") continue;
      const squadId = task.squad_id?.trim() || "";
      if (squadId && liveSquadById.has(squadId)) {
        const list = tasksBySquad.get(squadId) ?? [];
        list.push(task);
        tasksBySquad.set(squadId, list);
        squadOnlyAgentIds.add(task.agent_id);
      } else {
        standaloneAgentIds.add(task.agent_id);
        if (!standaloneTaskByAgent.has(task.agent_id)) {
          standaloneTaskByAgent.set(task.agent_id, task);
        }
      }
    }

    const squadEntries = Array.from(tasksBySquad.entries())
      .map(([squadId, tasks]) => ({ squad: liveSquadById.get(squadId)!, tasks }))
      .filter((entry) => Boolean(entry.squad));

    const standaloneAgents = working.filter(
      (agent) => !squadOnlyAgentIds.has(agent.id) || standaloneAgentIds.has(agent.id),
    );

    return {
      workingSquadEntries: squadEntries,
      standaloneWorkingAgents: standaloneAgents,
      standaloneRunningTaskByAgent: standaloneTaskByAgent,
    };
  }, [snapshot, liveSquadById, working]);
  const { data: members = [] } = useQuery({ ...memberListOptions(wsId), enabled: !!wsId });
  const { data: runtimes = [] } = useQuery({ ...runtimeListOptions(wsId), enabled: !!wsId });
  const { data: agentTemplates } = useQuery(agentTemplatesOptions(wsId));
  const mineCount = myAgents.length;
  const genericAgents = useMemo(() => {
    const byRole = new Map(
      (agentTemplates?.templates ?? [])
        .filter((template) => template.is_system && template.status === "active")
        .map((template) => [template.role_key, template]),
    );
    const labels = {
      system_project_manager: t(($) => $.panels.team.generic_project_manager),
      system_data_analyst: t(($) => $.panels.team.generic_data_analyst),
      system_meeting_host: t(($) => $.panels.team.generic_meeting_host),
      system_project_memory: t(($) => $.panels.team.generic_project_memory),
    } as Record<(typeof SYSTEM_AGENT_TEMPLATE_ROLE_KEYS)[number], string>;
    return SYSTEM_AGENT_TEMPLATE_ROLE_KEYS.map(
      (roleKey: (typeof SYSTEM_AGENT_TEMPLATE_ROLE_KEYS)[number]) => ({
        roleKey,
        label: labels[roleKey],
        template: byRole.get(roleKey),
      }),
    ).filter(
      (
        item,
      ): item is {
        roleKey: typeof SYSTEM_AGENT_TEMPLATE_ROLE_KEYS[number];
        label: string;
        template: AgentTemplate;
      } => Boolean(item.template),
    );
  }, [agentTemplates, t]);
  const defaultRuntime =
    runtimes.find((runtime) => runtime.status === "online") ?? runtimes[0] ?? null;
  const hasRuntime = runtimes.length > 0;
  const provisionGenericAgents = useMutation({
    mutationFn: async (templates: AgentTemplate[]) => {
      if (!defaultRuntime) throw new Error("runtime required");
      const results = await Promise.allSettled(
        templates.map((template) =>
          api.createGenericAgent({
            template_id: template.id,
            runtime_id: defaultRuntime.id,
          }),
        ),
      );
      const firstFailure = results.find((result) => result.status === "rejected");
      if (firstFailure) throw firstFailure.reason;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceKeys.agents(wsId) });
    },
  });
  const agentForTemplate = useCallback(
    (templateId: string) =>
      agents.find((agent) => agent.system_key === `generic_agent:${templateId}`) ?? null,
    [agents],
  );
  useEffect(() => {
    if (!hasRuntime || provisionGenericAgents.isPending) return;
    const missing = genericAgents.filter((item) => !agentForTemplate(item.template.id));
    if (missing.length === 0) return;
    void provisionGenericAgents
      .mutateAsync(missing.map((item) => item.template))
      .catch(() => {
        // Disabled rows remain visible; another runtime/template event retries.
      });
  }, [agentForTemplate, defaultRuntime, genericAgents, hasRuntime, provisionGenericAgents]);
  const onAgents = pathname === p.agents();
  const myRole = members.find((member) => member.user_id === userId)?.role;
  const isAdmin = myRole === "owner" || myRole === "admin";
  const canInvite = isAdmin;
  const canManageAgent = (agent: Agent) => isAdmin || (!!userId && agent.owner_id === userId);
  const canChatWith = (agent: Agent) =>
    !agent.archived_at && canAssignAgentToIssue(agent, { userId: userId ?? null, role: myRole ?? null }).allowed;

  return (
    <>
      <PanelHeader title={t(($) => $.spaces.team)}>
        {canInvite && (
          <IconButton
            label={t(($) => $.panels.team.invite_member)}
            tooltipSide="bottom"
            className="text-muted-foreground"
            onClick={() => push(`${p.settings()}?tab=members&invite=1`)}
          >
            <UserPlus />
          </IconButton>
        )}
        <IconButton
          label={t(($) => $.panels.team.new_agent)}
          tooltipSide="bottom"
          className="text-muted-foreground"
          onClick={() => push(p.newAgent())}
        >
          <Plus />
        </IconButton>
      </PanelHeader>
      <PanelBody>
        {stuck.length > 0 && (
          <AgentStatusSection
            key={`attention:${wsId}`}
            label={t(($) => $.panels.team.needs_attention)}
            agents={stuck}
            collapsed={needsAttentionCollapsed}
            onCollapsedChange={setNeedsAttentionCollapsed}
            countClassName="text-warning"
            renderAgent={(agent) => {
              const href = p.agentDetail(agent.id);
              return (
                <AgentPanelLink
                  key={agent.id}
                  agent={agent}
                  detail={byAgent.get(agent.id)}
                  active={isPathWithin(pathname, href)}
                  canManage={canManageAgent(agent)}
                  canChat={canChatWith(agent)}
                  description={
                    <span className="text-warning">
                      {t(($) => $.panels.team.stuck, { count: byAgent.get(agent.id)?.queuedCount ?? 0 })}
                    </span>
                  }
                />
              );
            }}
          />
        )}

        {(workingSquadEntries.length > 0 || standaloneWorkingAgents.length > 0) && (
          workingSquadEntries.length === 0 ? (
            <AgentStatusSection
              key={`working:${wsId}`}
              label={t(($) => $.panels.team.working_now)}
              agents={standaloneWorkingAgents}
              collapsed={workingCollapsed}
              onCollapsedChange={setWorkingCollapsed}
              renderAgent={(agent) => (
                <WorkingAgentRow
                  key={agent.id}
                  agent={agent}
                  detail={byAgent.get(agent.id)}
                  task={standaloneRunningTaskByAgent.get(agent.id) ?? runningTaskByAgent.get(agent.id)}
                  wsId={wsId}
                  active={isPathWithin(pathname, p.agentDetail(agent.id))}
                  canManage={canManageAgent(agent)}
                  canChat={canChatWith(agent)}
                />
              )}
            />
          ) : (
            <PanelSection
              key={`working:${wsId}`}
              label={t(($) => $.panels.team.working_now)}
              collapsed={workingCollapsed}
              onCollapsedChange={setWorkingCollapsed}
              action={
                <PanelCount
                  value={workingSquadEntries.length + standaloneWorkingAgents.length}
                  className="pr-2"
                />
              }
            >
              <PanelList>
                {workingSquadEntries.map(({ squad, tasks }) => (
                  <WorkingSquadRow
                    key={`squad:${squad.id}`}
                    squad={squad}
                    tasks={tasks}
                    agentNameById={agentNameById}
                    wsId={wsId}
                    active={isPathWithin(pathname, p.squadDetail(squad.id))}
                  />
                ))}
                {standaloneWorkingAgents.map((agent) => (
                  <WorkingAgentRow
                    key={agent.id}
                    agent={agent}
                    detail={byAgent.get(agent.id)}
                    task={standaloneRunningTaskByAgent.get(agent.id) ?? runningTaskByAgent.get(agent.id)}
                    wsId={wsId}
                    active={isPathWithin(pathname, p.agentDetail(agent.id))}
                    canManage={canManageAgent(agent)}
                    canChat={canChatWith(agent)}
                  />
                ))}
              </PanelList>
            </PanelSection>
          )
        )}

        <PanelSection
          label={t(($) => $.nav.agents)}
          onLabelClick={() => {
            setAgentsScope("all");
            if (!onAgents) push(p.agents());
          }}
          action={
            <IconButton
              label={t(($) => $.panels.team.new_agent)}
              tooltipSide="bottom"
              className="text-muted-foreground"
              onClick={() => push(p.newAgent())}
            >
              <Plus />
            </IconButton>
          }
        >
          <PanelList>
            <TreeRow
              href={p.agents()}
              label={t(($) => $.panels.team.my_agents)}
              active={onAgents && agentsScope === "mine"}
              icon={<User />}
              expanded={myBotsExpanded}
              onExpandedChange={setMyBotsExpanded}
              listId={myBotsListId}
              toggleLabel={t(($) => $.panels.team.toggle_my_agents)}
              trailing={<PanelCount value={mineCount} />}
              onNavigate={() => setAgentsScope("mine")}
            />
            {myBotsExpanded &&
              myAgents.map((agent) => {
                const href = p.agentDetail(agent.id);
                return (
                  <AgentPanelLink
                    key={agent.id}
                    agent={agent}
                    detail={byAgent.get(agent.id)}
                    active={isPathWithin(pathname, href)}
                    canManage={canManageAgent(agent)}
                    canChat={canChatWith(agent)}
                    description={null}
                    className="ml-5 min-h-[26px] px-2 py-[3px] text-label"
                  />
                );
              })}
            <TreeRow
              href={p.agents()}
              label={t(($) => $.panels.team.generic_agents)}
              active={onAgents && agentsScope === "generic"}
              icon={<Bot />}
              expanded={genericBotsExpanded}
              onExpandedChange={setGenericBotsExpanded}
              listId={genericBotsListId}
              toggleLabel={t(($) => $.panels.team.toggle_generic_agents)}
              trailing={<PanelCount value={genericAgents.length} />}
              onNavigate={() => setAgentsScope("generic")}
            />
            {genericBotsExpanded &&
              genericAgents.map((item) => {
                const actualAgent = agentForTemplate(item.template.id);
                const rowClass =
                  "ml-5 flex min-h-[26px] w-full items-center gap-2.5 rounded-nav-item px-2 py-[3px] text-left text-label transition-colors outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring";
                if (actualAgent) {
                  return (
                    <li key={item.template.id}>
                      <AgentPanelLink
                        agent={actualAgent}
                        detail={byAgent.get(actualAgent.id)}
                        active={isPathWithin(pathname, p.agentDetail(actualAgent.id))}
                        canManage={canManageAgent(actualAgent)}
                        canChat={canChatWith(actualAgent)}
                        description={null}
                        className="ml-5 min-h-[26px] px-2 py-[3px] text-label"
                      />
                    </li>
                  );
                }
                return (
                  <li key={item.template.id}>
                    {hasRuntime && defaultRuntime ? (
                      <AppLink
                        href={`${p.newAgentManual()}?runtime=${encodeURIComponent(defaultRuntime.id)}&template=${encodeURIComponent(item.template.id)}&generic=1`}
                        className={cn(
                          rowClass,
                          "text-nav-item hover:bg-nav-item-hover hover:text-nav-item-hover-foreground",
                        )}
                      >
                        <ActorAvatar
                          name={item.label}
                          initials={item.label.charAt(0).toUpperCase()}
                          isAgent
                          size="md"
                        />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      </AppLink>
                    ) : (
                      <div
                        aria-disabled="true"
                        className={cn(rowClass, "cursor-not-allowed opacity-50")}
                        title={t(($) => $.panels.team.generic_needs_runtime)}
                      >
                        <ActorAvatar
                          name={item.label}
                          initials={item.label.charAt(0).toUpperCase()}
                          isAgent
                          size="md"
                        />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      </div>
                    )}
                  </li>
                );
              })}
          </PanelList>
        </PanelSection>

        <PanelSection
          label={t(($) => $.panels.team.squads_and_members)}
          collapsed={squadsCollapsed}
          onCollapsedChange={setSquadsCollapsed}
          action={
            <IconButton
              label={t(($) => $.panels.team.new_squad)}
              tooltipSide="bottom"
              className="text-muted-foreground"
              onClick={() => useModalStore.getState().open("create-squad")}
            >
              <Plus />
            </IconButton>
          }
        >
          <PanelList>
            {liveSquads.map((squad) => (
              <SquadMembersRow
                key={squad.id}
                squad={squad}
                agents={agents}
                members={members}
                currentUserId={userId ?? null}
              />
            ))}
          </PanelList>
        </PanelSection>

      </PanelBody>
    </>
  );
}
