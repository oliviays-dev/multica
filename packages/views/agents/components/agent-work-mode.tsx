"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useReducedMotion } from "@multica/core/appearance";
import { chatQuickActionsPendingOptions } from "@multica/core/chat/queries";
import {
  useRegenerateChatQuickActions,
} from "@multica/core/chat/mutations";
import { useQuickActionsPendingTimeout } from "@multica/core/chat/use-quick-actions-pending-timeout";
import { useQuickActionsFailureToast } from "../../chat/components/use-quick-actions-failure-toast";
import { useChatStore } from "@multica/core/chat";
import { sortChatSessions } from "@multica/core/chat/queries";
import { Plus } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { IconButton } from "@multica/ui/components/common/icon-button";
import type { Agent, AgentRuntime, ChatSession, MemberWithUser } from "@multica/core/types";
import type { AgentPresenceDetail } from "@multica/core/agents";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@multica/ui/components/ui/tabs";
import { ChatInput } from "../../chat/components/chat-input";
import {
  ChatMessageList,
  ChatMessageSkeleton,
} from "../../chat/components/chat-message-list";
import { ChatQueue } from "../../chat/components/chat-queue";
import { ChatSessionHeader } from "../../chat/components/chat-session-header";
import { ChatWakeupStrip, useChatWakeups } from "../../chat/components/chat-wakeups";
import { EmptyState } from "../../chat/components/chat-empty-state";
import { OfflineBanner } from "../../chat/components/offline-banner";
import { NoAgentBanner } from "../../chat/components/no-agent-banner";
import { ArchivedAgentBanner } from "../../chat/components/archived-agent-banner";
import { AgentAccessRevokedBanner } from "../../chat/components/agent-access-revoked-banner";
import { RuntimeRequiredBanner } from "../../chat/components/runtime-required-banner";
import { ChatAppRequests } from "../../common/app-requests";
import { useChatAnnotations } from "../../chat/components/use-chat-annotations";
import { ChatThreadList } from "../../chat/components/chat-thread-list";
import { useChatController } from "../../chat/components/use-chat-controller";
import { useChatSessionPrefetch } from "../../chat/components/use-chat-session-prefetch";
import { useAppShell } from "../../layout/app-shell-context";
import { AgentPropertiesPanel } from "./agent-properties-panel";
import { AgentWorkTaskList } from "./tabs/activity-tab";
import { useT } from "../../i18n";

interface AgentWorkModeProps {
  agent: Agent;
  runtime: AgentRuntime | null;
  runtimes: AgentRuntime[];
  presence: AgentPresenceDetail | null;
  owner: MemberWithUser | null;
  members: MemberWithUser[];
  currentUserId: string | null;
  canEdit: boolean;
  onUpdate: (id: string, data: Record<string, unknown>) => Promise<void>;
  onEditAccess: () => void;
  onOpenSettings: () => void;
}

