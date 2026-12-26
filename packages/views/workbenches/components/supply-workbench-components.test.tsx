import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BriefPayload,
  WorkbenchDataResponse,
} from "@multica/core/api/schemas";
import { renderWithI18n } from "../../test/i18n";
import { SupplyBrief, Watchlist } from "./supply-workbench-components";

const apiMocks = vi.hoisted(() => ({
  listIssueUnread: vi.fn(),
  subscribeToIssue: vi.fn(),
  unsubscribeFromIssue: vi.fn(),
  setProjectSubscription: vi.fn(),
  markIssueRead: vi.fn(),
  markIssueUnread: vi.fn(),
  markBriefItemRead: vi.fn(),
  markBriefItemUnread: vi.fn(),
}));
const authState = vi.hoisted(() => ({ user: { id: "viewer" } }));

vi.mock("@multica/core/auth", () => ({
  useAuthStore: Object.assign(
    (selector: (state: typeof authState) => unknown) => selector(authState),
    { getState: () => authState },
  ),
}));

vi.mock("@multica/core/api", () => ({ api: apiMocks }));

vi.mock("@multica/core/paths", () => ({
  issueRouteRef: (issue: { identifier: string }) => issue.identifier,
  useCurrentWorkspace: () => ({ id: "ws-1" }),
  useWorkspacePaths: () => ({
    issueDetail: (id: string) => `/ws/issues/${id}`,
    projectDetail: (id: string) => `/ws/projects/${id}`,
  }),
}));

