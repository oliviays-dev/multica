// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider } from "@multica/core/i18n/react";
import { RESOURCES } from "../../locales";
import type { Agent } from "@multica/core/types";
import { AgentWorkSidebar } from "./agent-work-mode";

const controllerRef = vi.hoisted(() => ({ current: { start: vi.fn() } }));

vi.mock("./tabs/activity-tab", () => ({
  AgentWorkTaskList: ({ agent }: { agent: Agent }) => (
    <div>task-list:{agent.id}</div>
  ),
}));
vi.mock("./agent-properties-panel", () => ({
  AgentPropertiesPanel: ({ agent }: { agent: Agent }) => (
    <div>configuration:{agent.id}</div>
  ),
}));
vi.mock("../../chat/components/use-chat-session-prefetch", () => ({
  useChatSessionPrefetch: () => vi.fn(),
}));
vi.mock("../../chat/components/chat-thread-list", () => ({
  ChatThreadList: ({
    sessions,
    disableOpenInNewTab,
  }: {
    sessions: { id: string; agent_id: string }[];
    agent?: unknown;
    disableOpenInNewTab?: boolean;
  }) => (
    <div>
      <span>sessions:{sessions.map((s) => s.id).join(",")}</span>
      <span>{disableOpenInNewTab ? "in-place" : "new-tab"}</span>
    </div>
  ),
}));
vi.mock("../../chat/components/use-chat-controller", () => ({
  useChatController: () => ({
    wsId: "ws-1",
    sessions: [
      { id: "s1", agent_id: "agent-1", status: "active" },
      { id: "s2", agent_id: "agent-1", status: "archived" },
      { id: "other", agent_id: "agent-2", status: "active" },
    ],
    sessionsLoaded: true,
    agentsSettled: true,
    activeSessionId: "s1",
    handleStartNewChat: controllerRef.current.start,
    handleSelectSession: vi.fn(),
    archiveSession: vi.fn(),
    setActiveSession: vi.fn(),
  }),
}));

const agent = { id: "agent-1", name: "Lambda" } as Agent;

function renderSidebar() {
  return render(
    <I18nProvider locale="en" resources={RESOURCES}>
      <AgentWorkSidebar
        agent={agent}
        runtime={null}
        runtimes={[]}
        presence={null}
        owner={null}
        members={[]}
        currentUserId="user-1"
        canEdit
        onUpdate={vi.fn(async () => {})}
        onEditAccess={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    </I18nProvider>,
  );
}

describe("AgentWorkSidebar", () => {
  it("makes the task list the default rail tab", () => {
    renderSidebar();
    expect(screen.getByText("task-list:agent-1")).toBeInTheDocument();
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Tasks");
  });

  it("lists only this agent's sessions in the chat rail", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("tab", { name: "Chat" }));
    expect(screen.getByText("sessions:s1,s2")).toBeInTheDocument();
    expect(screen.getByText("in-place")).toBeInTheDocument();
    expect(screen.getByText("2 sessions")).toBeInTheDocument();
  });

  it("starts an isolated new compose session", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("tab", { name: "Chat" }));
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(controllerRef.current.start).toHaveBeenCalledWith(agent);
  });

  it("switches the rail to agent configuration without changing the agent", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("tab", { name: "Configuration" }));
    expect(screen.getByText("configuration:agent-1")).toBeInTheDocument();
    expect(screen.getByRole("tab", { selected: true })).toHaveTextContent("Configuration");
  });
});
