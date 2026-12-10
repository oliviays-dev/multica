import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewStore } from "../src/preview-store.js";
import { createHiteamServer } from "../src/server.js";
import { HiTeamBridgeService } from "../src/service.js";
import {
  FakeGateway,
  TEST_AGENT_ID,
  TEST_PROJECT_ID,
  testConfig,
} from "./helpers.js";

const closers: Array<() => Promise<void>> = [];
const directories: string[] = [];

afterEach(async () => {
  while (closers.length) await closers.pop()?.();
  while (directories.length) rmSync(directories.pop()!, { recursive: true, force: true });
});

function createDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "hiteam-preview-contract-"));
  directories.push(directory);
  return directory;
}

function createService(gateway: FakeGateway, directory = createDirectory()): HiTeamBridgeService {
  return new HiTeamBridgeService(
    testConfig(),
    gateway,
    new PreviewStore({ directory }),
  );
}

describe("MCP tool contract", () => {
  it("discovers only the stage-one tools and reads the card resource", async () => {
    const gateway = new FakeGateway();
    const service = createService(gateway);
    const server = createHiteamServer(service, "<!doctype html><title>card</title>");
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "contract-test", version: "1.0.0" });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    closers.push(async () => {
      await client.close();
      await server.close();
    });

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "hiteam_create_task",
      "hiteam_get_context",
      "hiteam_health",
      "hiteam_preview_task",
    ]);
    expect(tools.find((tool) => tool.name === "hiteam_create_task")?._meta).toMatchObject({
      ui: { visibility: ["app"] },
    });
    expect(tools.find((tool) => tool.name === "hiteam_preview_task")?._meta).toMatchObject({
      ui: { visibility: ["model"] },
    });

    const resource = await client.readResource({ uri: "ui://hiteam/task-card.html" });
    expect(resource.contents[0]).toMatchObject({
      uri: "ui://hiteam/task-card.html",
      mimeType: "text/html;profile=mcp-app",
    });
  });

  it("previews without writing and replays create without a duplicate task", async () => {
    const gateway = new FakeGateway();
    const service = createService(gateway);
    const server = createHiteamServer(service, "<!doctype html>");
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "contract-test", version: "1.0.0" });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    closers.push(async () => {
      await client.close();
      await server.close();
    });

    const preview = await client.callTool({
      name: "hiteam_preview_task",
      arguments: {
        title: "整理客户回访提纲",
        description_markdown: "整理最近客户反馈并给出可执行提纲。",
        project_id: TEST_PROJECT_ID,
        agent_id: TEST_AGENT_ID,
        priority: "high",
        due_date: "2026-12-14",
        source_summary: "最近有五条客户反馈。",
      },
    });
    expect(gateway.createCalls).toHaveLength(0);
    expect(preview.structuredContent).toMatchObject({
      ok: true,
      data: { kind: "preview", title: "整理客户回访提纲" },
    });

    const previewData = preview.structuredContent as {
      data: { previewToken: string };
    };
    const created = await client.callTool({
      name: "hiteam_create_task",
      arguments: { preview_token: previewData.data.previewToken },
    });
    const replayed = await client.callTool({
      name: "hiteam_create_task",
      arguments: { preview_token: previewData.data.previewToken },
    });
    expect(created.structuredContent).toMatchObject({
      ok: true,
      data: { kind: "status", issueIdentifier: "MUL-218" },
    });
    expect(replayed.structuredContent).toMatchObject({
      ok: true,
      data: { kind: "status", issueIdentifier: "MUL-218" },
    });
    expect(gateway.createCalls).toHaveLength(1);
  });

  it("lets MCP client A preview and MCP client B create through separate Bridge instances", async () => {
    const gateway = new FakeGateway();
    const directory = createDirectory();
    const serverA = createHiteamServer(createService(gateway, directory), "<!doctype html>");
    const serverB = createHiteamServer(createService(gateway, directory), "<!doctype html>");
    const [transportA, serverTransportA] = InMemoryTransport.createLinkedPair();
    const [transportB, serverTransportB] = InMemoryTransport.createLinkedPair();
    const clientA = new Client({ name: "client-a", version: "1.0.0" });
    const clientB = new Client({ name: "client-b", version: "1.0.0" });
    await serverA.connect(serverTransportA);
    await serverB.connect(serverTransportB);
    await clientA.connect(transportA);
    await clientB.connect(transportB);
    closers.push(async () => {
      await clientA.close();
      await clientB.close();
      await serverA.close();
      await serverB.close();
    });

    const preview = await clientA.callTool({
      name: "hiteam_preview_task",
      arguments: {
        title: "跨会话任务",
        description_markdown: "由客户端 A 预览，客户端 B 创建。",
        project_id: TEST_PROJECT_ID,
        agent_id: TEST_AGENT_ID,
        priority: "medium",
      },
    });
    const previewData = preview.structuredContent as {
      data: { previewToken: string };
    };
    const created = await clientB.callTool({
      name: "hiteam_create_task",
      arguments: { preview_token: previewData.data.previewToken },
    });

    expect(created.structuredContent).toMatchObject({
      ok: true,
      data: { kind: "status", issueIdentifier: "MUL-218" },
    });
    expect(gateway.createCalls).toHaveLength(1);
  });
});