vi.mock("../../navigation", () => ({
  AppLink: ({ href, children, ...props }: React.ComponentProps<"a">) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

type WorkbenchIssue = NonNullable<WorkbenchDataResponse["sources"]["issues"]>["items"][number];
type WorkbenchProject = NonNullable<WorkbenchDataResponse["sources"]["projects"]>["items"][number];

const issue: WorkbenchIssue = {
  id: "issue-1",
  workspace_id: "ws-1",
  number: 1,
  identifier: "SUP-1",
  title: "Secure capacity",
  description: "Capacity is blocked.",
  status: "blocked",
  priority: "urgent",
  assignee_type: "member",
  assignee_id: "viewer",
  creator_type: "member",
  creator_id: "viewer",
  parent_issue_id: null,
  project_id: "project-1",
  position: 0,
  stage: null,
  start_date: null,
  due_date: "2026-12-08",
  metadata: {},
  properties: {},
  created_at: "2026-12-07T00:00:00Z",
  updated_at: "2026-12-08T00:00:00Z",
  subscribed: true,
  unread: true,
  subscription_reason: "manual",
  assigned_to_me: true,
  assignee_name: "Viewer",
};

const project: WorkbenchProject = {
  id: "project-1",
  workspace_id: "ws-1",
  title: "Supply launch",
  visibility: "workspace",
  description: "Launch supply plan",
  icon: null,
  status: "in_progress",
  priority: "high",
  lead_type: null,
  lead_id: null,
  creator_type: "member",
  creator_id: "viewer",
  start_date: null,
  due_date: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-08T00:00:00Z",
  issue_count: 1,
  done_count: 0,
  resource_count: 0,
  workflow_id: null,
  archived_at: null,
  archived_by_type: null,
  archived_by_id: null,
  subscribed: true,
};

const brief: BriefPayload = {
  run: {
    id: "run-1",
    workspace_id: "ws-1",
    workbench_id: "wb-1",
    brief_date: "2026-12-08",
    timezone: "Asia/Shanghai",
    status: "ready",
    generated_at: "2026-12-08T08:00:00Z",
    enhanced_at: null,
  },
  projects: [{
    id: "snapshot-1",
    project_id: "project-1",
    title: "Supply launch",
    background: "Launch supply plan",
    members: ["Viewer"],
    goal: "Reach 95% OTIF",
    achievement: "0 of 1 tasks complete.",
    project_status: "in_progress",
    evidence: [],
  }],
  items: [
    {
      id: "task-item",
      project_id: "project-1",
      issue_id: "issue-1",
      kind: "exception",
      priority: "P0",
      rule_id: "issue_blocked",
      source_type: "issue",
      source_id: "issue-1",
      title: "Secure capacity",
      summary: "SUP-1 is blocked.",
      impact: "The plan is at risk.",
      next_step: "Resolve the blocker.",
      evidence: [{ type: "issue", id: "issue-1", label: "Secure capacity", identifier: "SUP-1" }],
      rule_score: 150,
      content_version: 1,
      source_updated_at: "2026-12-08T00:00:00Z",
      unread: true,
      subscribed: true,
      subscription_reason: "manual",
    },
    {
      id: "metric-item",
      project_id: null,
      issue_id: null,
      kind: "exception",
      priority: "P1",
      rule_id: "metric_threshold",
      source_type: "metric",
      source_id: "otif",
      title: "OTIF",
      summary: "OTIF is below target.",
      impact: null,
      next_step: null,
      evidence: [{ type: "metric", id: "otif", label: "OTIF", identifier: "" }],
      rule_score: 100,
      content_version: 2,
      source_updated_at: "2026-12-08T00:00:00Z",
      unread: true,
      subscribed: false,
      subscription_reason: null,
    },
  ],
  counts: { progress: 0, exception: 2, todo: 0, unread: 2 },
};

function renderBrief() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithI18n(
    <QueryClientProvider client={queryClient}>
      <SupplyBrief brief={brief} projects={[project]} issues={[issue]} workbenchId="wb-1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.listIssueUnread.mockResolvedValue([]);
  apiMocks.setProjectSubscription.mockResolvedValue(false);
  apiMocks.unsubscribeFromIssue.mockResolvedValue(undefined);
  apiMocks.subscribeToIssue.mockResolvedValue(undefined);
  apiMocks.markIssueRead.mockResolvedValue(undefined);
  apiMocks.markIssueUnread.mockResolvedValue(undefined);
  apiMocks.markBriefItemRead.mockResolvedValue(undefined);
  apiMocks.markBriefItemUnread.mockResolvedValue(undefined);
});

describe("supply workbench components", () => {
  it("renders project context and toggles project and task follows", async () => {
    renderBrief();
    expect(screen.getByText("Reach 95% OTIF")).toBeInTheDocument();
    expect(screen.getByText("Launch supply plan")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Unfollow project" }));
    await waitFor(() => expect(apiMocks.setProjectSubscription).toHaveBeenCalledWith("project-1", false));

    const taskFollow = screen.getAllByRole("button", { name: "Unfollow task" })[0]!;
    fireEvent.click(taskFollow);
    await waitFor(() => expect(apiMocks.unsubscribeFromIssue).toHaveBeenCalledWith("issue-1", "viewer", "member"));
  });

  it("marks task and non-task Brief items read through their existing contracts", async () => {
    renderBrief();
    fireEvent.click(screen.getAllByRole("button", { name: "Mark read" })[0]!);
    await waitFor(() => expect(apiMocks.markIssueRead).toHaveBeenCalledWith("issue-1"));

    fireEvent.click(screen.getAllByRole("button", { name: "Mark read" })[1]!);
    await waitFor(() => expect(apiMocks.markBriefItemRead).toHaveBeenCalledWith("metric-item"));
  });

  it("opens item details without adding a second follow model", () => {
    renderBrief();
    fireEvent.click(screen.getAllByRole("button", { name: "Details" })[0]!);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("The plan is at risk.");
    expect(within(dialog).getAllByText("SUP-1").length).toBeGreaterThan(0);
  });

  it("shows followed tasks after they are completed", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderWithI18n(
      <QueryClientProvider client={queryClient}>
        <Watchlist
          brief={brief}
          projects={[project]}
          issues={[{ ...issue, status: "done", subscribed: true, unread: false }]}
          workbenchId="wb-1"
          readFilter="all"
        />
      </QueryClientProvider>,
    );

    expect(screen.getAllByText("Secure capacity").length).toBeGreaterThan(0);
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(screen.getByText("Capacity is blocked.")).toBeInTheDocument();
    expect(screen.getByText(/Priority urgent/)).toBeInTheDocument();
    expect(screen.getByText("SUP-1").parentElement).toHaveTextContent(
      "SUP-1Assignee ViewerPriority urgentDue 2026-12-08",
    );
  });

  it("uses the current project description as background and omits achievement", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderWithI18n(
      <QueryClientProvider client={queryClient}>
        <SupplyBrief
          brief={{
            ...brief,
            projects: [{ ...brief.projects[0]!, background: null }],
          }}
          projects={[{ ...project, description: "Current project description" }]}
          issues={[issue]}
          workbenchId="wb-1"
          readFilter="all"
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Current project description")).toBeInTheDocument();
    expect(screen.queryByText("0 of 1 tasks complete.")).not.toBeInTheDocument();
  });
});
