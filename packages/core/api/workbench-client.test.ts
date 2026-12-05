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
        ? { sources: { issues: { items: [] }, projects: { items: [] } }, scope: {} }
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
});
