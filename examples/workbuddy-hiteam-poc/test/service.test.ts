import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BridgeError, HiTeamHttpError, HiTeamTransportError } from "../src/errors.js";
import { PreviewStore } from "../src/preview-store.js";
import { HiTeamBridgeService, type PreviewTaskInput } from "../src/service.js";
import { FakeGateway, TEST_AGENT_ID, TEST_PROJECT_ID, issueWire, testConfig } from "./helpers.js";

const directories: string[] = [];

function createDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "hiteam-preview-service-"));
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

afterEach(() => {
  while (directories.length) rmSync(directories.pop()!, { recursive: true, force: true });
});

function previewInput(overrides: Partial<PreviewTaskInput> = {}): PreviewTaskInput {
  return {
    title: "整理客户回访提纲",
    descriptionMarkdown: "整理最近客户反馈并给出可执行提纲。",
    projectId: TEST_PROJECT_ID,
    agentId: TEST_AGENT_ID,
    priority: "high",
    dueDate: "2026-12-14",
    sourceSummary: "最近有五条客户反馈。",
    ...overrides,
  };
}

describe("HiTeamBridgeService", () => {
  it("previews without calling the create API", async () => {
    const gateway = new FakeGateway();
    const service = createService(gateway);
    const result = await service.previewTask(previewInput());
    expect(result.ok).toBe(true);
    expect(gateway.createCalls).toHaveLength(0);
    if (result.ok) {
      expect(result.data).toMatchObject({
        kind: "preview",
        title: "整理客户回访提纲",
        projectName: "客户成功",
        agentName: "成长助手",
        priorityLabel: "高",
      });
    }
  });

  it("creates a task and returns a validated status card", async () => {
    const gateway = new FakeGateway();
    const service = createService(gateway);
    const preview = await service.previewTask(previewInput());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const result = await service.createTask(preview.data.previewToken);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        kind: "status",
        issueIdentifier: "MUL-218",
        taskStatus: "todo",
        taskStatusLabel: "待办",
        link: "http://localhost:13000/poc-team/issues/MUL-218",
      });
    }
    expect(gateway.createCalls).toHaveLength(1);
    expect(gateway.createCalls[0]?.description).toContain("## 来源");
    expect(gateway.createCalls[0]?.description).toContain("由 WorkBuddy 对话经用户确认后创建。");
  });

  it("returns the same issue when the same preview token is replayed", async () => {
    const gateway = new FakeGateway();
    const service = createService(gateway);
    const preview = await service.previewTask(previewInput());
    if (!preview.ok) throw new Error("preview failed");

    const first = await service.createTask(preview.data.previewToken);
    const second = await service.createTask(preview.data.previewToken);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(gateway.createCalls).toHaveLength(1);
  });

  it("lets client A preview and client B create from the same persisted state", async () => {
    const gateway = new FakeGateway();
    const directory = createDirectory();
    const clientA = createService(gateway, directory);
    const clientB = createService(gateway, directory);

    const preview = await clientA.previewTask(previewInput());
    if (!preview.ok) throw new Error("preview failed");
    const created = await clientB.createTask(preview.data.previewToken);
    const replayed = await clientB.createTask(preview.data.previewToken);

    expect(created).toMatchObject({
      ok: true,
      data: { kind: "status", issueIdentifier: "MUL-218" },
    });
    expect(replayed).toMatchObject({
      ok: true,
      data: { kind: "status", issueIdentifier: "MUL-218" },
    });
    expect(gateway.createCalls).toHaveLength(1);
  });

  it("returns the exact preview_expired error when another session sees an expired token", async () => {
    const gateway = new FakeGateway();
    const directory = createDirectory();
    let now = 1_000;
    const clientA = new HiTeamBridgeService(
      testConfig(),
      gateway,
      new PreviewStore({ directory, now: () => now }),
    );
    const clientB = new HiTeamBridgeService(
      testConfig(),
      gateway,
      new PreviewStore({ directory, now: () => now }),
    );

    const preview = await clientA.previewTask(previewInput());
    if (!preview.ok) throw new Error("preview failed");
    now += 15 * 60 * 1_000;
    const expired = await clientB.createTask(preview.data.previewToken);
    expect(expired).toMatchObject({
      ok: false,
      error: {
        code: "preview_expired",
        message: "任务预览已失效，请重新生成。",
      },
    });
    expect(gateway.createCalls).toHaveLength(0);
  });

  it("does not create twice while the first request is in flight", async () => {
    const gateway = new FakeGateway();
    let finish: ((issue: ReturnType<typeof issueWire>) => void) | undefined;
    let markStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    gateway.createHandler = () => {
      markStarted?.();
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    const service = createService(gateway);
    const preview = await service.previewTask(previewInput());
    if (!preview.ok) throw new Error("preview failed");

    const first = service.createTask(preview.data.previewToken);
    await started;
    const second = await service.createTask(preview.data.previewToken);
    expect(second).toMatchObject({
      ok: false,
      error: { code: "preview_already_creating" },
    });
    finish?.(issueWire());
    await expect(first).resolves.toMatchObject({ ok: true });
    expect(gateway.createCalls).toHaveLength(1);
  });

  it("keeps the preview data after a definitive 4xx response", async () => {
    const gateway = new FakeGateway();
    gateway.createHandler = async () => {
      throw new HiTeamHttpError(400, "create_rejected", "无法创建任务，请检查项目、智能体和截止日期。");
    };
    const service = createService(gateway);
    const preview = await service.previewTask(previewInput());
    if (!preview.ok) throw new Error("preview failed");

    const failed = await service.createTask(preview.data.previewToken);
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.data).toMatchObject({
        kind: "preview",
        previewToken: preview.data.previewToken,
        title: "整理客户回访提纲",
        projectName: "客户成功",
        agentName: "成长助手",
        error: { code: "create_rejected" },
      });
    }

    const replay = await service.createTask(preview.data.previewToken);
    expect(replay).toMatchObject({ ok: false, error: { code: "create_rejected" } });
    expect(gateway.createCalls).toHaveLength(1);
  });

  it("treats a create response without an issue ID as a definitive failure", async () => {
    const gateway = new FakeGateway();
    gateway.createHandler = async () => {
      throw new BridgeError("malformed_response", "HiTeam 创建任务响应缺少有效的任务 ID。");
    };
    const service = createService(gateway);
    const preview = await service.previewTask(previewInput());
    if (!preview.ok) throw new Error("preview failed");

    const result = await service.createTask(preview.data.previewToken);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "malformed_response" },
      data: { kind: "preview", title: "整理客户回访提纲" },
    });
  });

  it("marks a transport failure as uncertain and never retries automatically", async () => {
    const gateway = new FakeGateway();
    gateway.createHandler = async () => {
      throw new HiTeamTransportError("请求 HiTeam 后连接中断，无法确认任务是否创建。");
    };
    const service = createService(gateway);
    const preview = await service.previewTask(previewInput());
    if (!preview.ok) throw new Error("preview failed");

    const first = await service.createTask(preview.data.previewToken);
    expect(first).toMatchObject({
      ok: false,
      error: { code: "create_uncertain", message: "无法确认创建结果，请先在 HiTeam 查看，避免重复创建。" },
      data: { kind: "preview", title: "整理客户回访提纲" },
    });
    const replay = await service.createTask(preview.data.previewToken);
    expect(replay).toMatchObject({ ok: false, error: { code: "create_uncertain" } });
    expect(gateway.createCalls).toHaveLength(1);
  });
});
