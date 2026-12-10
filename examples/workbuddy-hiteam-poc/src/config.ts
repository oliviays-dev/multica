import { homedir } from "node:os";
import { join } from "node:path";
import { BridgeError } from "./errors.js";

export interface BridgeConfig {
  apiUrl: URL;
  webUrl: URL;
  webOrigin: string;
  workspaceId: string;
  workspaceSlug: string;
  keychainService: string;
  requestTimeoutMs: number;
  previewStorePath: string;
}

export const DEFAULT_PREVIEW_STORE_PATH = join(
  homedir(),
  ".workbuddy",
  "mcp-servers",
  "hiteam",
  "state",
  "previews",
);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REQUIRED_KEYS = [
  "HITEAM_API_URL",
  "HITEAM_WEB_URL",
  "HITEAM_WORKSPACE_ID",
  "HITEAM_WORKSPACE_SLUG",
  "HITEAM_PAT_KEYCHAIN_SERVICE",
] as const;

function requireEnv(env: NodeJS.ProcessEnv, key: (typeof REQUIRED_KEYS)[number]): string {
  const value = env[key]?.trim();
  if (!value) throw new BridgeError("config_invalid", `缺少配置：${key}`);
  return value;
}

function parseHttpUrl(key: string, raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BridgeError("config_invalid", `${key} 必须是有效 URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BridgeError("config_invalid", `${key} 只支持 http 或 https`);
  }
  if (!url.hostname || url.username || url.password) {
    throw new BridgeError("config_invalid", `${key} 不能包含空主机、用户名或密码`);
  }
  return url;
}

function parseTimeout(raw: string | undefined): number {
  if (!raw) return 10_000;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1_000 || value > 60_000) {
    throw new BridgeError("config_invalid", "HITEAM_REQUEST_TIMEOUT_MS 必须是 1000 到 60000 的整数");
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const missing = REQUIRED_KEYS.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new BridgeError("config_invalid", `缺少配置：${missing.join(", ")}`);
  }

  const apiUrl = parseHttpUrl("HITEAM_API_URL", requireEnv(env, "HITEAM_API_URL"));
  const webUrl = parseHttpUrl("HITEAM_WEB_URL", requireEnv(env, "HITEAM_WEB_URL"));
  const workspaceId = requireEnv(env, "HITEAM_WORKSPACE_ID");
  if (!UUID_PATTERN.test(workspaceId)) {
    throw new BridgeError("config_invalid", "HITEAM_WORKSPACE_ID 必须是 UUID");
  }

  const workspaceSlug = requireEnv(env, "HITEAM_WORKSPACE_SLUG");
  if (/[/\\?#\s]/.test(workspaceSlug)) {
    throw new BridgeError("config_invalid", "HITEAM_WORKSPACE_SLUG 不能包含路径分隔符或空白");
  }

  const keychainService = requireEnv(env, "HITEAM_PAT_KEYCHAIN_SERVICE");
  return {
    apiUrl,
    webUrl,
    webOrigin: webUrl.origin,
    workspaceId,
    workspaceSlug,
    keychainService,
    requestTimeoutMs: parseTimeout(env.HITEAM_REQUEST_TIMEOUT_MS),
    previewStorePath: env.HITEAM_PREVIEW_STORE_PATH?.trim() || DEFAULT_PREVIEW_STORE_PATH,
  };
}
