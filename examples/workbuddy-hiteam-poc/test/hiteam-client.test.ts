import { describe, expect, it, vi } from "vitest";
import { HiTeamClient } from "../src/hiteam-client.js";
import { MemorySecretReader } from "../src/keychain.js";
import {
  TEST_AGENT_ID,
  TEST_PAT,
  TEST_PROJECT_ID,
  TEST_WORKSPACE_ID,
  issueWire,
  testConfig,
} from "./helpers.js";

function fetchMock(
  handler: (url: URL, init: RequestInit) => Promise<Response>,
): typeof fetch {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const raw = input instanceof Request ? input.url : input.toString();
    return handler(new URL(raw), init ?? {});
  }) as unknown as typeof fetch;
}

describe("HiTeamClient", () => {
  it("injects the workspace and bearer PAT into every request", async () => {
    const seen: Array<{ url: URL; headers: Headers }> = [];
    const client = new HiTeamClient(
      testConfig(),
      new MemorySecretReader(TEST_PAT),
      fetchMock(async (url, init) => {
        seen.push({ url, headers: new Headers(init.headers) });
        if (url.pathname === "/api/config") return Response.json({ server_version: "0.2.0" });
        if (url.pathname === "/api/projects") return Response.json({ projects: [], total: 0 });
        if (url.pathname === "/api/agents") return Response.json([]);
        return new Response("not found", { status: 404 });
      }),
    );

    await client.getConfig();
    await client.listProjects();
    await client.listAgents();

    expect(seen).toHaveLength(3);
    for (const request of seen) {
      expect(request.headers.get("Authorization")).toBe(`Bearer ${TEST_PAT}`);
      expect(request.headers.get("X-Workspace-ID")).toBe(TEST_WORKSPACE_ID);
    }
    expect(seen[2]?.url.searchParams.get("workspace_id")).toBe(TEST_WORKSPACE_ID);
    expect(seen[1]?.url.searchParams.get("include_archived")).toBe("false");
  });

  it("maps project and agent responses to whitelisted options", async () => {
    const client = new HiTeamClient(
      testConfig(),
      new MemorySecretReader(TEST_PAT),
      fetchMock(async (url) => {
        if (url.pathname === "/api/projects") {
          return Response.json({
            projects: [{ id: TEST_PROJECT_ID, title: "客户成功", description: "not returned" }],
            total: 1,
          });
        }
        return Response.json([
          {
            id: TEST_AGENT_ID,
            name: "成长助手",
            runtime_availability: "online",
            runtime_config: { secret: "not returned" },
          },
        ]);
      }),
    );
    await expect(client.listProjects()).resolves.toEqual([
      { id: TEST_PROJECT_ID, name: "客户成功" },
    ]);
    await expect(client.listAgents()).resolves.toEqual([
      { id: TEST_AGENT_ID, name: "成长助手", available: true },
    ]);
  });

  it("does not include a raw HTTP response or PAT in auth errors", async () => {
    const client = new HiTeamClient(
      testConfig(),
      new MemorySecretReader(TEST_PAT),
      fetchMock(async () =>
        Response.json(
          { error: `Authorization: Bearer ${TEST_PAT}`, body: "private task body" },
          { status: 401 },
        ),
      ),
    );

    try {
      await client.listProjects();
      throw new Error("expected auth error");
    } catch (error) {
      expect((error as Error).message).toBe("登录信息已失效，请在 HiTeam 重新创建 PAT。");
      expect((error as Error).message).not.toContain(TEST_PAT);
      expect((error as Error).message).not.toContain("private task body");
    }
  });

  it("treats a successful create response without a task ID as failure", async () => {
    const client = new HiTeamClient(
      testConfig(),
      new MemorySecretReader(TEST_PAT),
      fetchMock(async () => Response.json({ identifier: "MUL-1", title: "missing id" }, { status: 201 })),
    );
    await expect(
      client.createIssue({
        title: "Title",
        description: "Description",
        projectId: TEST_PROJECT_ID,
        agentId: TEST_AGENT_ID,
        priority: "high",
        dueDate: null,
      }),
    ).rejects.toMatchObject({
      code: "malformed_response",
      message: "HiTeam 创建任务响应缺少有效的任务 ID。",
    });
  });

  it("sends the agent assignment, todo status, and confirmed summary", async () => {
    let body: Record<string, unknown> | null = null;
    const client = new HiTeamClient(
      testConfig(),
      new MemorySecretReader(TEST_PAT),
      fetchMock(async (_url, init) => {
        body = JSON.parse(String(init.body)) as Record<string, unknown>;
        return Response.json(issueWire(), { status: 201 });
      }),
    );
    const issue = await client.createIssue({
      title: "整理客户回访提纲",
      description: "## 目标\n\n整理提纲",
      projectId: TEST_PROJECT_ID,
      agentId: TEST_AGENT_ID,
      priority: "high",
      dueDate: "2026-12-14",
    });
    expect(issue.identifier).toBe("MUL-218");
    expect(body).toMatchObject({
      status: "todo",
      assignee_type: "agent",
      assignee_id: TEST_AGENT_ID,
      project_id: TEST_PROJECT_ID,
      priority: "high",
      due_date: "2026-12-14",
    });
  });
});
