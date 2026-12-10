import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { HiTeamBridgeService } from "../service.js";
import { plainResult } from "./responses.js";

export function registerHealthTool(server: McpServer, service: HiTeamBridgeService): void {
  server.registerTool(
    "hiteam_health",
    {
      title: "检查 HiTeam 连接",
      description: "检查配置、HiTeam API、PAT 和当前工作区是否可用。",
      inputSchema: {},
    },
    async () => {
      const result = await service.health();
      return plainResult(result.ok ? "HiTeam 连接正常。" : result.error.message, result);
    },
  );
}
