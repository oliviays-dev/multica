import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workbench } from "@multica/core/api/schemas";
import { workbenchComponentsOptions } from "@multica/core/workbenches";
import { renderWithI18n } from "../../test/i18n";
import { WorkbenchSettings } from "./workbench-settings";

const update = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));

vi.mock("@multica/core/paths", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@multica/core/paths")>()),
  useCurrentWorkspace: () => ({ id: "ws-1" }),
}));

vi.mock("@multica/core/workbenches", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@multica/core/workbenches")>()),
  useUpdateWorkbench: () => update,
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
  definition: {
    version: 1,
    entryPageId: "overview",
    pages: [{
      id: "overview",
      layout: {
        children: [
          { id: "metrics", component: "MetricGrid", size: { columns: 6, minHeight: 260 } },
        ],
      },
    }],
    dataSources: [],
  },
  active_scope: { mode: "allAccessible", projectIds: [], statuses: [], assignee: "all" },
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(workbenchComponentsOptions().queryKey, {
    version: 1,
    components: [
      {
        key: "MetricGrid",
        version: 1,
        category: "metrics",
        data_source_types: ["metrics"],
        default_props: {},
      },
      {
        key: "Watchlist",
        version: 1,
        category: "supply",
        data_source_types: ["briefs"],
        default_props: { limit: 20 },
      },
    ],
    data_sources: [],
  });
  return renderWithI18n(
    <QueryClientProvider client={queryClient}>
      <WorkbenchSettings workbench={workbench} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  update.mutate.mockReset();
  update.isPending = false;
});

describe("WorkbenchSettings", () => {
  it("adds and removes component types from the current page", () => {
    renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    fireEvent.click(screen.getByRole("switch", { name: "Toggle Core metrics" }));
    expect(update.mutate).toHaveBeenLastCalledWith({
      id: "wb-1",
      definition: expect.objectContaining({
        pages: [
          expect.objectContaining({
            layout: expect.objectContaining({ children: [] }),
          }),
        ],
      }),
    });

    fireEvent.click(screen.getByRole("switch", { name: "Toggle Watchlist" }));
    expect(update.mutate).toHaveBeenLastCalledWith({
      id: "wb-1",
      definition: expect.objectContaining({
        pages: [
          expect.objectContaining({
            layout: expect.objectContaining({
              children: expect.arrayContaining([
                expect.objectContaining({ component: "Watchlist" }),
              ]),
            }),
          }),
        ],
      }),
    });
  });
});
