import { api } from "@multica/core/api";
import type { KnowledgePageContext } from "@multica/core/chat";

/**
 * The host half of the bridge.
 *
 * A surface asks; the host performs the call on the signed-in user's own
 * session and returns the result. The plugin holds no credential, so this is
 * the only path from a surface into Multica.
 *
 * Identity is bound by three things together: the expected outer frame window,
 * a single-use launch challenge, and the guest-created MessagePort. Origin is
 * not useful for the inner plugin frame because its sandbox makes it opaque.
 */

const BRIDGE_PROTOCOL_VERSION = 2;
const BRIDGE_CONNECT_MESSAGE = "multica:plugin-bridge-connect";

type BridgeMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

type BridgeRequest =
  | { id: string; kind: "action"; method: BridgeMethod; path: string; body?: unknown }
  | { id: string; kind: "ui.resize"; height: number }
  | { id: string; kind: "ui.openExternal"; url: string }
  | {
      id: string;
      kind: "ui.webPreview";
      url: string;
      bounds: { x: number; y: number; width: number; height: number };
    }
  | { id: string; kind: "ui.closeWebPreview" }
  | {
      id: string;
      kind: "ui.pageContext";
      context: KnowledgePageContext | null;
    };

/** Paths a surface may name. Anything else is refused before it reaches fetch. */
const ALLOWED_PATHS: RegExp[] = [
  /^\/context$/,
  /^\/issues\/[^/]+$/,
  /^\/issues\/[^/]+\/comments$/,
  /^\/storage\/(workspace|user)$/,
  /^\/storage\/(workspace|user)\/[^/]+$/,
  // A surface invoking its OWN plugin's hook: the `ui` trigger. The server
  // still checks the manifest declared it, and the installation is the one
  // this bridge was created for — a surface cannot reach another plugin's
  // hook by naming it here.
  /^\/hooks\/[^/]+$/,
];

const MAX_RESIZE_PX = 4000;

function isAllowedPath(path: string): boolean {
  return ALLOWED_PATHS.some((pattern) => pattern.test(path));
}

const ALLOWED_METHODS = new Set(["GET", "POST", "PATCH", "PUT", "DELETE"]);

function isBridgeRequest(value: unknown): value is BridgeRequest {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== "string") return false;
  if (candidate.kind === "ui.resize") return typeof candidate.height === "number";
  if (candidate.kind === "ui.openExternal") {
    return typeof candidate.url === "string" && candidate.url.length <= 4096;
  }
  if (candidate.kind === "ui.closeWebPreview") return true;
  if (candidate.kind === "ui.pageContext") {
    const context = candidate.context as Record<string, unknown> | null;
    if (context === null) return true;
    return typeof context === "object"
      && context.type === "knowledge"
      && typeof context.id === "string" && context.id.length > 0 && context.id.length <= 200
      && typeof context.label === "string" && context.label.length > 0 && context.label.length <= 300
      && (context.description === undefined
        || (typeof context.description === "string" && context.description.length <= 500));
  }
  if (candidate.kind === "ui.webPreview") {
    const bounds = candidate.bounds as Record<string, unknown> | null;
    return typeof candidate.url === "string" && candidate.url.length <= 4096 &&
      typeof bounds === "object" && bounds !== null &&
      ["x", "y", "width", "height"].every((key) => typeof bounds[key] === "number" && Number.isFinite(bounds[key]));
  }
  return (
    candidate.kind === "action" &&
    typeof candidate.path === "string" &&
    // An allowlist, not "is a string": an arbitrary verb would otherwise reach
    // fetch and rely on the server's 405 to stop it.
    typeof candidate.method === "string" && ALLOWED_METHODS.has(candidate.method)
  );
}

export interface SurfaceBridgeOptions {
  installationId: string;
  /** Single-use proof returned with this exact hosted document URL. */
  bridgeToken: string;
  /** Mounted-on issue, forwarded to /context so the surface knows where it is. */
  issueId?: string;
  onResize?: (height: number) => void;
  onWebPreview?: (
    url: string,
    bounds: { x: number; y: number; width: number; height: number },
  ) => Promise<{ native: boolean }>;
  onCloseWebPreview?: () => Promise<void>;
  onPageContext?: (context: KnowledgePageContext | null) => void;
}

export interface SurfaceBridge {
  /**
   * Arms the listener before the trusted outer document is assigned. The guest
   * creates the channel; the host accepts its port only once all launch proofs
   * match. `theme` is read when the guest connects, so the first push is
   * current even if the theme changed while the surface loaded.
   */
  connect(frame: HTMLIFrameElement, theme: Record<string, string> | (() => Record<string, string>)): void;
  /** Pushes a theme change to an already-connected frame. */
  pushTheme(theme: Record<string, string>): void;
  /** Ask the surface to open a semantic document reference from chat history. */
  pushOpenDocument(id: string): void;
  close(): void;
}

