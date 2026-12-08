import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@multica/core/i18n/react";
import { configStore } from "@multica/core/config";
import { useDocDraftStore } from "@multica/core/docs";
import { DOCS_V1_FLAG } from "@multica/core/feature-flags";
import type { Doc } from "@multica/core/types";
import { DocPage } from "./doc-page";
import {
  localFileManagerKind,
  saveTextFile,
  saveTextFileAndReveal,
} from "../../platform/document-export";
import enDocs from "../../locales/en/docs.json";
import enEditor from "../../locales/en/editor.json";
import enIssues from "../../locales/en/issues.json";

const apiMock = vi.hoisted(() => ({
  getDoc: vi.fn(),
  updateDoc: vi.fn(),
  listDocTree: vi.fn(),
  listDocComments: vi.fn(),
  listMembers: vi.fn(),
  listAgents: vi.fn(),
}));
vi.mock("@multica/core/api", () => ({ api: apiMock, ApiError: class extends Error {} }));
vi.mock("@multica/core/hooks", async (original) => ({
  ...(await original<object>()),
  useWorkspaceId: () => "ws",
}));
vi.mock("@multica/core/platform", async (original) => ({
  ...(await original<object>()),
  getCurrentWsId: () => "ws",
}));
vi.mock("@multica/core/auth", () => ({
  useAuthStore: Object.assign(vi.fn(), { getState: () => ({ user: { id: "me" } }) }),
}));
vi.mock("@multica/core/paths", async (original) => ({
  ...(await original<object>()),
  useWorkspacePaths: () => ({
    docs: () => "/ws/docs",
    docDetail: (id: string) => `/ws/docs/${id}`,
    docFolder: (id: string) => `/ws/docs/folders/${id}`,
    docHistory: (id: string) => `/ws/docs/${id}/history`,
  }),
}));
vi.mock("@multica/core/workspace/hooks", () => ({
  useActorName: () => ({ getActorName: () => "Me" }),
}));
vi.mock("../../navigation", () => ({
  useNavigation: () => ({
    pathname: "/ws/docs/runbook",
    push: vi.fn(),
    getShareableUrl: (path: string) => path,
    searchParams: new URLSearchParams(),
  }),
  AppLink: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("../../editor", () => ({
  ContentEditor: ({ value, onUpdate }: { value: string; onUpdate: (value: string) => void }) => (
    <textarea aria-label="Body" value={value} onChange={(event) => onUpdate(event.target.value)} />
  ),
  ReadonlyContent: ({ content }: { content: string }) => <div>{content}</div>,
  useEditorUpload: () => ({ uploadWithToast: vi.fn() }),
}));
vi.mock("./use-doc-collab", () => ({
  useDocCollab: () => ({ mode: "solo" }),
}));
vi.mock("@multica/core/realtime", () => ({ useWS: () => ({ collabUrl: "ws://collab.test/collab" }) }));
vi.mock("./doc-live-session", () => ({
  liveEditingOff: new Set(["ws://collab.test/collab"]),
  peekDocLive: () => undefined,
  findDocSession: () => undefined,
  prefetchDocLive: () => Promise.resolve({ enabled: false }),
}));
vi.mock("./use-prefetch-doc", () => ({ usePrefetchDoc: () => () => ({}), useWarmDocPage: () => undefined }));
vi.mock("../../common/actor-avatar", () => ({ ActorAvatar: () => null }));
vi.mock("../../layout/breadcrumb-header", () => ({
  BreadcrumbHeader: ({ actions }: { actions?: React.ReactNode }) => <header>{actions}</header>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@multica/ui/lib/clipboard", () => ({ copyText: vi.fn().mockResolvedValue(true) }));
vi.mock("@multica/ui/components/ui/dropdown-menu", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@multica/ui/components/ui/dropdown-menu")>();
  const Item = ({
    children,
    onClick,
    render,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
    render?: React.ReactNode;
  }) =>
    render ?? (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    );
  return {
    ...actual,
    DropdownMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    DropdownMenuTrigger: ({ render }: { render: React.ReactNode }) => <>{render}</>,
    DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DropdownMenuItem: Item,
    DropdownMenuSeparator: () => null,
  };
});
vi.mock("../../platform/document-export", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../platform/document-export")>();
  return {
    ...actual,
    localFileManagerKind: vi.fn(),
    saveTextFile: vi.fn(),
    saveTextFileAndReveal: vi.fn(),
  };
});

const doc: Doc = {
  id: "runbook",
  workspaceId: "ws",
  folderId: null,
  title: "Release runbook",
  content: "Steps",
  revision: 1,
  versionCount: 1,
  createdByType: "member",
  createdById: "me",
  updatedByType: "member",
  updatedById: "me",
  createdAt: "2026-11-18T00:00:00Z",
  updatedAt: "2026-11-18T00:00:00Z",
};

let qc: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  configStore.getState().setFeatureFlags({ [DOCS_V1_FLAG]: true });
  useDocDraftStore.getState().clearDraft();
  vi.mocked(localFileManagerKind).mockReturnValue(null);
  vi.mocked(saveTextFile).mockResolvedValue({ ok: true });
  vi.mocked(saveTextFileAndReveal).mockResolvedValue({ ok: true, path: "/Downloads/runbook.md" });
  qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  apiMock.getDoc.mockResolvedValue(doc);
  apiMock.listDocTree.mockResolvedValue({ folders: [], docs: [doc] });
  apiMock.listDocComments.mockResolvedValue([]);
  apiMock.listMembers.mockResolvedValue([]);
  apiMock.listAgents.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  qc.clear();
});

function mount() {
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale="en" resources={{ en: { docs: enDocs, editor: enEditor, issues: enIssues } }}>
        <DocPage docId="runbook" />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

it("downloads the current doc as Markdown", async () => {
  mount();
  const body = await screen.findByLabelText("Body");
  fireEvent.change(body, { target: { value: "Updated steps" } });
  fireEvent.click(await screen.findByRole("button", { name: "Download" }));

  await waitFor(() =>
    expect(saveTextFile).toHaveBeenCalledWith({
      filename: "Release runbook.md",
      content: "# Release runbook\n\nUpdated steps",
    }),
  );
  expect(saveTextFileAndReveal).not.toHaveBeenCalled();
});

it("offers Finder reveal only on desktop and sends the reveal request", async () => {
  vi.mocked(localFileManagerKind).mockReturnValue("finder");
  mount();
  const item = await screen.findByRole("button", { name: "Show in Finder" });
  expect(screen.queryByRole("button", { name: "Download" })).toBeTruthy();
  fireEvent.click(item);

  await waitFor(() =>
    expect(saveTextFileAndReveal).toHaveBeenCalledWith({
      filename: "Release runbook.md",
      content: "# Release runbook\n\nSteps",
    }),
  );
});
