import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HiTeamBridgeService } from "../service.js";
import { registerContextTool } from "./context.js";
import { registerCreateTaskTool } from "./create-task.js";
import { registerHealthTool } from "./health.js";
import { registerPreviewTaskTool } from "./preview-task.js";

export function registerHiteamTools(server: McpServer, service: HiTeamBridgeService): void {
  registerHealthTool(server, service);
  registerContextTool(server, service);
  registerPreviewTaskTool(server, service);
  registerCreateTaskTool(server, service);
}
