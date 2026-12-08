import { beforeEach, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setApiInstance } from "@multica/core/api";
import type { ApiClient } from "@multica/core/api/client";
import type { Doc, DocVersion } from "@multica/core/types";
import { renderWithI18n } from "../../test/i18n";
import { ProjectMemoryPage } from "./project-memory";

vi.mock("@multica/core/hooks", () => ({ useWorkspaceId: () => "ws-1" }));
vi.mock("@multica/core/auth", () => ({
  useAuthStore: Object.assign(
    (selector: (s: { user: { id: string } }) => unknown) => selector({ user: { id: "u1" } }),
    { getState: () => ({ user: { id: "u1" } }) },
  ),
}));
vi.mock("@multica/core/workspace/hooks", () => ({
  useActorName: () => ({ getActorName: () => "Member" }),
}));
vi.mock("../../common/actor-avatar", () => ({ ActorAvatar: () => null }));

// Editor double driven through the real onUpdate contract; ContentEditor's own
// suites cover the editor itself.
vi.mock("../../editor", () => ({
  ReadonlyContent: ({ content }: { content: string }) => (
    <div data-testid="memory-content">{content}</div>
  ),
  ContentEditor: ({
    value,
    onUpdate,
  }: {
    value: string;
    onUpdate?: (markdown: string, baseMarkdown: string) => void;
  }) => (
    <div>
      <div data-testid="memory-draft">{value}</div>
      <button type="button" onClick={() => onUpdate?.("# Edited by test\n", value)}>
        Apply edit
      </button>
    </div>
  ),
}));

function memoryDoc(content: string, revision: number): Doc {
  return {
    id: "doc-1",
    workspaceId: "ws-1",
    folderId: null,
    title: "Project Memory",
    revision,
    versionCount: 2,
    createdByType: "member",
    createdById: "u1",
    updatedByType: "member",
    updatedById: "u1",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
    content,
  };
}

function version(number: number, content: string): DocVersion {
  return {
    docId: "doc-1",
    number,
    title: "Project Memory",
    authorType: "member",
    authorId: "u1",
    message: "",
    action: "edit",
    actionRef: null,
    taskId: null,
    issueId: null,
    docThreadId: null,
    docThreadQuote: null,
    contributors: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    content,
  };
}

let qc: QueryClient;
let api: {
  listProjectDecisions: ReturnType<typeof vi.fn>;
  getProjectMemory: ReturnType<typeof vi.fn>;
  distillProjectMemory: ReturnType<typeof vi.fn>;
  updateDoc: ReturnType<typeof vi.fn>;
  listDocVersions: ReturnType<typeof vi.fn>;
  getDocVersion: ReturnType<typeof vi.fn>;
};

function renderPage() {
  return renderWithI18n(
    <QueryClientProvider client={qc}>
      <ProjectMemoryPage projectId="p1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const versions = [version(1, "# Version one"), version(2, "# Old content")];
  api = {
    listProjectDecisions: vi.fn().mockResolvedValue({ decisions: [], total: 0, counts: { proposed: 0, accepted: 0, rejected: 0, superseded: 0, total: 0 }, can_decide: false }),
    getProjectMemory: vi.fn().mockResolvedValue(memoryDoc("# Old content", 1)),
    distillProjectMemory: vi.fn().mockResolvedValue({ content: "# AI memory", events_consumed: 2, cursor: "2026-01-02T00:00:00Z", updated: true }),
    // The server answers both write shapes with the full updated doc: edits
    // carry `content`; restores echo the restored version's content.
    updateDoc: vi.fn().mockImplementation(async (
      _id: string,
      data: { content?: string; action?: string; actionRef?: number },
    ) => {
      const content = data.action === "restore"
        ? (versions.find((v) => v.number === data.actionRef)?.content ?? "")
        : (data.content ?? "");
      return memoryDoc(content, 2);
    }),
    listDocVersions: vi.fn().mockResolvedValue(versions),
    getDocVersion: vi.fn().mockResolvedValue(versions[0]),
  };
  setApiInstance(api as unknown as ApiClient);
});

