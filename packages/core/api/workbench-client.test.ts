// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClient } from "./client";

const workbench = {
  id: "wb", workspace_id: "ws", user_id: "user", title: "Delivery",
  description: null, icon: null, source: "manual", template_id: null,
  template_version: null, definition: {}, active_scope: {},
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
};

afterEach(() => vi.unstubAllGlobals());

describe("workbench API response boundaries", () => {
  it("validates list, detail and aggregate responses from older backends", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const body = String(input).endsWith("/data")
        ? { sources: { issues: { items: [] }, projects: { items: [] } }, scope: { accessibleProjectIds: null, requestedProjectIds: null, inaccessibleProjectCount: 0 } }
        : String(input).endsWith("/workbenches")
          ? { workbenches: [workbench], total: 1 }
          : workbench;
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    }));
    const client = new ApiClient("https://api.example.test");
    expect(await client.listWorkbenches()).toMatchObject({
      workbenches: [{ id: "wb", source: "manual" }],
    });
    expect(await client.getWorkbench("wb")).toMatchObject({
      active_scope: { mode: "allAccessible", projectIds: [] },
    });
    expect(await client.getWorkbenchData("wb", ["issues", "projects"])).toMatchObject({
      scope: { inaccessibleProjectCount: 0 },
    });
  });

  it("falls back on malformed responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ id: 42, workbenches: "invalid" }), {
        headers: { "Content-Type": "application/json" },
      }),
    ));
    const client = new ApiClient("https://api.example.test");
    expect(await client.listWorkbenches()).toEqual({ workbenches: [], total: 0 });
    expect(await client.getWorkbench("wb")).toMatchObject({ id: "", source: "manual" });
    expect(await client.getWorkbenchData("wb", ["issues"])).toMatchObject({
      scope: { inaccessibleProjectCount: 0 },
    });
  });

  it("parses component metadata and Brief extensions", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      let body: unknown = {};
      if (url.endsWith("/workbenches/components")) {
        body = {
          version: 1,
          components: [{
            key: "SupplyBrief",
            version: 1,
            category: "supply",
            data_source_types: ["briefs"],
            default_props: { defaultKind: "all" },
          }],
          data_sources: [{ type: "briefs", description: "Daily Brief" }],
        };
      } else if (url.includes("/brief/refresh")) {
        body = {
          run: {
            id: "run", workspace_id: "ws", workbench_id: "wb", brief_date: "2026-12-08",
            timezone: "Asia/Shanghai", status: "ready", generated_at: null, enhanced_at: null,
          },
          projects: [],
          items: [{
            id: "item", project_id: null, issue_id: null, kind: "exception", priority: "P1",
            rule_id: "metric_threshold", source_type: "metric", source_id: "otif",
            title: "OTIF", summary: "Below target", evidence: [], unread: true,
          }],
          counts: { progress: 0, exception: 1, todo: 0, unread: 1 },
        };
      } else if (url.includes("/data")) {
        body = {
          sources: {
            issues: { items: [{
              id: "issue", workspace_id: "ws", number: 1, identifier: "MUL-1", title: "Task",
              description: null, status: "todo", priority: "high", assignee_type: "member",
              assignee_id: "user", creator_type: "member", creator_id: "user", parent_issue_id: null,
              project_id: null, position: 0, start_date: null, due_date: null, metadata: {},
              properties: {}, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
              subscribed: true, unread: true, assigned_to_me: true,
            }] },
            projects: { items: [{
              id: "project", workspace_id: "ws", title: "Project", description: null,
              icon: null, status: "in_progress", priority: "none", lead_type: null,
              lead_id: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
              subscribed: true,
            }] },
            briefs: {
              run: {
                id: "run", workspace_id: "ws", workbench_id: "wb", brief_date: "2026-12-08",
                timezone: "Asia/Shanghai", status: "ready", generated_at: null, enhanced_at: null,
              },
              projects: [], items: [], counts: { progress: 0, exception: 0, todo: 0, unread: 0 },
            },
            metrics: { available: false, provider: "unavailable", items: [] },
          },
          scope: {},
        };
      }
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
    }));
    const client = new ApiClient("https://api.example.test");
    expect(await client.listWorkbenchComponents()).toMatchObject({
      components: [{ key: "SupplyBrief" }],
      data_sources: [{ type: "briefs" }],
    });
    expect(await client.refreshWorkbenchBrief("wb")).toMatchObject({
      run: { id: "run", status: "ready" },
      items: [{ id: "item", unread: true }],
    });
    const data = await client.getWorkbenchData("wb", ["issues", "projects", "briefs", "metrics"]);
    expect(data.sources.issues?.items[0]).toMatchObject({
      subscribed: true,
      unread: true,
      assigned_to_me: true,
    });
    expect(data.sources.projects?.items[0]?.subscribed).toBe(true);
    expect(data.sources.briefs?.run.id).toBe("run");
    expect(data.sources.metrics?.available).toBe(false);
  });
});
