export type PublicToolErrorCode =
  | "config_invalid"
  | "credential_unavailable"
  | "auth_invalid"
  | "workspace_forbidden"
  | "api_unreachable"
  | "project_not_found"
  | "agent_not_found"
  | "agent_archived"
  | "preview_expired"
  | "preview_already_creating"
  | "create_rejected"
  | "create_uncertain"
  | "server_error"
  | "malformed_response";

export interface PublicToolError {
  code: PublicToolErrorCode;
  message: string;
  recoverable: boolean;
  link?: string;
}

export type ToolResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: PublicToolError; data?: T };

export class BridgeError extends Error {
  readonly code: PublicToolErrorCode;
  readonly recoverable: boolean;
  readonly publicMessage: string;
  readonly link?: string;

  constructor(
    code: PublicToolErrorCode,
    publicMessage: string,
    options: { recoverable?: boolean; link?: string; cause?: unknown } = {},
  ) {
    super(publicMessage, { cause: options.cause });
    this.name = "BridgeError";
    this.code = code;
    this.recoverable = options.recoverable ?? false;
    this.publicMessage = publicMessage;
    if (options.link !== undefined) this.link = options.link;
  }
}

export class HiTeamHttpError extends BridgeError {
  readonly status: number;

  constructor(status: number, code: PublicToolErrorCode, message: string) {
    super(code, message, { recoverable: true });
    this.name = "HiTeamHttpError";
    this.status = status;
  }
}

export class HiTeamTransportError extends BridgeError {
  constructor(message = "无法连接 HiTeam，请检查本地服务或网络。") {
    super("api_unreachable", message, { recoverable: true });
    this.name = "HiTeamTransportError";
  }
}

export function publicError(error: unknown): PublicToolError {
  if (error instanceof BridgeError) {
    return {
      code: error.code,
      message: error.publicMessage,
      recoverable: error.recoverable,
      ...(error.link ? { link: error.link } : {}),
    };
  }
  return {
    code: "server_error",
    message: "HiTeam Bridge 遇到意外错误，请稍后重试。",
    recoverable: true,
  };
}

export function ok<T>(data: T): ToolResult<T> {
  return { ok: true, data };
}

export function failed(error: unknown): ToolResult<never> {
  return { ok: false, error: publicError(error) };
}

export function failedWithData<T>(error: PublicToolError, data: T): ToolResult<T> {
  return { ok: false, error, data };
}
