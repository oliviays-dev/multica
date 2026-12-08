import { app, BrowserWindow, dialog, shell } from "electron";
import { writeFile } from "fs/promises";
import { basename, extname, isAbsolute, join } from "path";
import type { SaveTextFileRequest, SaveTextFileResult } from "../shared/document-export";

/** Markdown is text; this also keeps a malformed renderer from streaming unbounded IPC data. */
const MAX_EXPORT_BYTES = 25 * 1024 * 1024;
const MAX_FILENAME_CODE_POINTS = 64;

function sanitizeFilename(value: string): string {
  const stem = Array.from(basename(value).trim().replace(/\.(md|markdown)$/i, ""))
    .slice(0, MAX_FILENAME_CODE_POINTS)
    .join("")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  return `${stem || "Untitled"}.md`;
}

export async function saveTextFile(
  sourceWindow: BrowserWindow | null,
  request: unknown,
): Promise<SaveTextFileResult> {
  if (!sourceWindow) return { ok: false, reason: "error", error: "No source window" };
  if (
    !request ||
    typeof request !== "object" ||
    typeof (request as SaveTextFileRequest).filename !== "string" ||
    typeof (request as SaveTextFileRequest).content !== "string"
  ) {
    return { ok: false, reason: "error", error: "Invalid export request" };
  }
  const input = request as SaveTextFileRequest;
  const filename = sanitizeFilename(input.filename);
  const chosen = await dialog.showSaveDialog(sourceWindow, {
    defaultPath: join(app.getPath("downloads"), filename),
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
  if (chosen.canceled || !chosen.filePath) return { ok: false, reason: "cancelled" };

  // The native dialog is the user's path authority. Re-normalize the extension
  // so the content type always matches what we write.
  if (!isAbsolute(chosen.filePath)) {
    return { ok: false, reason: "error", error: "Export path must be absolute" };
  }
  const extension = extname(chosen.filePath).toLowerCase();
  const stem = extension ? chosen.filePath.slice(0, -extension.length) : chosen.filePath;
  const target = `${stem}.md`;
  try {
    const bytes = Buffer.from(input.content, "utf8");
    if (bytes.byteLength > MAX_EXPORT_BYTES) {
      return { ok: false, reason: "error", error: "Document is too large to export" };
    }
    await writeFile(target, bytes);
  } catch (err) {
    return {
      ok: false,
      reason: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (input.reveal) shell.showItemInFolder(target);
  return { ok: true, path: target };
}

