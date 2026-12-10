import type { BridgeConfig } from "../src/config.js";
import type {
  AgentOption,
  CreateIssueInput,
  ProjectOption,
} from "../src/hiteam-client.js";
import type { IssueWire } from "../src/schemas.js";
import type { HiTeamGateway } from "../src/service.js";
import type { TaskDraft } from "../src/types.js";

export const TEST_WORKSPACE_ID = "11111111-1111-4111-8111-111111111111";
export const TEST_PROJECT_ID = "22222222-2222-4222-8222-222222222222";
export const TEST_AGENT_ID = "33333333-3333-4333-8333-333333333333";
export const TEST_PAT = "pat_workbuddy_secret_value";

export function testConfig(overrides: Partial<BridgeConfig> = {}): BridgeConfig {
  const apiUrl = new URL("http://localhost:18080");
  const webUrl = new URL("http://localhost:13000");
  return {
    apiUrl,
    webUrl,
    webOrigin: webUrl.origin,
    workspaceId: TEST_WORKSPACE_ID,
    workspaceSlug: "poc-team",
    keychainService: "hiteam-workbuddy-poc",
    requestTimeoutMs: 10_000,
    previewStorePath: "/tmp/hiteam-workbuddy-poc-test-default",
    ...overrides,
  };
}

export function testDraft(overrides: Partial<TaskDraft> = {}): TaskDraft {
  return {
    title: "整理客户回访提纲",
    descriptionMarkdown: "整理最近客户反馈并给出可执行提纲。",
    projectId: TEST_PROJECT_ID,
    projectName: "客户成功",
    agentId: TEST_AGENT_ID,
    agentName: "成长助手",
    priority: "high",
    dueDate: "2026-12-14",
    sourceSummary: "最近有五条客户反馈。",
    ...overrides,
  };
}

export function issueWire(overrides: Partial<IssueWire> = {}): IssueWire {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    identifier: "MUL-218",
    title: "整理客户回访提纲",
    status: "todo",
    status_name: "",
    priority: "high",
    created_at: "2026-12-10T10:00:00Z",
    updated_at: "2026-12-10T10:00:00Z",
    ...overrides,
  };
}

export class FakeGateway implements HiTeamGateway {
  readonly createCalls: CreateIssueInput[] = [];
  projects: ProjectOption[] = [{ id: TEST_PROJECT_ID, name: "客户成功" }];
  agents: AgentOption[] = [{ id: TEST_AGENT_ID, name: "成长助手", available: true }];
  serverVersion: string | null = "0.2.0";
  createHandler: (input: CreateIssueInput) => Promise<IssueWire> = async () => issueWire();

  async getConfig(): Promise<{ serverVersion: string | null }> {
    return { serverVersion: this.serverVersion };
  }

  async listProjects(): Promise<ProjectOption[]> {
    return this.projects;
  }

  async listAgents(): Promise<AgentOption[]> {
    return this.agents;
  }

  async createIssue(input: CreateIssueInput): Promise<IssueWire> {
    this.createCalls.push(input);
    return this.createHandler(input);
  }
}
