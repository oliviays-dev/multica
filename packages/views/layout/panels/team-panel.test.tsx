import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentTaskSnapshotOptions } from "@multica/core/agents";
import { useAgentsViewStore } from "@multica/core/agents/stores";
import { api } from "@multica/core/api";
import { createAuthStore, registerAuthStore, useAuthStore } from "@multica/core/auth";
import { WorkspaceSlugProvider } from "@multica/core/paths";
import { runtimeListOptions } from "@multica/core/runtimes/queries";
import type { Agent, AgentRuntime, AgentTask, MemberWithUser, Squad, User } from "@multica/core/types";
import { useSidebarTreeStore } from "@multica/core/issues/stores/sidebar-tree-store";
import { useModalStore } from "@multica/core/modals";
import {
  agentListOptions,
  memberListOptions,
  skillListOptions,
  squadListOptions,
  workspaceListOptions,
} from "@multica/core/workspace/queries";
import {
  agentTemplatesOptions,
  SYSTEM_AGENT_TEMPLATE_ROLE_KEYS,
  type AgentTemplate,
} from "@multica/core/agents/templates";
import { NavigationProvider, type NavigationAdapter } from "../../navigation";
import { MotionProvider } from "../../common/motion-provider";
import { renderWithI18n } from "../../test/i18n";
import { TeamPanel } from "./team-panel";

vi.mock("@multica/core/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@multica/core/api")>()),
  api: {
    getIssue: vi.fn(() => new Promise(() => {})),
    getBaseUrl: () => "http://localhost",
  },
}));

const WS = "ws-test";
const NOW = Date.parse("2026-11-04T08:00:00Z");
const adapter: NavigationAdapter = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  pathname: "/acme/runtimes",
  searchParams: new URLSearchParams(),
  hash: "",
  getShareableUrl: (path) => path,
};

function runtime(overrides: Partial<AgentRuntime> = {}): AgentRuntime {
  return {
    id: "rt-online",
    workspace_id: WS,
    daemon_id: "daemon-1",
    name: "Claude (dev.local)",
    runtime_mode: "local",
    provider: "claude",
    launch_header: "",
    status: "online",
    device_info: "dev.local",
    metadata: {},
    owner_id: "user-1",
    visibility: "private",
    last_seen_at: new Date(NOW - 42 * 60_000).toISOString(),
    created_at: new Date(NOW - 60 * 60_000).toISOString(),
    updated_at: new Date(NOW - 60 * 60_000).toISOString(),
    ...overrides,
  };
}

let qc: QueryClient;
const CURRENT_USER_ID = "user-1";

beforeEach(() => {
  vi.mocked(api.getIssue).mockClear();
  useSidebarTreeStore.setState({ workingCollapsed: false, needsAttentionCollapsed: false });
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  registerAuthStore(
    createAuthStore({
      api,
      storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    }),
  );
  useAuthStore.getState().setUser({
    id: CURRENT_USER_ID,
    name: "Alex Chen",
    email: "alex@example.com",
    avatar_url: null,
  } as User);
  useAgentsViewStore.setState({ scope: "all", search: "" });
  qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  qc.setQueryData(workspaceListOptions().queryKey, [{
    id: WS,
    name: "Acme",
    slug: "acme",
    description: null,
    context: null,
    settings: {},
    repos: [],
    issue_prefix: "ACM",
    avatar_url: null,
    created_at: new Date(NOW).toISOString(),
    updated_at: new Date(NOW).toISOString(),
  }]);
  for (const options of [
    agentListOptions(WS),
    agentTaskSnapshotOptions(WS),
    memberListOptions(WS),
    skillListOptions(WS),
    squadListOptions(WS),
  ]) {
    qc.setQueryData(options.queryKey, []);
  }
});

afterEach(() => {
  qc.clear();
  vi.restoreAllMocks();
});

