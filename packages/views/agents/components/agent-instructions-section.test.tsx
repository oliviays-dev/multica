// @vitest-environment jsdom

import { cleanup, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@multica/core/api";
import { WorkspaceSlugProvider } from "@multica/core/paths";
import type { Agent } from "@multica/core/types";
import { renderWithI18n } from "../../test/i18n";
import { AgentInstructionsSection } from "./agent-instructions-section";

const mocks = vi.hoisted(() => ({
  inheritance: [] as Array<Record<string, unknown>>,
}));

vi.mock("@multica/core/api", () => ({
  api: {
    getAgentInheritance: vi.fn(async () => ({ inheritance: mocks.inheritance })),
  },
}));

vi.mock(import("../../navigation"), async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../navigation")>();
  return {
    ...actual,
    AppLink: (({ href, children }: { href: string; children: React.ReactNode }) => (
      <a href={href}>{children}</a>
    )) as unknown as typeof actual.AppLink,
  };
});

const agent = { id: "agent-1", instructions: "Do the work." } as Agent;

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithI18n(
    <QueryClientProvider client={client}>
      <WorkspaceSlugProvider slug="acme">
        <AgentInstructionsSection
          agent={agent}
          canEdit={false}
          onUpdate={vi.fn()}
        />
      </WorkspaceSlugProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.inheritance = [];
  vi.mocked(api.getAgentInheritance).mockClear();
});

afterEach(cleanup);

describe("AgentInstructionsSection", () => {
  it("shows the inherited template provenance", async () => {
    mocks.inheritance = [{
      template_id: "template-1",
      template_name: "Project manager",
      template_role_key: "system_project_manager",
      template_version: 1,
      follow_updates: true,
      compliance_status: "compliant",
    }];
    mount();
    expect(
      await screen.findByText(/Inherited from/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Project manager" })).toHaveAttribute(
      "href",
      "/acme/agent-templates/template-1",
    );
    expect(api.getAgentInheritance).toHaveBeenCalledWith("agent-1");
  });

  it("omits the provenance line for agents without a template", async () => {
    mount();
    await screen.findByText("Do the work.");
    expect(screen.queryByText(/Inherited from/)).not.toBeInTheDocument();
  });
});
