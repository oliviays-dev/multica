// @vitest-environment jsdom

import type { ReactNode } from "react";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_AGENT_DRAFT } from "@multica/core/agents";
import { renderWithI18n } from "../../test/i18n";
import { ManualCreateAgentPage } from "./manual-create-agent-page";

const nav = vi.hoisted(() => ({
  pathname: "/acme/agents/new/manual",
  searchParams: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
}));
const setDraft = vi.hoisted(() => vi.fn());
const template = vi.hoisted(() => ({
  id: "template-1",
  name: "知识大师",
  description: "整理工作区中的知识库。",
  avatar_url: null,
  conversation_starters: [{ label: "Ask", prompt: "Search the knowledge base." }],
  permission_scope: "workspace",
}));

vi.mock("@multica/core/api", () => ({ api: {} }));
vi.mock("@multica/core/hooks", () => ({ useWorkspaceId: () => "ws-test" }));
vi.mock("@multica/core/paths", () => ({
  useWorkspacePaths: () => ({
    newAgent: () => "/acme/agents/new",
    newAgentManual: () => "/acme/agents/new/manual",
  }),
}));
vi.mock("@multica/core/workspace/queries", () => ({
  agentListOptions: () => ({ queryKey: ["agents"], queryFn: () => [] }),
}));
vi.mock("../../navigation", () => ({
  useNavigation: () => nav,
  useBackOrReplace: () => vi.fn(),
}));
vi.mock("./use-create-agent-form", () => ({
  useCreateAgentForm: () => ({
    draft: { ...EMPTY_AGENT_DRAFT, runtimeId: "rt-1" },
    setDraft,
    runtimes: [],
    runtimesLoading: false,
    runtimesSettled: true,
    usableRuntimes: [],
    selectedRuntime: null,
    members: [],
    currentUserId: "user-1",
    draftReady: true,
  }),
}));
vi.mock("./use-create-agent-submit", () => ({
  useCreateAgentSubmit: () => ({
    creating: false,
    nameError: null,
    formError: null,
    clearNameError: vi.fn(),
    create: vi.fn(),
  }),
}));
vi.mock("./use-duplicate-draft-seed", () => ({ useDuplicateDraftSeed: () => {} }));
vi.mock("./use-manual-draft-sync", () => ({
  useManualDraftSync: () => {},
  clearManualDraftForOwner: vi.fn(),
}));
vi.mock("./agent-configuration-panel", () => ({ AgentConfigurationPanel: () => null }));
vi.mock("./template-picker", () => ({
  TemplatePicker: ({ onConfirm, onBack }: {
    onConfirm: (templates: unknown[], suggestion: unknown) => void;
    onBack: () => void;
  }) => (
    <div>
      <div>template-picker</div>
      <button type="button" onClick={() => onConfirm([template], { merged_config: {} })}>
        confirm template
      </button>
      <button type="button" onClick={onBack}>back from templates</button>
    </div>
  ),
}));
vi.mock("./merge-editor", () => ({
  MergeEditor: ({ templates, onConfirm }: {
    templates: unknown[];
    onConfirm: (templates: unknown[], instructions: string, guardrails: string[]) => void;
  }) => (
    <div>
      <div>merge-editor</div>
      <button type="button" onClick={() => onConfirm(templates, "merged instructions", [])}>
        apply merge
      </button>
    </div>
  ),
}));
vi.mock("./create-agent-footer", () => ({ CreateAgentFooter: () => null }));
vi.mock("./create-shell", () => ({
  AgentCreateShell: ({ children }: { children: ReactNode }) => <>{children}</>,
  AgentCreateChip: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => (
    <QueryClientProvider client={qc}>
      <ManualCreateAgentPage />
    </QueryClientProvider>
  );
  const view = renderWithI18n(page());
  return { refresh: () => view.rerender(page()) };
}

describe("ManualCreateAgentPage runtime guard", () => {
  beforeEach(() => {
    nav.pathname = "/acme/agents/new/manual";
    nav.searchParams = new URLSearchParams();
    nav.replace.mockClear();
  });
  afterEach(cleanup);

  it("sends a visit without a runtime back to step 1", () => {
    mount();
    expect(nav.replace).toHaveBeenCalledWith("/acme/agents/new");
  });

  it("stays put when a runtime is chosen", () => {
    nav.searchParams = new URLSearchParams("runtime=rt-1");
    mount();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  // Desktop: creating replaces the tab URL with the done page while this
  // route is still rendered.
  it("does not redirect once the location has moved to the done page", () => {
    nav.searchParams = new URLSearchParams("runtime=rt-1");
    const view = mount();
    nav.pathname = "/acme/agents/new/done/agent-1";
    nav.searchParams = new URLSearchParams();
    view.refresh();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("opens the template picker instead of starting an AI session", async () => {
    nav.searchParams = new URLSearchParams("runtime=rt-1");
    mount();

    fireEvent.click(screen.getByRole("button", { name: "Use a template" }));
    expect(await screen.findByText("template-picker")).toBeInTheDocument();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("copies template identity and instructions after merging", () => {
    nav.searchParams = new URLSearchParams("runtime=rt-1");
    mount();

    fireEvent.click(screen.getByRole("button", { name: "Use a template" }));
    fireEvent.click(screen.getByRole("button", { name: "confirm template" }));
    fireEvent.click(screen.getByRole("button", { name: "apply merge" }));

    expect(setDraft).toHaveBeenCalledTimes(1);
    const update = setDraft.mock.calls.at(0)?.[0] as
      | ((draft: unknown) => Record<string, unknown>)
      | undefined;
    const next = update?.({ ...EMPTY_AGENT_DRAFT, runtimeId: "rt-1" });
    expect(next).toMatchObject({
      name: "知识大师",
      description: "整理工作区中的知识库。",
      conversationStarters: [{ label: "Ask", prompt: "Search the knowledge base." }],
      permissionScope: "workspace",
      instructions: "merged instructions",
      inheritTemplateIds: ["template-1"],
    });
  });
});
