import type { BridgeConfig } from "./config.js";
import { buildIssueDescription } from "./description.js";
import { buildIssueLink } from "./deep-link.js";
import {
  BridgeError,
  HiTeamHttpError,
  HiTeamTransportError,
  failed,
  failedWithData,
  ok,
  publicError,
  type PublicToolError,
  type ToolResult,
} from "./errors.js";
import type {
  AgentOption,
  CreateIssueInput,
  HiTeamClient,
  ProjectOption,
} from "./hiteam-client.js";
import { PreviewStore } from "./preview-store.js";
import type { IssueWire } from "./schemas.js";
import { buildPreviewCard, buildStatusCard } from "./task-view-model.js";
import type {
  PreviewCardPayload,
  StatusCardPayload,
  TaskDraft,
  TaskPriority,
} from "./types.js";

export interface PreviewTaskInput {
  title: string;
  descriptionMarkdown: string;
  projectId: string | null;
  agentId: string;
  priority: TaskPriority;
  dueDate: string | null;
  sourceSummary: string | null;
}

export interface HealthData {
  apiReachable: boolean;
  authValid: boolean;
  workspaceId: string;
  workspaceSlug: string;
  serverVersion: string | null;
}

export interface ContextData {
  workspace: { id: string; slug: string };
  projects: ProjectOption[];
  agents: AgentOption[];
}

export interface HiTeamGateway {
  getConfig(): Promise<{ serverVersion: string | null }>;
  listProjects(): Promise<ProjectOption[]>;
  listAgents(): Promise<AgentOption[]>;
  createIssue(input: CreateIssueInput): Promise<IssueWire>;
}

const UNCERTAIN_CREATE_ERROR: PublicToolError = {
  code: "create_uncertain",
  message: "无法确认创建结果，请先在 HiTeam 查看，避免重复创建。",
  recoverable: false,
};

export class HiTeamBridgeService {
  constructor(
    private readonly config: BridgeConfig,
    private readonly client: HiTeamClient | HiTeamGateway,
    private readonly previews: PreviewStore,
  ) {}

  async health(): Promise<ToolResult<HealthData>> {
    try {
      const [, config] = await Promise.all([this.client.listAgents(), this.client.getConfig()]);
      return ok({
        apiReachable: true,
        authValid: true,
        workspaceId: this.config.workspaceId,
        workspaceSlug: this.config.workspaceSlug,
        serverVersion: config.serverVersion,
      });
    } catch (error) {
      return failed(error);
    }
  }

  async getContext(): Promise<ToolResult<ContextData>> {
    try {
      const [projects, agents] = await Promise.all([
        this.client.listProjects(),
        this.client.listAgents(),
      ]);
      return ok({
        workspace: { id: this.config.workspaceId, slug: this.config.workspaceSlug },
        projects,
        agents,
      });
    } catch (error) {
      return failed(error);
    }
  }

  async previewTask(input: PreviewTaskInput): Promise<ToolResult<PreviewCardPayload>> {
    try {
      const [projects, agents] = await Promise.all([
        this.client.listProjects(),
        this.client.listAgents(),
      ]);
      const project = input.projectId
        ? projects.find((candidate) => candidate.id === input.projectId)
        : null;
      if (input.projectId && !project) {
        throw new BridgeError("project_not_found", "所选 HiTeam 项目不可用，请重新选择。");
      }
      const agent = agents.find((candidate) => candidate.id === input.agentId);
      if (!agent) {
        throw new BridgeError("agent_not_found", "所选 HiTeam 智能体不可用，请重新选择。");
      }

      const draft: TaskDraft = {
        title: input.title.trim(),
        descriptionMarkdown: input.descriptionMarkdown.trim(),
        projectId: project?.id ?? null,
        projectName: project?.name ?? null,
        agentId: agent.id,
        agentName: agent.name,
        priority: input.priority,
        dueDate: input.dueDate,
        sourceSummary: input.sourceSummary?.trim() || null,
      };
      return ok(buildPreviewCard(await this.previews.create(draft)));
    } catch (error) {
      return failed(error);
    }
  }

  async createTask(
    previewToken: string,
  ): Promise<ToolResult<StatusCardPayload | PreviewCardPayload>> {
    let begun: Awaited<ReturnType<PreviewStore["beginCreate"]>>;
    try {
      begun = await this.previews.beginCreate(previewToken);
    } catch (error) {
      return failed(error);
    }

    const { record } = begun;
    if (begun.kind === "already_created" && record.issue && record.line) {
      return ok(buildStatusCard(record, record.issue, record.line, this.config.webOrigin));
    }
    if (begun.kind === "already_created") {
      return failed(new BridgeError("server_error", "创建结果暂时不可读取。"));
    }

    try {
      const issue = await this.client.createIssue({
        title: record.draft.title,
        description: buildIssueDescription({
          descriptionMarkdown: record.draft.descriptionMarkdown,
          sourceSummary: record.draft.sourceSummary,
        }),
        projectId: record.draft.projectId,
        agentId: record.draft.agentId,
        priority: record.draft.priority,
        dueDate: record.draft.dueDate,
      });
      const link = buildIssueLink(this.config, issue);
      await this.previews.markCreated(previewToken, issue, link);
      return ok(buildStatusCard(record, issue, link, this.config.webOrigin));
    } catch (error) {
      const uncertain = isUncertainCreateFailure(error);
      if (uncertain) {
        await this.previews.markUncertain(previewToken, UNCERTAIN_CREATE_ERROR);
        return failedWithData(
          UNCERTAIN_CREATE_ERROR,
          buildPreviewCard(await this.previews.get(previewToken)),
        );
      }
      const errorView = publicError(error);
      await this.previews.markFailed(previewToken, errorView);
      return failedWithData(errorView, buildPreviewCard(await this.previews.get(previewToken)));
    }
  }
}

function isUncertainCreateFailure(error: unknown): boolean {
  if (error instanceof HiTeamTransportError) return true;
  return error instanceof HiTeamHttpError && error.status >= 500;
}
