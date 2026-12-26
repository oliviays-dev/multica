import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorkbenchDefinition } from "@multica/core/workbenches";

vi.mock("@multica/core/paths", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@multica/core/paths")>()),
  useCurrentWorkspace: () => ({ id: "ws-1" }),
  useWorkspacePaths: () => ({
    issueDetail: (id: string) => `/issues/${id}`,
    projectDetail: (id: string) => `/projects/${id}`,
  }),
}));

vi.mock("@multica/core/workbenches", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@multica/core/workbenches")>()),
  useUpdateWorkbench: () => ({ mutateAsync: vi.fn() }),
  useRefreshWorkbenchBrief: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("../../i18n", () => ({
  useT: () => ({
    t: (select: (value: Record<string, unknown>) => unknown) =>
      select({
        component_metric_grid: "Core metrics",
        component_supply_brief: "Daily brief",
        component_issue_table: "Task list",
        component_watchlist: "Watchlist",
        component_supply_exceptions: "Supply exceptions",
        todo: "Todo",
        projects: "Projects",
        tasks: "Tasks",
        unread: "Unread",
        all: "All",
        unsupported: "Unsupported",
        no_pages: "No pages",
      }),
  }),
}));

vi.mock("../../navigation", () => ({
  AppLink: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("./workbench-module-frame", () => ({
  WorkbenchModuleFrame: ({
    node,
    title,
    count,
    headerControls,
    children,
  }: {
    node: { id: string };
    title: string;
    count?: number;
    headerControls?: ReactNode;
    children: ReactNode;
  }) => (
    <section data-testid={`module-${node.id}`} data-count={count}>
      <h3>{title}</h3>
      <div data-testid={`header-controls-${node.id}`}>{headerControls}</div>
      {children}
    </section>
  ),
}));

vi.mock("./supply-workbench-components", () => ({
  MetricGrid: ({ metrics }: { metrics?: { items: unknown[] } }) => (
    <output data-testid="metrics">
      {metrics?.items.length}
    </output>
  ),
  SupplyBrief: ({ brief }: { brief?: { items: unknown[] } }) => (
    <output data-testid="brief">
      {brief?.items.length}
    </output>
  ),
  IssueTable: ({ issues }: { issues: unknown[] }) => (
    <output data-testid="todos">
      {issues.length}
    </output>
  ),
  Watchlist: ({ issues }: { issues: unknown[] }) => (
    <output data-testid="watchlist">
      {issues.length}
    </output>
  ),
  SupplyExceptionList: ({ brief }: { brief?: { items: unknown[] } }) => (
    <output data-testid="exceptions">
      {brief?.items.length}
    </output>
  ),
  TaskFollowButton: () => <span data-testid="task-follow" />,
  ProjectFollowButton: () => <span data-testid="project-follow" />,
  BriefHeaderFilters: () => <span data-testid="brief-filters" />,
}));

import { WorkbenchRenderer } from "./workbench-renderer";

const definition: WorkbenchDefinition = {
  version: 1,
  entryPageId: "overview",
  pages: [{
    id: "overview",
    title: { en: "Overview" },
    layout: {
      children: [
        { id: "metrics", component: "MetricGrid", area: { column: "1 / 13", row: "1" } },
        { id: "brief", component: "SupplyBrief", area: { column: "1 / 10", row: "2" } },
        {
          id: "todos",
          component: "IssueTable",
          area: { column: "1 / 7", row: "3" },
          props: { variant: "todo" },
        },
        { id: "watchlist", component: "Watchlist", area: { column: "10 / 13", row: "2" } },
        { id: "exceptions", component: "SupplyExceptionList", area: { column: "7 / 13", row: "3" } },
      ],
    },
  }],
  dataSources: [],
};

describe("WorkbenchRenderer", () => {
  it("keeps real empty states instead of replacing them with demo content", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <WorkbenchRenderer
          definition={definition}
          locale="en"
          workbenchId="wb-1"
          data={{ sources: {}, scope: { requestedProjectIds: [], accessibleProjectIds: [], inaccessibleProjectCount: 0 } }}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("heading", { name: "Core metrics" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Daily brief" })).toBeInTheDocument();
    expect(screen.getByTestId("metrics")).toBeEmptyDOMElement();
    expect(screen.getByTestId("brief")).toBeEmptyDOMElement();
    expect(screen.getByTestId("todos")).toHaveTextContent("0");
    for (const id of ["brief", "todos", "watchlist"]) {
      expect(screen.getByTestId(`header-controls-${id}`)).toHaveTextContent("Unread");
    }
  });
});
