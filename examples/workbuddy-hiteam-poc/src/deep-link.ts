import type { BridgeConfig } from "./config.js";
import { BridgeError } from "./errors.js";

function isAllowedProtocol(url: URL): boolean {
  return url.protocol === "http:" || url.protocol === "https:";
}

export function buildIssueLink(config: BridgeConfig, issue: { id: string; identifier: string }): string {
  const reference = issue.identifier || issue.id;
  const base = new URL(config.webUrl);
  base.pathname = `${base.pathname.replace(/\/+$/, "")}/${encodeURIComponent(config.workspaceSlug)}/issues/${encodeURIComponent(reference)}`;
  base.search = "";
  base.hash = "";
  return validateHiTeamLink(base.toString(), config.webOrigin);
}

export function validateHiTeamLink(raw: string, expectedOrigin: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BridgeError("malformed_response", "HiTeam 任务链接无效。");
  }
  if (
    !isAllowedProtocol(url) ||
    url.username ||
    url.password ||
    url.origin !== expectedOrigin
  ) {
    throw new BridgeError("malformed_response", "HiTeam 任务链接来源不受信任。");
  }
  return url.toString();
}
