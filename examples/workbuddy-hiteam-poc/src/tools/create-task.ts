import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HiTeamBridgeService } from "../service.js";
import { CARD_RESOURCE_URI, cardResult } from "./responses.js";

export function registerCreateTaskTool(server: McpServer, service: HiTeamBridgeService): void {
  server.registerTool(
    "hiteam_create_task",
    {
      title: "创建已确认的 HiTeam 任务",
      description:
        "仅由任务预览卡中的用户确认按钮调用。只接受当前 Bridge 生成的预览令牌，不能由模型自行调用。",
      inputSchema: {
        preview_token: z.string().min(1),
      },
      _meta: {
        ui: {
          resourceUri: CARD_RESOURCE_URI,
          visibility: ["app"],
        },
      },
    },
    async ({ preview_token }) => {
      const result = await service.createTask(preview_token);
      const text = result.ok
        ? result.data.kind === "status"
          ? `HiTeam 任务 ${result.data.issueIdentifier} 已创建。`
          : "任务预览仍待处理。"
        : result.error.message;
      return cardResult(text, result);
    },
  );
}