/** The management layout's chat center pane, bound to one agent. */
export function AgentWorkChat({ agent }: { agent: Agent }) {
  const c = useChatController({ isActive: true });
  const reduceMotion = useReducedMotion();
  const { data: quickActionsPending = null } = useQuery(
    chatQuickActionsPendingOptions(c.activeSessionId ?? ""),
  );
  useQuickActionsPendingTimeout(c.activeSessionId ?? null, quickActionsPending);
  useQuickActionsFailureToast(c.activeSessionId ?? null);
  const wakeups = useChatWakeups(c.activeSessionId);
  const regenerateQuickActions = useRegenerateChatQuickActions();
  const annotations = useChatAnnotations({
    sessionId: c.activeSessionId,
    agentName: c.activeAgent?.name,
    enabled:
      !c.isSessionArchived &&
      !c.isAgentArchived &&
      !c.isAgentAccessRevoked &&
      c.isAgentRuntimeBound &&
      !c.noAgent,
  });

  // Work mode owns one agent. The chat tab is intentionally left on the last
  // work-mode target: restoring the pre-mode selection during the mount/unmount
  // race let a stale session overwrite the newly selected agent's bootstrap.
  const setSelectedAgentId = useChatStore((s) => s.setSelectedAgentId);
  const setSelectedProjectId = useChatStore((s) => s.setSelectedProjectId);
  const bootstrappedAgentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!c.sessionsLoaded || !c.agentsSettled) return;
    if (bootstrappedAgentRef.current === agent.id) return;
    bootstrappedAgentRef.current = agent.id;
    const live = useChatStore.getState();
    const currentSession = c.sessions.find((s) => s.id === live.activeSessionId);
    if (currentSession?.agent_id === agent.id) return;
    const session = sortChatSessions(
      c.sessions.filter(
        (s) => s.agent_id === agent.id && s.status !== "archived",
      ),
    )[0];
    setSelectedAgentId(agent.id);
    setSelectedProjectId(null);
    c.setActiveSession(session?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one bootstrap per mounted agent
  }, [agent.id, c.agentsSettled, c.sessions, c.sessionsLoaded]);

  const handleArchive = (session: ChatSession) => {
    if (session.id === c.activeSessionId) {
      setSelectedAgentId(agent.id);
      setSelectedProjectId(null);
      c.setActiveSession(null);
    }
    c.archiveSession(session.id);
  };

  const statusBanner = c.isAgentAccessRevoked ? (
    <AgentAccessRevokedBanner agentName={c.activeAgent?.name} />
  ) : c.noAgent ? (
    <NoAgentBanner />
  ) : c.isAgentArchived ? (
    <ArchivedAgentBanner agentName={c.activeAgent?.name} />
  ) : !c.isAgentRuntimeBound && c.activeAgent ? (
    <RuntimeRequiredBanner agentId={c.activeAgent.id} agentName={c.activeAgent.name} />
  ) : c.availability === "offline" || c.availability === "unstable" ? (
    <OfflineBanner agentName={c.activeAgent?.name} availability={c.availability} />
  ) : null;
  const hasActiveWakeup = wakeups.some((w) => w.status === "active");
  const emptyClass = reduceMotion ? undefined : "animate-chat-enter-fade";

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col @container">
      {c.currentSession ? (
        <ChatSessionHeader
          leading={false}
          session={c.currentSession}
          agent={c.activeAgent}
          onArchive={handleArchive}
        />
      ) : (
        <div className="h-12 shrink-0 border-b bg-background" aria-hidden="true" />
      )}

      {c.showSkeleton ? (
        <ChatMessageSkeleton />
      ) : c.hasMessages ? (
        <ChatMessageList
          key={c.activeSessionId}
          revealKey={c.activeSessionId}
          active
          messages={c.messages}
          pendingTask={c.pendingTask}
          availability={c.availability}
          firstItemIndex={c.firstItemIndex}
          hasOlderMessages={c.hasOlderMessages}
          isFetchingOlderMessages={c.isFetchingOlderMessages}
          onLoadOlderMessages={() => void c.fetchOlderMessages()}
          onQuickAction={(action) => c.handleSend(action.prompt)}
          quickActionsDisabled={
            !!c.pendingTaskId ||
            c.isSessionArchived ||
            c.isAgentArchived ||
            c.isAgentAccessRevoked ||
            !c.isAgentRuntimeBound ||
            c.noAgent
          }
          onRegenerateQuickActions={(message) =>
            c.activeSessionId
              ? regenerateQuickActions.mutateAsync({
                  sessionId: c.activeSessionId,
                  messageId: message.id,
                })
              : undefined
          }
          quickActionsPendingMessageId={quickActionsPending?.message_id ?? null}
          annotations={annotations}
          wakeups={wakeups}
        />
      ) : (
        <div
          key={c.activeSessionId ?? "new"}
          className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", emptyClass)}
        >
          <EmptyState
            agent={c.activeAgent}
            hasSessions={c.sessions.length > 0}
            onPickPrompt={c.sendConversationStarter}
          />
        </div>
      )}

      {statusBanner ? (
        <div className="shrink-0 px-4 pb-1.5">{statusBanner}</div>
      ) : null}
      <div className="shrink-0 px-4">
        <ChatAppRequests sessionId={c.activeSessionId} />
      </div>
      {hasActiveWakeup ? (
        <div className="shrink-0">
          <ChatWakeupStrip sessionId={c.activeSessionId} wakeups={wakeups} />
        </div>
      ) : null}

      <ChatQueue
        tasks={c.pendingTask?.queued_tasks ?? []}
        wakeups={wakeups}
        headStatus={c.pendingTask?.status}
        onSendNow={c.handleSendQueuedTaskNow}
        sendNowDisabled={c.isAgentAccessRevoked}
        onEdit={c.handleEditQueuedTask}
        onRemove={c.handleRemoveQueuedTask}
        onClear={c.handleClearQueuedTasks}
      />

      <ChatInput
        onSend={c.handleSend}
        restoreDraftRequest={c.restoreDraftRequest}
        conversationStarterRequest={c.conversationStarterRequest}
        onConversationStarterApplied={c.handleConversationStarterApplied}
        onRestoreDraftApplied={c.handleRestoreDraftApplied}
        uploadEnabled={c.uploadEnabled && !c.isAgentAccessRevoked}
        onStop={c.handleStop}
        isRunning={!!c.pendingTaskId}
        allowSubmitWhileRunning={c.pendingTask?.supports_queue === true}
        canSteerWhileRunning={c.pendingTask?.can_supplement}
        disabled={
          c.isSessionArchived ||
          c.isAgentArchived ||
          c.isAgentAccessRevoked ||
          !c.isAgentRuntimeBound
        }
        noAgent={c.noAgent}
        agentArchived={c.isAgentArchived}
        agentAccessRevoked={c.isAgentAccessRevoked}
        agentRuntimeRequired={!c.isAgentRuntimeBound}
        agentName={c.activeAgent?.name}
        projects={c.projects}
        projectId={c.activeProjectId}
        projectContextUnsupported={c.projectContextUnsupported}
        onProjectChange={c.handleProjectChange}
        isProjectUpdating={c.isProjectUpdating}
        focusRequest={c.focusInputRequest}
        annotations={annotations}
      />
    </div>
  );
}

