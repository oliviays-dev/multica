import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HiTeamBridgeService } from "../service.js";
import { plainResult } from "./responses.js";

export function registerContextTool(server: McpServer, service: HiTeamBridgeService): void {
  server.registerTool(
    "hiteam_get_context",
    {
      title: "读取 HiTeam 上下文",
      description: "读取当前工作区、可见项目和可分派智能体，只返回白名单字段。",
      inputSchema: {
        refresh: z.boolean().optional().describe("POC 保留字段；阶段 1 不缓存项目或智能体。"),
      },
    },
    async () => {
      const result = await service.getContext();
      return plainResult(
        result.ok
          ? `已读取 ${result.data.projects.length} 个项目和 ${result.data.agents.length} 个智能体。`
          : result.error.message,
        result,
      );
    },
  );
}
