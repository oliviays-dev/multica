import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

export const CARD_RESOURCE_URI = "ui://hiteam/task-card.html";

export function plainResult(text: string, data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: data,
  };
}

export function cardResult(text: string, data: Record<string, unknown>): CallToolResult {
  return {
    ...plainResult(text, data),
    _meta: { ui: { resourceUri: CARD_RESOURCE_URI } },
  };
}