function renderPanel(runtimes: AgentRuntime[]) {
  qc.setQueryData(runtimeListOptions(WS).queryKey, runtimes);
  return renderWithI18n(
    <QueryClientProvider client={qc}>
      <WorkspaceSlugProvider slug="acme">
        <NavigationProvider value={adapter}>
          <MotionProvider>
            <TeamPanel />
          </MotionProvider>
        </NavigationProvider>
      </WorkspaceSlugProvider>
    </QueryClientProvider>,
  );
}

function seedAgents(count: number, status: "running" | "queued" = "running") {
  const agents: Agent[] = Array.from({ length: count }, (_, index) => ({
    id: `${status}-${index}`,
    name: `${status} agent ${index + 1}`,
    workspace_id: WS,
    runtime_id: status === "running" ? "rt-online" : "rt-offline",
    description: "",
    instructions: "",
    avatar_url: null,
    runtime_mode: "local",
    runtime_config: {},
    custom_args: [],
    visibility: "workspace",
    permission_mode: "public_to",
    invocation_targets: [],
    status: "idle",
    max_concurrent_tasks: 6,
    model: "",
    owner_id: null,
    skills: [],
    created_at: new Date(NOW).toISOString(),
    updated_at: new Date(NOW).toISOString(),
    archived_at: null,
    archived_by: null,
  }));
  const tasks: AgentTask[] = agents.map((agent) => ({
    id: `task-${agent.id}`,
    agent_id: agent.id,
    runtime_id: agent.runtime_id,
    issue_id: `issue-${agent.id}`,
    status,
    priority: 0,
    dispatched_at: null,
    started_at: status === "running" ? new Date(NOW).toISOString() : null,
    completed_at: null,
    result: null,
    error: null,
    created_at: new Date(NOW).toISOString(),
  }));
  qc.setQueryData<Agent[]>(agentListOptions(WS).queryKey, (current = []) => [...current, ...agents]);
  qc.setQueryData<AgentTask[]>(agentTaskSnapshotOptions(WS).queryKey, (current = []) => [...current, ...tasks]);
}

function systemTemplate(roleKey: string): AgentTemplate {
  const id = `template-${roleKey}`;
  return {
    id,
    organization_id: "org-1",
    workspace_categories: [],
    role_key: roleKey,
    name: roleKey,
    description: "",
    instructions_core: "",
    behavior_guardrails: [],
    goals: {},
    workflow_steps: [],
    allowed_tool_categories: [],
    denied_tool_categories: [],
    composio_allowlist: [],
    allowed_skill_categories: [],
    default_model: "",
    max_concurrent_tasks: 1,
    conversation_starters: [],
    skill_ids: [],
    permission_scope: "workspace",
    member_ids: [],
    status: "active",
    is_system: true,
    version: 1,
    created_by: "user-1",
    created_at: new Date(NOW).toISOString(),
    updated_at: new Date(NOW).toISOString(),
  };
}

