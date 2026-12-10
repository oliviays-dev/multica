import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildIssueLink, validateHiTeamLink } from "../src/deep-link.js";
import { redactSecrets } from "../src/redact.js";
import { buildPreviewCard, buildStatusCard } from "../src/task-view-model.js";
import type { PreviewRecord } from "../src/types.js";
import {
  TEST_AGENT_ID,
  TEST_PAT,
  TEST_PROJECT_ID,
  issueWire,
  testConfig,
  testDraft,
} from "./helpers.js";

function record(): PreviewRecord {
  return {
    token: "opaque-token",
    createdAt: 1_000,
    expiresAt: 1_000 + 15 * 60 * 1_000,
    draft: testDraft(),
    state: "preview",
  };
}

describe("task card payloads", () => {
  it("exposes only whitelisted preview fields", () => {
    const payload = buildPreviewCard(record()) as unknown as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(
      [
        "agentName",
        "creationLabel",
        "description",
        "dueDate",
        "expiresAt",
        "kind",
        "previewToken",
        "priority",
        "priorityLabel",
        "projectName",
        "title",
      ].sort(),
    );
    expect(JSON.stringify(payload)).not.toContain(TEST_AGENT_ID);
    expect(JSON.stringify(payload)).not.toContain(TEST_PROJECT_ID);
    expect(JSON.stringify(payload)).not.toContain("最近有五条客户反馈");
  });

  it("exposes only whitelisted status fields", () => {
    const link = buildIssueLink(testConfig(), issueWire());
    const payload = buildStatusCard(
      { ...record(), state: "created", issue: issueWire() },
      issueWire({ id: "internal-id", project_id: TEST_PROJECT_ID, assignee_id: TEST_AGENT_ID }),
      link,
      testConfig().webOrigin,
    ) as unknown as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(
      [
        "agentName",
        "issueIdentifier",
        "kind",
        "link",
        "notice",
        "projectName",
        "taskStatus",
        "taskStatusLabel",
        "title",
        "webOrigin",
      ].sort(),
    );
    expect(JSON.stringify(payload)).not.toContain(TEST_PAT);
  });
});

describe("HiTeam links", () => {
  it("accepts only HTTP(S) links on the configured HiTeam origin", () => {
    expect(validateHiTeamLink("https://hiteam.example.test/poc/issues/MUL-1", "https://hiteam.example.test")).toBe(
      "https://hiteam.example.test/poc/issues/MUL-1",
    );
    expect(() => validateHiTeamLink("javascript:alert(1)", "https://hiteam.example.test")).toThrow(
      "来源不受信任",
    );
    expect(() => validateHiTeamLink("file:///tmp/task", "https://hiteam.example.test")).toThrow(
      "来源不受信任",
    );
    expect(() => validateHiTeamLink("https://evil.example/task", "https://hiteam.example.test")).toThrow(
      "来源不受信任",
    );
    expect(() =>
      validateHiTeamLink("https://user:pass@hiteam.example.test/task", "https://hiteam.example.test"),
    ).toThrow("来源不受信任");
  });
});

describe("redaction", () => {
  it("removes PATs, authorization headers, emails, and local paths", () => {
    const value = [
      `Authorization: Bearer ${TEST_PAT}`,
      `token=${TEST_PAT}`,
      "owner@example.com",
      "/Users/alice/private/task.md",
    ].join("\n");
    const redacted = redactSecrets(value, [TEST_PAT]);
    expect(redacted).not.toContain(TEST_PAT);
    expect(redacted).not.toContain("owner@example.com");
    expect(redacted).not.toContain("/Users/alice");
  });
});

describe("card source", () => {
  it("is a self-contained single HTML resource with explicit link checks", async () => {
    const html = await readFile(new URL("../app/index.html", import.meta.url), "utf8");
    expect(html).toContain("<style>");
    expect(html).toContain("ui/notifications/tool-result");
    expect(html).toContain("hiteam_create_task");
    expect(html).toContain("url.origin !== expectedOrigin");
    expect(html).toContain('error.code === "preview_expired"');
    expect(html).toContain("任务预览已失效，请重新生成");
    expect(html).toContain("textContent");
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/i);
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(script).toBeTruthy();
    expect(() => new Function(script ?? "")).not.toThrow();
  });
});
