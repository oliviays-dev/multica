import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CARD_RESOURCE_URI, cardResult } from "./responses.js";
import type { HiTeamBridgeService } from "../service.js";

const dueDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }, "截止日期必须是有效的 YYYY-MM-DD");

export function registerPreviewTaskTool(server: McpServer, service: HiTeamBridgeService): void {
  server.registerTool(
    "hiteam_preview_task",
    {
      title: "预览 HiTeam 任务",
      description:
        "当对话形成一件需要跟踪、由用户负责或需要智能体推进的工作时，生成只读任务预览。该工具绝不创建任务。",
      inputSchema: {
        title: z.string().trim().min(1).max(200),
        description_markdown: z.string().trim().min(1).max(8_000),
        project_id: z.string().min(1).nullable().optional(),
        agent_id: z.string().min(1),
        priority: z.enum(["urgent", "high", "medium", "low", "none"]).default("none"),
        due_date: dueDateSchema.nullable().optional(),
        source_summary: z.string().trim().max(1_000).nullable().optional(),
      },
      _meta: {
        ui: {
          resourceUri: CARD_RESOURCE_URI,
          visibility: ["model"],
        },
      },
    },
    async (input) => {
      const result = await service.previewTask({
        title: input.title,
        descriptionMarkdown: input.description_markdown,
        projectId: input.project_id ?? null,
        agentId: input.agent_id,
        priority: input.priority,
        dueDate: input.due_date ?? null,
        sourceSummary: input.source_summary ?? null,
      });
      return cardResult(result.ok ? "任务预览已生成，请由用户在卡片中确认。" : result.error.message, result);
    },
  );
}