describe("TeamPanel agent previews", () => {
  it("previews five of 100 working agents, retaining the total and only fetching visible issue labels", async () => {
    const getIssue = vi.mocked(api.getIssue);
    seedAgents(100);
    renderPanel([runtime()]);

    const working = within(screen.getByRole("region", { name: "Working now" }));
    expect(working.getByText("100")).toBeInTheDocument();
    expect(working.getAllByRole("link")).toHaveLength(5);
    expect(working.queryByText("running agent 6")).not.toBeInTheDocument();
    await waitFor(() => expect(getIssue).toHaveBeenCalledTimes(5));
    expect(screen.getByRole("link", { name: /^My agents/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^All agents/ })).not.toBeInTheDocument();

    fireEvent.click(working.getByRole("button", { name: "Show 95 more..." }));
    expect(working.getAllByRole("link")).toHaveLength(100);
    expect(working.getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(working.getByRole("button", { name: "Show fewer" }));
    expect(working.getAllByRole("link")).toHaveLength(5);
  });

  it("lists the viewer's agents under My agents", () => {
    seedAgents(2);
    qc.setQueryData<Agent[]>(agentListOptions(WS).queryKey, (current = []) =>
      current.map((agent) => ({ ...agent, owner_id: CURRENT_USER_ID })),
    );
    renderPanel([runtime()]);

    expect(screen.getByRole("link", { name: /^My agents/ })).toHaveAttribute(
      "href",
      "/acme/agents",
    );
    const childLinks = screen
      .queryAllByRole("link", { name: /running agent [12]/ })
      .filter((link) => link.className.includes("ml-5"));
    expect(childLinks.map((link) => link.textContent?.trim())).toEqual([
      "running agent 1",
      "running agent 2",
    ]);
    expect(childLinks.every((link) => link.getAttribute("href")?.startsWith("/acme/agents/"))).toBe(true);
  });

  it("opens the new-agent flow from the Agents section action", () => {
    renderPanel([runtime()]);

    const agentsSection = screen.getByRole("region", { name: "Agents" });
    fireEvent.click(within(agentsSection).getByRole("button", { name: "New agent" }));

    expect(adapter.push).toHaveBeenCalledWith("/acme/agents/new");
  });

  it("filters the agents page to generic bots when their sidebar header is clicked", () => {
    const templates = SYSTEM_AGENT_TEMPLATE_ROLE_KEYS.map(systemTemplate);
    qc.setQueryData(agentTemplatesOptions(WS).queryKey, { templates, total: templates.length, can_manage: false });
    const genericBots: Agent[] = templates.map((template, index) => ({
      id: `generic-${index}`,
      name: `Generic ${index}`,
      workspace_id: WS,
      runtime_id: "rt-online",
      description: "",
      instructions: "",
      avatar_url: null,
      runtime_mode: "local",
      runtime_config: {},
      custom_args: [],
      visibility: "workspace",
      permission_mode: "public_to",
      invocation_targets: [],
      status: "idle",
      max_concurrent_tasks: 1,
      model: "",
      owner_id: CURRENT_USER_ID,
      skills: [],
      created_at: new Date(NOW).toISOString(),
      updated_at: new Date(NOW).toISOString(),
      archived_at: null,
      archived_by: null,
      system_key: `generic_agent:${template.id}`,
    }));
    qc.setQueryData<Agent[]>(agentListOptions(WS).queryKey, (current = []) => [
      ...current,
      ...genericBots,
    ]);
    renderPanel([runtime()]);

    fireEvent.click(screen.getByRole("link", { name: /Generic agents/ }));

    expect(useAgentsViewStore.getState().scope).toBe("generic");
    expect(adapter.push).toHaveBeenCalledWith("/acme/agents");
  });

  it("collapses and expands bot child rows from their headers", () => {
    const idleBot: Agent = {
      id: "idle-bot",
      name: "Idle bot",
      workspace_id: WS,
      runtime_id: "rt-online",
      description: "",
      instructions: "",
      avatar_url: null,
      runtime_mode: "local",
      runtime_config: {},
      custom_args: [],
      visibility: "workspace",
      permission_mode: "public_to",
      invocation_targets: [],
      status: "idle",
      max_concurrent_tasks: 1,
      model: "",
      owner_id: CURRENT_USER_ID,
      skills: [],
      created_at: new Date(NOW).toISOString(),
      updated_at: new Date(NOW).toISOString(),
      archived_at: null,
      archived_by: null,
    };
    qc.setQueryData<Agent[]>(agentListOptions(WS).queryKey, [idleBot]);
    const templates = SYSTEM_AGENT_TEMPLATE_ROLE_KEYS.map(systemTemplate);
    qc.setQueryData(agentTemplatesOptions(WS).queryKey, { templates, total: templates.length, can_manage: false });
    renderPanel([runtime()]);

    const myToggle = screen.getByRole("button", { name: "Show or hide my agents" });
    const genericToggle = screen.getByRole("button", { name: "Show or hide generic agents" });
    expect(myToggle).toHaveAttribute("aria-expanded", "true");
    expect(genericToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: /Idle bot/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Project manager/ })).toBeInTheDocument();

    fireEvent.click(myToggle);
    fireEvent.click(genericToggle);
    expect(myToggle).toHaveAttribute("aria-expanded", "false");
    expect(genericToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: /Idle bot/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Project manager/ })).not.toBeInTheDocument();

    fireEvent.click(myToggle);
    fireEvent.click(genericToggle);
    expect(screen.getByRole("link", { name: /Idle bot/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Project manager/ })).toBeInTheDocument();
  });

  it("previews and collapses each status independently, retaining collapse state on remount", async () => {
    seedAgents(7);
    seedAgents(8, "queued");
    const runtimes = [runtime(), runtime({ id: "rt-offline", status: "offline" })];
    const panel = renderPanel(runtimes);
    const working = within(screen.getByRole("region", { name: "Working now" }));
    const attention = within(screen.getByRole("region", { name: "Needs attention" }));

    expect(working.getAllByRole("link")).toHaveLength(5);
    expect(attention.getAllByRole("link")).toHaveLength(5);
    fireEvent.click(attention.getByRole("button", { name: "Show 3 more..." }));
    expect(attention.getAllByRole("link")).toHaveLength(8);
    expect(working.getAllByRole("link")).toHaveLength(5);

    fireEvent.click(working.getByRole("button", { name: "Working now" }));
    await waitFor(() => expect(working.queryAllByRole("link")).toHaveLength(0));
    expect(working.getByText("7")).toBeInTheDocument();
    expect(attention.getAllByRole("link")).toHaveLength(8);
    fireEvent.click(attention.getByRole("button", { name: "Needs attention" }));
    panel.unmount();
    renderPanel(runtimes);
    expect(screen.getByRole("button", { name: "Working now" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Needs attention" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("running agent 1")).not.toBeInTheDocument();
    expect(screen.queryByText("queued agent 1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Working now" }));
    expect(within(screen.getByRole("region", { name: "Working now" })).getAllByRole("link")).toHaveLength(5);
  });

  it("omits preview controls for lists at the limit and hides empty sections", () => {
    seedAgents(5);
    renderPanel([runtime()]);
    expect(screen.queryByRole("region", { name: "Needs attention" })).not.toBeInTheDocument();
    const working = within(screen.getByRole("region", { name: "Working now" }));
    expect(working.queryByRole("button", { name: /Show/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Working now" })).getAllByRole("link")).toHaveLength(5);
  });

  it("folds multiple running tasks belonging to the same squad into a single squad row alongside standalone agents", () => {
    seedAgents(3);
    qc.setQueryData(squadListOptions(WS).queryKey, [
      {
        id: "squad-jsquad",
        workspace_id: WS,
        name: "JSquad",
        description: "",
        instructions: "",
        avatar_url: null,
        leader_id: "running-0",
        creator_id: "user-1",
        member_count: 2,
        created_at: new Date(NOW).toISOString(),
        updated_at: new Date(NOW).toISOString(),
        archived_at: null,
        archived_by: null,
      },
    ]);
    qc.setQueryData<AgentTask[]>(agentTaskSnapshotOptions(WS).queryKey, (current = []) =>
      current.map((task) =>
        task.agent_id === "running-0" || task.agent_id === "running-1"
          ? { ...task, squad_id: "squad-jsquad" }
          : task,
      ),
    );
    renderPanel([runtime()]);

    const working = within(screen.getByRole("region", { name: "Working now" }));
    // 2 squad tasks collapse into 1 JSquad row + 1 standalone agent row = 2 rows.
    expect(working.getByText("2")).toBeInTheDocument();
    expect(working.getAllByRole("link")).toHaveLength(2);
    expect(working.getByText("JSquad")).toBeInTheDocument();
    expect(working.getByText("running agent 3")).toBeInTheDocument();
    expect(working.getByText(/running agent 1.*running agent 2/)).toBeInTheDocument();
  });
});
describe("TeamPanel agent menu", () => {
  it("opens the agents page's row menu on right-click", async () => {
    seedAgents(1);
    renderPanel([runtime()]);

    fireEvent.contextMenu(screen.getByText("running agent 1"), { clientX: 20, clientY: 40 });
    const menu = await screen.findByRole("menu");
    expect(
      Array.from(menu.querySelectorAll('[role="menuitem"]'), (el) => el.textContent?.trim()),
    ).toEqual(["Open in new tab", "Settings", "Duplicate"]);
  });
});
describe("TeamPanel squad members", () => {
  function seedSquadWithMembers() {
    qc.setQueryData<Agent[]>(agentListOptions(WS).queryKey, (current = []) =>
      current.map((agent) => ({ ...agent, id: "agent-1", name: "Engineer", owner_id: "user-1" })),
    );
    const squad: Squad = {
      id: "squad-jsquad",
      workspace_id: WS,
      name: "JSquad",
      description: "",
      instructions: "",
      avatar_url: null,
      leader_id: "agent-1",
      creator_id: "user-1",
      member_count: 2,
      member_preview: [
        { member_type: "agent", member_id: "agent-1", role: "leader" },
        { member_type: "member", member_id: "user-1", role: "测试" },
      ],
      created_at: new Date(NOW).toISOString(),
      updated_at: new Date(NOW).toISOString(),
      archived_at: null,
      archived_by: null,
    };
    const members: MemberWithUser[] = [{
      id: "member-1",
      workspace_id: WS,
      user_id: "user-1",
      role: "owner",
      created_at: new Date(NOW).toISOString(),
      name: "Alex Chen",
      email: "alex@example.com",
      avatar_url: null,
    }];
    qc.setQueryData(squadListOptions(WS).queryKey, [squad]);
    qc.setQueryData(memberListOptions(WS).queryKey, members);
  }

  it("lists squad members one per row and routes agents and people to their detail pages", async () => {
    seedAgents(1);
    seedSquadWithMembers();
    renderPanel([]);

    const teamToggle = screen.getByRole("button", { name: "My team" });
    expect(teamToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(teamToggle);
    expect(teamToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Toggle members for JSquad" }));
    expect(await screen.findByRole("link", { name: /Engineer·AI/ })).toHaveAttribute(
      "href",
      "/acme/agents/agent-1?mode=work",
    );
    expect(document.querySelector('[data-leader-avatar="true"]')).toBeTruthy();
    expect(screen.getByText("leader")).toBeInTheDocument();
    expect(screen.getByText("测试")).toBeInTheDocument();
    const memberLink = screen
      .getAllByRole("link", { name: /Alex Chen/ })
      .find((link) => link.getAttribute("href") === "/acme/members/user-1");
    expect(memberLink).toBeDefined();
    expect(memberLink).toHaveAttribute("href", "/acme/members/user-1");
  });

  it("collapses and re-expands the squad member rows", async () => {
    seedAgents(1);
    seedSquadWithMembers();
    renderPanel([]);
    const squadMemberLink = () =>
      screen
        .queryAllByRole("link", { name: /Alex Chen/ })
        .filter((link) => link.getAttribute("href") === "/acme/members/user-1" && link.className.includes("ml-5"));
    fireEvent.click(screen.getByRole("button", { name: "My team" }));
    fireEvent.click(screen.getByRole("button", { name: "Toggle members for JSquad" }));
    await waitFor(() => expect(squadMemberLink()).toBeDefined());

    fireEvent.click(screen.getByRole("button", { name: "Toggle members for JSquad" }));
    await waitFor(() => expect(squadMemberLink()).toHaveLength(0));

    fireEvent.click(screen.getByRole("button", { name: "Toggle members for JSquad" }));
    await waitFor(() => expect(squadMemberLink()).toHaveLength(1));
  });
});

describe("TeamPanel create squad entry", () => {
  it("opens the squad creation modal from the section action", () => {
    useModalStore.getState().close();
    renderPanel([]);

    fireEvent.click(screen.getByRole("button", { name: "New squad" }));
    expect(useModalStore.getState().modal).toBe("create-squad");
    expect(useModalStore.getState().data).toBeNull();
    useModalStore.getState().close();
  });
});
