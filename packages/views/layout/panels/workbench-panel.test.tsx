import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_WORKBENCH_DATA, type Workbench } from "@multica/core/api/schemas";
import { projectListOptions } from "@multica/core/projects/queries";
import type { Project } from "@multica/core/types";
import {
  workbenchDataOptions,
  workbenchListOptions,
} from "@multica/core/workbenches";
import { renderWithI18n } from "../../test/i18n";
import { NavigationProvider, type NavigationAdapter } from "../../navigation";
import { WorkbenchPanel } from "./workbench-panel";

const update = vi.hoisted(() => ({
  mutate: vi.fn(),
  mutateAsync: vi.fn().mockResolvedValue(undefined),
  isPending: false,
}));
const remove = vi.hoisted(() => ({
  mutateAsync: vi.fn().mockResolvedValue(undefined),
  isPending: false,
}));
const toggleNav = vi.hoisted(() => vi.fn());

vi.mock("@multica/core/paths", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@multica/core/paths")>();
  return {
    ...actual,
    useCurrentWorkspace: () => ({ id: "ws-1" }),
    useWorkspacePaths: () => actual.paths.workspace("acme"),
  };
});

vi.mock("@multica/core/workbenches", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@multica/core/workbenches")>()),
  useUpdateWorkbench: () => update,
  useDeleteWorkbench: () => remove,
}));

vi.mock("../app-shell-context", () => ({
  useAppShell: () => ({ toggleNav }),
}));

const workbench: Workbench = {
  id: "wb-1",
  workspace_id: "ws-1",
  user_id: "user-1",
  title: "Supply planning",
  description: null,
  icon: null,
  source: "manual",
  template_id: null,
  template_version: null,
  definition: {},
  active_scope: {
    mode: "allAccessible",
    projectIds: [],
    statuses: [],
    assignee: "all",
  },
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function makeProject(id: string, title: string): Project {
  return {
    id,
    workspace_id: "ws-1",
    title,
    description: null,
    icon: null,
    status: "in_progress",
    priority: "medium",
    lead_type: null,
    lead_id: null,
    start_date: null,
    due_date: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    issue_count: 0,
    done_count: 0,
    resource_count: 0,
    workflow_id: null,
    archived_at: null,
  };
}

const project = makeProject("project-1", "Supply launch");
const projects = [
  project,
  makeProject("project-2", "Capacity plan"),
  makeProject("project-3", "Supplier risk"),
  makeProject("project-4", "Inventory plan"),
  makeProject("project-5", "Demand plan"),
];

function renderPanel(options?: {
  mode?: Workbench["active_scope"]["mode"];
  projectIds?: string[];
  availableProjects?: Project[];
}) {
  const scopedWorkbench: Workbench = {
    ...workbench,
    active_scope: {
      ...workbench.active_scope,
      mode: options?.mode ?? "allAccessible",
      projectIds: options?.projectIds ?? [],
    },
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(workbenchListOptions("ws-1").queryKey, {
    workbenches: [scopedWorkbench],
    total: 1,
  });
  queryClient.setQueryData(workbenchDataOptions("ws-1", "wb-1").queryKey, EMPTY_WORKBENCH_DATA);
  queryClient.setQueryData(projectListOptions("ws-1").queryKey, {
    projects: options?.availableProjects ?? [project],
    total: (options?.availableProjects ?? [project]).length,
  });
  const navigation: NavigationAdapter = {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    pathname: "/acme/workbenches/wb-1",
    searchParams: new URLSearchParams(),
    hash: "",
    getShareableUrl: (path) => path,
  };

  return renderWithI18n(
    <QueryClientProvider client={queryClient}>
      <NavigationProvider value={navigation}>
        <WorkbenchPanel />
      </NavigationProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  update.mutate.mockReset();
  update.mutateAsync.mockReset().mockResolvedValue(undefined);
  update.isPending = false;
  remove.mutateAsync.mockReset().mockResolvedValue(undefined);
  remove.isPending = false;
  toggleNav.mockReset();
});

describe("WorkbenchPanel", () => {
  it("collapses the panel from its header action", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Collapse Workbench list" }));
    expect(toggleNav).toHaveBeenCalledOnce();
  });

  it("renames and deletes a workbench from the row actions", async () => {
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Edit Supply planning" }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Renamed plan" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(update.mutateAsync).toHaveBeenCalledWith({
        id: "wb-1",
        title: "Renamed plan",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete Supply planning" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(remove.mutateAsync).toHaveBeenCalledWith("wb-1"));
  });

  it("shows All projects when the workbench covers every accessible project", () => {
    renderPanel();
    expect(screen.getByText("All projects")).toBeInTheDocument();
  });

  it("shows three selected projects by default and expands the rest", async () => {
    renderPanel({
      mode: "selected",
      projectIds: projects.map((entry) => entry.id),
      availableProjects: projects,
    });

    expect(screen.getAllByTestId("scope-project")).toHaveLength(3);
    expect(screen.getByText("Capacity plan")).toBeInTheDocument();
    expect(screen.queryByText("Inventory plan")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show all (5)" }));
    expect(screen.getAllByTestId("scope-project")).toHaveLength(5);
    expect(screen.getByText("Demand plan")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    await waitFor(() => expect(screen.getAllByTestId("scope-project")).toHaveLength(3));
  });

  it("shows the current data range at the bottom and switches to selected projects", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Data range" }));
    fireEvent.click(screen.getByRole("button", { name: "Supply launch" }));

    expect(update.mutate).toHaveBeenCalledWith({
      id: "wb-1",
      activeScope: {
        mode: "selected",
        projectIds: ["project-1"],
        statuses: [],
        assignee: "all",
      },
    });
  });
});