export function createSurfaceBridge(options: SurfaceBridgeOptions): SurfaceBridge {
  let port: MessagePort | null = null;
  let closed = false;
  let connected = false;
  let pendingOpenDocumentId: string | null = null;
  const connectListeners: Array<(event: MessageEvent) => void> = [];

  const errorText = (error: unknown) => error instanceof Error ? error.message : "host UI request failed";

  const handle = async (request: BridgeRequest, port: MessagePort) => {
    if (request.kind === "ui.resize") {
      // Clamped: a surface asking for a 10-million-pixel frame is a bug or an
      // attempt to push the rest of the page out of view.
      options.onResize?.(Math.min(Math.max(0, request.height), MAX_RESIZE_PX));
      return;
    }
    if (request.kind === "ui.openExternal") {
      try {
        const target = new URL(request.url);
        if ((target.protocol !== "https:" && target.protocol !== "http:") || target.username || target.password) {
          return;
        }
        // This is an explicit user action relayed over the private bridge. The
        // sandbox stays opaque; the trusted host owns the new top-level tab.
        window.open(target.toString(), "_blank", "noopener,noreferrer");
      } catch {
        return;
      }
      return;
    }
    if (request.kind === "ui.webPreview") {
      try {
        const native = await options.onWebPreview?.(request.url, request.bounds) ?? { native: false };
        port.postMessage({ id: request.id, ok: true, status: 200, data: native });
      } catch (error) {
        // Always answer a UI request. Leaving the port silent turns one host
        // failure into a delayed unhandled rejection inside the plugin.
        port.postMessage({ id: request.id, ok: false, status: 500, error: errorText(error) });
      }
      return;
    }
    if (request.kind === "ui.closeWebPreview") {
      try {
        await options.onCloseWebPreview?.();
        port.postMessage({ id: request.id, ok: true, status: 200, data: { closed: true } });
      } catch (error) {
        port.postMessage({ id: request.id, ok: false, status: 500, error: errorText(error) });
      }
      return;
    }
    if (request.kind === "ui.pageContext") {
      options.onPageContext?.(request.context);
      return;
    }

    if (!isAllowedPath(request.path)) {
      port.postMessage({ id: request.id, ok: false, status: 400, error: `unsupported path ${request.path}` });
      return;
    }

    try {
      const result = await api.callPluginAction(options.installationId, {
        method: request.method,
        path: request.path,
        body: request.body,
        issueId: options.issueId,
      });
      port.postMessage({ id: request.id, ok: true, status: 200, data: result });
    } catch (error) {
      // The status matters to the surface: 403 means "the admin did not grant
      // this", which is a different thing for a plugin author to fix than 404.
      const status = typeof (error as { status?: number })?.status === "number" ? (error as { status: number }).status : 500;
      const message = error instanceof Error ? error.message : "plugin action failed";
      port.postMessage({ id: request.id, ok: false, status, error: message });
    }
  };

  return {
    connect(frame, theme) {
      if (closed) return;
      const onConnect = (event: MessageEvent) => {
        const data = event.data as { type?: string; version?: number; challenge?: string } | null;
        if (data?.type !== BRIDGE_CONNECT_MESSAGE) return;
        // The outer frame is trusted host code. It forwards an inner port only
        // after its own source, protocol and challenge checks have passed.
        if (!frame.contentWindow || event.source !== frame.contentWindow) return;
        if (data.version !== BRIDGE_PROTOCOL_VERSION || data.challenge !== options.bridgeToken) return;
        const guestPort = event.ports?.[0];
        if (!guestPort || closed || connected) return;

        connected = true;
        window.removeEventListener("message", onConnect);
        port = guestPort;
        port.onmessage = (portEvent) => {
          if (!isBridgeRequest(portEvent.data)) return;
          void handle(portEvent.data, guestPort).catch(() => undefined);
        };
        port.start();
        port.postMessage({ kind: "theme", theme: typeof theme === "function" ? theme() : theme });
        if (pendingOpenDocumentId) {
          port.postMessage({ kind: "ui.openDocument", id: pendingOpenDocumentId });
          pendingOpenDocumentId = null;
        }
      };
      connectListeners.push(onConnect);
      window.addEventListener("message", onConnect);
    },
    pushTheme(theme) {
      port?.postMessage({ kind: "theme", theme });
    },
    pushOpenDocument(id) {
      pendingOpenDocumentId = id;
      port?.postMessage({ kind: "ui.openDocument", id });
    },
    close() {
      closed = true;
      pendingOpenDocumentId = null;
      for (const listener of connectListeners.splice(0)) window.removeEventListener("message", listener);
      port?.close();
      port = null;
    },
  };
}
