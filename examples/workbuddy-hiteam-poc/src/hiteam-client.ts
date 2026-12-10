import type { BridgeConfig } from "./config.js";
import {
  AgentListWireSchema,
  AppConfigWireSchema,
  IssueWireSchema,
  ProjectListWireSchema,
  type AgentWire,
  type IssueWire,
} from "./schemas.js";
import {
  BridgeError,
  HiTeamHttpError,
  HiTeamTransportError,
} from "./errors.js";
import type { SecretReader } from "./keychain.js";

export interface ProjectOption {
  id: string;
  name: string;
}

export interface AgentOption {
  id: string;
  name: string;
  available: boolean | null;
}

export interface CreateIssueInput {
  title: string;
  description: string;
  projectId: string | null;
  agentId: string;
  priority: "urgent" | "high" | "medium" | "low" | "none";
  dueDate: string | null;
}

interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  timeoutMs?: number;
}

export class HiTeamClient {
  private patPromise: Promise<string> | undefined;

  constructor(
    private readonly config: BridgeConfig,
    private readonly secrets: SecretReader,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async getConfig(): Promise<{ serverVersion: string | null }> {
    const raw = await this.requestJson("/api/config", { method: "GET" });
    const parsed = AppConfigWireSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BridgeError("malformed_response", "HiTeam 配置响应格式不兼容。");
    }
    return { serverVersion: parsed.data.server_version?.trim() || null };
  }

  async listProjects(): Promise<ProjectOption[]> {
    const raw = await this.requestJson("/api/projects?include_archived=false", { method: "GET" });
    const parsed = ProjectListWireSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BridgeError("malformed_response", "HiTeam 项目列表响应格式不兼容。");
    }
    return parsed.data.projects.map((project) => ({
      id: project.id,
      name: project.title,
    }));
  }

  async listAgents(): Promise<AgentOption[]> {
    const query = new URLSearchParams({ workspace_id: this.config.workspaceId });
    const raw = await this.requestJson(`/api/agents?${query.toString()}`, { method: "GET" });
    const parsed = AgentListWireSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BridgeError("malformed_response", "HiTeam 智能体列表响应格式不兼容。");
    }
    return parsed.data.map(agentToOption);
  }

  async createIssue(input: CreateIssueInput): Promise<IssueWire> {
    const body: Record<string, unknown> = {
      title: input.title,
      description: input.description,
      status: "todo",
      priority: input.priority,
      assignee_type: "agent",
      assignee_id: input.agentId,
    };
    if (input.projectId) body.project_id = input.projectId;
    if (input.dueDate) body.due_date = input.dueDate;

    const raw = await this.requestJson("/api/issues", {
      method: "POST",
      body,
      timeoutMs: 15_000,
    });
    const parsed = IssueWireSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BridgeError("malformed_response", "HiTeam 创建任务响应缺少有效的任务 ID。", {
        recoverable: false,
      });
    }
    return parsed.data;
  }

  private async pat(): Promise<string> {
    this.patPromise ??= this.secrets.readPat();
    try {
      return await this.patPromise;
    } catch (error) {
      this.patPromise = undefined;
      throw error;
    }
  }

  private async requestJson(path: string, options: RequestOptions): Promise<unknown> {
    const pat = await this.pat();
    const url = new URL(path, this.config.apiUrl);
    const headers = new Headers({
      Authorization: `Bearer ${pat}`,
      "X-Workspace-ID": this.config.workspaceId,
      Accept: "application/json",
      "Content-Type": "application/json",
    });

    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: options.method ?? "GET",
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: AbortSignal.timeout(options.timeoutMs ?? this.config.requestTimeoutMs),
      });
    } catch (error) {
      throw new HiTeamTransportError(
        options.method === "POST"
          ? "请求 HiTeam 后连接中断，无法确认任务是否创建。"
          : "无法连接 HiTeam，请检查本地服务或网络。",
      );
    }

    if (!response.ok) throw mapHttpError(response.status, options.method === "POST");

    try {
      return await response.json();
    } catch {
      throw new BridgeError("malformed_response", "HiTeam 返回了无法解析的响应。");
    }
  }
}

function agentToOption(agent: AgentWire): AgentOption {
  const status = agent.runtime_availability;
  return {
    id: agent.id,
    name: agent.name || "未命名智能体",
    available: status === "online" ? true : status === "unstable" || status === "offline" ? false : null,
  };
}

function mapHttpError(status: number, isCreate: boolean): HiTeamHttpError {
  if (status === 401) {
    return new HiTeamHttpError(status, "auth_invalid", "登录信息已失效，请在 HiTeam 重新创建 PAT。");
  }
  if (status === 403) {
    return new HiTeamHttpError(
      status,
      "workspace_forbidden",
      "当前 PAT 无权访问配置中的 HiTeam 工作区。",
    );
  }
  if (status >= 500) {
    return new HiTeamHttpError(status, "server_error", "HiTeam 服务暂时不可用。");
  }
  if (!isCreate) {
    return new HiTeamHttpError(status, "server_error", "无法读取 HiTeam 上下文。");
  }
  if (status >= 400) {
    return new HiTeamHttpError(
      status,
      "create_rejected",
      "无法创建任务，请检查项目、智能体和截止日期。",
    );
  }
  return new HiTeamHttpError(status, "server_error", "HiTeam 返回了意外状态。");
}
