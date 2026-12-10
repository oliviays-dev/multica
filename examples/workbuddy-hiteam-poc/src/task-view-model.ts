import type { IssueWire } from "./schemas.js";
import type {
  PreviewCardPayload,
  PreviewRecord,
  StatusCardPayload,
  TaskPriority,
} from "./types.js";

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: "紧急",
  high: "高",
  medium: "中",
  low: "低",
  none: "无",
};

const STATUS_LABELS: Record<string, string> = {
  backlog: "待规划",
  todo: "待办",
  in_progress: "进行中",
  in_review: "审核中",
  done: "已完成",
  blocked: "已阻塞",
  cancelled: "已取消",
};

export function priorityLabel(priority: string): string {
  return PRIORITY_LABELS[priority as TaskPriority] ?? "无";
}

export function taskStatusLabel(status: string, statusName = ""): string {
  if (statusName.trim()) return statusName.trim();
  return STATUS_LABELS[status] ?? "状态未知";
}

export function buildPreviewCard(record: PreviewRecord): PreviewCardPayload {
  return {
    kind: "preview",
    previewToken: record.token,
    expiresAt: new Date(record.expiresAt).toISOString(),
    title: record.draft.title,
    description: record.draft.descriptionMarkdown,
    projectName: record.draft.projectName,
    agentName: record.draft.agentName,
    priority: record.draft.priority,
    priorityLabel: priorityLabel(record.draft.priority),
    dueDate: record.draft.dueDate,
    creationLabel: "WorkBuddy 发起 · HiTeam 执行",
    ...(record.error ? { error: record.error } : {}),
  };
}

export function buildStatusCard(
  record: PreviewRecord,
  issue: IssueWire,
  link: string,
  webOrigin: string,
): StatusCardPayload {
  return {
    kind: "status",
    title: issue.title || record.draft.title,
    issueIdentifier: issue.identifier || issue.id,
    taskStatus: issue.status,
    taskStatusLabel: taskStatusLabel(issue.status, issue.status_name),
    projectName: record.draft.projectName,
    agentName: record.draft.agentName,
    link,
    webOrigin,
    notice: "任务已创建。创建成功不代表运行完成。",
  };
}
