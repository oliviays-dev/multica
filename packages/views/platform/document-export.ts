import type { SaveTextFileRequest } from "@multica/core/docs/export";
import { documentFileName, markdownDocument } from "@multica/core/docs/export";

export type SaveTextFileResult =
  | { ok: true; path?: string }
  | { ok: false; reason: "cancelled" | "unsupported" | "error"; error?: string };

type LocalFileManagerKind = "finder" | "explorer" | "file-manager";

interface DesktopSaveTextFileAPI {
  appInfo?: { os?: "macos" | "windows" | "linux" | "unknown" };
  saveTextFile?: (
    request: SaveTextFileRequest,
  ) => Promise<SaveTextFileResult>;
}

function readDesktopAPI(): DesktopSaveTextFileAPI | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window as unknown as { desktopAPI?: DesktopSaveTextFileAPI }
  ).desktopAPI;
}

/** The localized menu should name the user's actual file manager. */
export function localFileManagerKind(): LocalFileManagerKind | null {
  const api = readDesktopAPI();
  if (!api?.saveTextFile) return null;
  switch (api.appInfo?.os) {
    case "macos":
      return "finder";
    case "windows":
      return "explorer";
    case "linux":
      return "file-manager";
    default:
      return null;
  }
}

function browserDownload(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoke on the next task: Safari aborts the download if the URL dies while
  // the click is still being processed synchronously.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Saves through the desktop bridge, or downloads with the browser when on web. */
export async function saveTextFile(
  request: SaveTextFileRequest,
): Promise<SaveTextFileResult> {
  const bridge = readDesktopAPI();
  if (bridge?.saveTextFile) return bridge.saveTextFile(request);
  browserDownload(request.filename, request.content);
  return { ok: true };
}

/** Desktop-only save followed by showing the saved file in Finder/Explorer. */
export async function saveTextFileAndReveal(
  request: SaveTextFileRequest,
): Promise<SaveTextFileResult> {
  const bridge = readDesktopAPI();
  if (!bridge?.saveTextFile) return { ok: false, reason: "unsupported" };
  return bridge.saveTextFile({ ...request, reveal: true });
}

export { documentFileName, markdownDocument };
