import type { PublicToolError } from "./errors.js";
import type { IssueWire } from "./schemas.js";

export type TaskPriority = "urgent" | "high" | "medium" | "low" | "none";

export interface TaskDraft {
  title: string;
  descriptionMarkdown: string;
  projectId: string | null;
  projectName: string | null;
  agentId: string;
  agentName: string;
  priority: TaskPriority;
  dueDate: string | null;
  sourceSummary: string | null;
}

export interface PreviewCardPayload {
  kind: "preview";
  previewToken: string;
  expiresAt: string;
  title: string;
  description: string;
  projectName: string | null;
  agentName: string;
  priority: TaskPriority;
  priorityLabel: string;
  dueDate: string | null;
  creationLabel: "WorkBuddy 发起 · HiTeam 执行";
  error?: PublicToolError;
}

export interface StatusCardPayload {
  kind: "status";
  title: string;
  issueIdentifier: string;
  taskStatus: string;
  taskStatusLabel: string;
  projectName: string | null;
  agentName: string;
  link: string;
  webOrigin: string;
  notice: string;
}

export type TaskCardPayload = PreviewCardPayload | StatusCardPayload;

export interface PreviewRecord {
  token: string;
  createdAt: number;
  expiresAt: number;
  draft: TaskDraft;
  state: "preview" | "creating" | "created" | "failed" | "uncertain";
  issue?: IssueWire;
  line?: string;
  error?: PublicToolError;
}
