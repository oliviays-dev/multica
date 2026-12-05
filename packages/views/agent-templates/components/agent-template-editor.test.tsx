// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "../../test/i18n";
import { AgentTemplateEditor } from "./agent-template-editor";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@multica/core/api", () => ({
  api: {
    getAgentTemplate: (...args: unknown[]) => mocks.get(...args),
    listAgentTemplates: (...args: unknown[]) => mocks.list(...args),
    createAgentTemplate: (input: unknown) => mocks.create(input),
    updateAgentTemplate: (_id: string, input: unknown) => mocks.update(input),
  },
}));

// The shared panel is covered by its own suite; this test pins template
// persistence and the absence of the execution section.
vi.mock("../../agents/create/agent-configuration-panel", () => ({
  AgentConfigurationPanel: (props: {
    includeExecution?: boolean;
    onChange: (draft: unknown) => void;
  }) => (
    <div data-testid="agent-configuration-panel" data-include-execution={String(props.includeExecution)}>
      <button type="button" onClick={() => props.onChange({
        name: "Deep research",
        description: "",
        instructions: "",
        conversationStarters: [{ label: "Research", prompt: "Research the topic." }],
        avatarUrl: null,
        skillIds: new Set(["skill-1"]),
        permissionScope: "members",
        memberIds: new Set(["user-2"]),
      })}>seed</button>
    </div>
  ),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@multica/core/hooks", () => ({ useWorkspaceId: () => "ws-1" }));
vi.mock("@multica/core/auth", () => {
  const state = { user: { id: "user-1" } };
  const useAuthStore = Object.assign(
    (selector?: (current: typeof state) => unknown) => selector?.(state) ?? state,
    { getState: () => state },
  );
  return { useAuthStore };
});
vi.mock("@multica/core/paths", () => ({
  useCurrentWorkspace: () => ({ id: "ws-1" }),
  useWorkspacePaths: () => ({
    agentTemplates: () => "/acme/agent-templates",
    agentTemplateNew: () => "/acme/agent-templates/new",
    agentTemplateDetail: (id: string) => `/acme/agent-templates/${id}`,
  }),
}));
vi.mock("../../navigation", () => ({
  AppLink: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
  useNavigation: () => ({ pathname: "/acme/agent-templates/new", searchParams: new URLSearchParams(), replace: mocks.replace }),
}));
vi.mock("../../common/avatar-upload-control", () => ({
  AvatarUploadControl: () => <div>avatar</div>,
}));

function mount(templateId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithI18n(
    <QueryClientProvider client={client}>
      <AgentTemplateEditor templateId={templateId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset().mockResolvedValue(null);
  mocks.list.mockReset().mockResolvedValue({
      templates: [],
      total: 0,
      organization_linked: true,
      can_manage: true,
    });
  mocks.create.mockReset().mockResolvedValue({ id: "template-1" });
  mocks.update.mockReset().mockResolvedValue({ id: "template-1" });
  mocks.replace.mockReset();
});
afterEach(cleanup);

describe("AgentTemplateEditor", () => {
  it("creates an expert template without any runtime choice", async () => {
    mount();
    const panel = await screen.findByTestId("agent-configuration-panel");
    expect(panel).toHaveAttribute("data-include-execution", "false");
    expect(screen.queryByText("Runtime")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "seed" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/acme/agent-templates"));
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      name: "Deep research",
      conversation_starters: [{ label: "Research", prompt: "Research the topic." }],
      skill_ids: ["skill-1"],
      permission_scope: "members",
      member_ids: ["user-2"],
    }));
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("explains why new-template creation is unavailable without managed-library access", async () => {
    mocks.list.mockResolvedValue({
      templates: [],
      total: 0,
      organization_linked: false,
      can_manage: false,
    });
    mount();
    expect(await screen.findByText("Agent templates require an organization-linked workspace.")).toBeInTheDocument();
    expect(screen.getByTestId("agent-configuration-panel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
  });

  it("shows an active system template without offering template updates", async () => {
    mocks.get.mockResolvedValue({
      id: "system-template",
      is_system: true,
      status: "active",
      name: "Project manager",
    });
    mount("system-template");
    expect(await screen.findByText("Built-in template. Viewing only.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("does not enable create until identity is complete", async () => {
    mount();
    expect(await screen.findByRole("button", { name: "Create" })).toBeDisabled();
  });
});
