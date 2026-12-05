// @vitest-environment jsdom

import { cleanup, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTemplate } from "@multica/core/agents/templates";
import { renderWithI18n } from "../../test/i18n";
import { api } from "@multica/core/api";
import { AgentTemplatesPage } from "./agent-templates-page";

const mocks = vi.hoisted(() => ({
  templates: [] as AgentTemplate[],
  organizationLinked: false,
  canManage: false,
}));

vi.mock("@multica/core/api", () => ({
  api: {
    listAgentTemplates: vi.fn(async () => ({
      templates: mocks.templates,
      total: mocks.templates.length,
      organization_linked: mocks.organizationLinked,
      can_manage: mocks.canManage,
    })),
  },
}));

vi.mock("@multica/core/hooks", () => ({ useWorkspaceId: () => "ws-1" }));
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
  useNavigation: () => ({ pathname: "/acme/agent-templates", searchParams: new URLSearchParams() }),
}));

function template(overrides: Partial<AgentTemplate> = {}): AgentTemplate {
  return {
    id: "template-1",
    organization_id: "org-1",
    workspace_categories: [],
    role_key: "code_reviewer",
    name: "Code reviewer",
    description: "Reviews changes.",
    instructions_core: "",
    behavior_guardrails: [],
    goals: [],
    workflow_steps: [],
    allowed_tool_categories: [],
    denied_tool_categories: [],
    composio_allowlist: [],
    allowed_skill_categories: [],
    default_model: "",
    max_concurrent_tasks: 1,
    status: "active",
    version: 1,
    created_by: "user-1",
    created_at: "",
    updated_at: "",
    ...overrides,
  } as AgentTemplate;
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithI18n(
    <QueryClientProvider client={client}><AgentTemplatesPage /></QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.templates = [];
  mocks.organizationLinked = false;
  mocks.canManage = false;
});
afterEach(cleanup);

describe("AgentTemplatesPage", () => {
  it("lists active workspace templates without managed-library access", async () => {
    mount();
    await screen.findByText("No agent templates yet");
    expect(api.listAgentTemplates).toHaveBeenCalledWith({ include_inactive: false });
  });

  it("keeps creation visible and explains standalone workspace limits", async () => {
    mount();
    await screen.findByText("No agent templates yet");
    expect(screen.getByRole("link", { name: /New template/ })).toHaveAttribute(
      "href",
      "/acme/agent-templates/new",
    );
    expect(screen.getByText("Agent templates require an organization-linked workspace.")).toBeInTheDocument();
  });

  it("keeps an empty managed library actionable", async () => {
    mocks.organizationLinked = true;
    mocks.canManage = true;
    mount();
    expect(await screen.findByRole("link", { name: /New template/ })).toHaveAttribute(
      "href",
      "/acme/agent-templates/new",
    );
  });

  it("links the management editor for each template", async () => {
    mocks.templates = [template()];
    mount();
    const link = await screen.findByRole("link", { name: /Code reviewer.*code_reviewer/s });
    expect(link).toHaveAttribute("href", "/acme/agent-templates/template-1");
    expect(screen.getByText("Active")).toBeInTheDocument();
  });

});