it("asks the memory agent to update an existing memory doc", async () => {
  const user = userEvent.setup();
  api.getProjectMemory
    .mockResolvedValueOnce(memoryDoc("# Old content", 1))
    .mockResolvedValueOnce(memoryDoc("# AI memory", 2));
  renderPage();

  await screen.findByTestId("memory-content");
  await user.click(screen.getByRole("button", { name: "AI Memory Assistant" }));

  await waitFor(() => expect(screen.getByTestId("memory-content")).toHaveTextContent("# AI memory"));
  expect(api.distillProjectMemory).toHaveBeenCalledWith("p1");
  expect(api.getProjectMemory).toHaveBeenCalledTimes(2);
});

it("keeps the memory assistant available while editing and applies generated text to the draft", async () => {
  const user = userEvent.setup();
  api.getProjectMemory
    .mockResolvedValueOnce(memoryDoc("# Old content", 1))
    .mockResolvedValueOnce(memoryDoc("# AI memory", 2));
  renderPage();

  await screen.findByTestId("memory-content");
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(screen.getByRole("button", { name: "AI Memory Assistant" }));

  await waitFor(() => expect(screen.getByTestId("memory-draft")).toHaveTextContent("# AI memory"));
  expect(api.distillProjectMemory).toHaveBeenCalledWith("p1");
});

it("reports a clean no-op instead of pretending memory changed", async () => {
  const user = userEvent.setup();
  api.distillProjectMemory.mockResolvedValue({
    content: "", events_consumed: 0, cursor: "2026-01-02T00:00:00Z", updated: false,
  });
  renderPage();

  await screen.findByTestId("memory-content");
  await user.click(screen.getByRole("button", { name: "AI Memory Assistant" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Project memory is already current");
  expect(screen.getByTestId("memory-content")).toHaveTextContent("# Old content");
  expect(api.getProjectMemory).toHaveBeenCalledTimes(1);
});

it("uses the same memory-agent run to create the first memory doc", async () => {
  const user = userEvent.setup();
  api.getProjectMemory
    .mockRejectedValueOnce({ status: 404 })
    .mockResolvedValueOnce(memoryDoc("# AI memory", 1));
  renderPage();

  await user.click(await screen.findByRole("button", { name: "AI Memory Assistant" }));

  await waitFor(() => expect(screen.getByTestId("memory-content")).toHaveTextContent("# AI memory"));
  expect(api.distillProjectMemory).toHaveBeenCalledWith("p1");
  expect(api.getProjectMemory).toHaveBeenCalledTimes(2);
});

it("shows the saved edit after saving instead of reverting to the stale doc", async () => {
  const user = userEvent.setup();
  renderPage();

  const readonly = await screen.findByTestId("memory-content");
  expect(readonly).toHaveTextContent("# Old content");

  await user.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByTestId("memory-draft")).toHaveTextContent("# Old content");

  await user.click(screen.getByRole("button", { name: "Apply edit" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => {
    expect(screen.getByTestId("memory-content")).toHaveTextContent("# Edited by test");
  });
  // The cache was updated from the mutation result; no refetch required.
  expect(api.getProjectMemory).toHaveBeenCalledTimes(1);
  expect(api.updateDoc).toHaveBeenCalledWith(
    "doc-1",
    expect.objectContaining({ content: "# Edited by test\n", baseRevision: 1 }),
  );
});

it("shows the restored version after restoring from history", async () => {
  const user = userEvent.setup();
  renderPage();

  await screen.findByTestId("memory-content");
  await user.click(screen.getByRole("button", { name: "Version history" }));

  await user.click(await screen.findByRole("button", { name: /#1/ }));
  await user.click(screen.getByRole("button", { name: "Restore this version" }));

  await waitFor(() => {
    expect(screen.getByTestId("memory-content")).toHaveTextContent("# Version one");
  });
  expect(api.updateDoc).toHaveBeenCalledWith(
    "doc-1",
    expect.objectContaining({ action: "restore", actionRef: 1, baseRevision: 1 }),
  );
});