/** The Codex-like right rail: task inventory by default, properties on demand. */
export function AgentWorkSidebar({
  agent,
  runtime,
  runtimes,
  presence,
  owner,
  members,
  currentUserId,
  canEdit,
  onUpdate,
  onEditAccess,
  onOpenSettings,
}: AgentWorkModeProps) {
  const { t } = useT("agents");
  const shell = useAppShell();
  // Opening a bot from Chat should keep the user in chat context; everywhere
  // else starts with the team-facing work inventory.
  const [tab, setTab] = useState<"tasks" | "chats" | "configuration">(
    () => (shell?.space === "chat" ? "chats" : "tasks"),
  );

  return (
    <Tabs
      value={tab}
      onValueChange={(value) =>
        setTab(
          value === "configuration" || value === "chats"
            ? value
            : "tasks",
        )
      }
      className="flex h-full min-h-0 flex-col gap-3"
    >
      <TabsList className="w-full shrink-0">
        <TabsTrigger value="chats" className="flex-1">
          {t(($) => $.work_mode.chats_tab)}
        </TabsTrigger>
        <TabsTrigger value="tasks" className="flex-1">
          {t(($) => $.work_mode.tasks_tab)}
        </TabsTrigger>
        <TabsTrigger value="configuration" className="flex-1">
          {t(($) => $.work_mode.configuration_tab)}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="chats" className="flex min-h-0 flex-1 flex-col">
        <AgentChatSessionsPanel agent={agent} visible={tab === "chats"} />
      </TabsContent>
      <TabsContent value="tasks" className="min-h-0 flex-1 overflow-y-auto pr-1" keepMounted>
        <AgentWorkTaskList agent={agent} />
      </TabsContent>
      <TabsContent value="configuration" className="min-h-0 flex-1 overflow-y-auto pr-1" keepMounted>
        <AgentPropertiesPanel
          agent={agent}
          runtime={runtime}
          runtimes={runtimes}
          presence={presence}
          owner={owner}
          members={members}
          currentUserId={currentUserId}
          canEdit={canEdit}
          onUpdate={onUpdate}
          onEditAccess={onEditAccess}
          onOpenSettings={onOpenSettings}
        />
      </TabsContent>
    </Tabs>
  );
}

/** The work rail's per-agent chat sessions, sharing selection with the center pane. */
function AgentChatSessionsPanel({
  agent,
  visible,
}: {
  agent: Agent;
  visible: boolean;
}) {
  const { t } = useT("agents");
  const { t: tChat } = useT("chat");
  // Sidebar selection writes the same store the center pane reads. Keeping
  // this controller passive avoids a second auto-mark-read/message owner.
  const c = useChatController({ isActive: false });
  const agentSessions = useMemo(
    () => c.sessions.filter((session) => session.agent_id === agent.id),
    [agent.id, c.sessions],
  );
  const prefetchSession = useChatSessionPrefetch({
    wsId: c.wsId,
    sessions: agentSessions,
    activeSessionId: c.activeSessionId,
    isActive: visible,
  });

  const handleArchive = (session: ChatSession) => {
    if (session.id === c.activeSessionId) {
      const next = sortChatSessions(
        agentSessions.filter(
          (item) => item.id !== session.id && item.status !== "archived",
        ),
      )[0];
      c.setActiveSession(next?.id ?? null);
    }
    c.archiveSession(session.id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-1 pb-2">
        <span className="min-w-0 flex-1 truncate text-micro font-medium uppercase tracking-wide text-muted-foreground">
          {t(($) => $.work_mode.sessions_label, { count: agentSessions.length })}
        </span>
        <IconButton
          label={tChat(($) => $.window.new_chat_tooltip)}
          tooltipSide="bottom"
          className="text-muted-foreground"
          onClick={() => c.handleStartNewChat(agent)}
        >
          <Plus />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1">
        <ChatThreadList
          sessions={agentSessions}
          agents={[agent]}
          activeSessionId={c.activeSessionId}
          onSelectSession={c.handleSelectSession}
          onArchive={handleArchive}
          onPrefetchSession={prefetchSession}
          disableOpenInNewTab
          groupBySubject={false}
          sortByUpdated
          onNewSession={(threadAgent) => c.handleStartNewChat(threadAgent)}
        />
      </div>
    </div>
  );
}
