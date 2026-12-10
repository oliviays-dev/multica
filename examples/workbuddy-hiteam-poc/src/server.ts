import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HiTeamBridgeService } from "./service.js";
import { CARD_RESOURCE_URI } from "./tools/responses.js";
import { registerHiteamTools } from "./tools/register.js";

export const SERVER_INSTRUCTIONS = `
WorkBuddy is the conversation and intent entry point. HiTeam is the authoritative source for tasks, agents, and execution state.

When a conversation creates owned, multi-step work, call hiteam_preview_task with a concise editable draft. Do not create a preview for pure discussion, explanations, brainstorm-only requests, or when the user says not to create a task.

Never call hiteam_create_task. It is available only to the MCP App confirmation button. Never say a task exists until hiteam_create_task returns an issue identifier.

Send only the confirmed goal, relevant context, expected output, and source note to HiTeam. Do not repeat the full WorkBuddy conversation, credentials, full API responses, run transcripts, comments, email addresses, or local paths.
`.trim();

export function createHiteamServer(service: HiTeamBridgeService, cardHtml: string): McpServer {
  const server = new McpServer(
    { name: "hiteam-workbuddy-poc", version: "0.1.0" },
    { instructions: SERVER_INSTRUCTIONS },
  );

  server.registerResource(
    "hiteam-task-card",
    CARD_RESOURCE_URI,
    {
      title: "HiTeam 任务卡",
      description: "WorkBuddy 发起、HiTeam 执行的任务预览和创建结果卡。",
      mimeType: "text/html;profile=mcp-app",
    },
    async () => ({
      contents: [
        {
          uri: CARD_RESOURCE_URI,
          mimeType: "text/html;profile=mcp-app",
          text: cardHtml,
        },
      ],
    }),
  );

  registerHiteamTools(server, service);
  return server;
}
