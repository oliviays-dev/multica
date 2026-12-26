import { BrowserWindow, dialog, ipcMain } from "electron";
import { randomUUID } from "crypto";
import { constants as fsConstants } from "fs";
import {
  access,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "path";
import {
  OBSIDIAN_GET_DIRECTORY_CHANNEL,
  OBSIDIAN_PICK_DIRECTORY_CHANNEL,
  OBSIDIAN_SYNC_CHANNEL,
  type ObsidianDirectory,
  type ObsidianSyncRequest,
  type ObsidianSyncResult,
  type PickObsidianDirectoryResult,
} from "../shared/obsidian-sync";

const MAX_DIRECTORIES = 10_000;
const MAX_FILES = 10_000;
const MAX_RELATIVE_PATH_LENGTH = 1024;
const MAX_SEGMENT_CODE_POINTS = 128;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const WINDOWS_RESERVED_NAME =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

type DirectoryCheck =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "not_absolute"
        | "not_found"
        | "not_a_directory"
        | "not_readable"
        | "not_writable"
        | "error";
      error?: string;
    };

type ParsedFile = {
  parts: string[];
  content: string;
};

type ParsedPayload =
  | {
      ok: true;
      directories: string[][];
      files: ParsedFile[];
    }
  | {
      ok: false;
      reason: "invalid_request" | "too_large";
      error: string;
    };

class UnsafeSyncPathError extends Error {}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

function validWorkspaceId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 200 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

async function checkDirectory(path: string): Promise<DirectoryCheck> {
  if (!isAbsolute(path)) return { ok: false, reason: "not_absolute" };
  try {
    const info = await stat(path);
    if (!info.isDirectory()) return { ok: false, reason: "not_a_directory" };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { ok: false, reason: "not_found" };
    }
    return { ok: false, reason: "error", error: errorMessage(error) };
  }
  try {
    await access(path, fsConstants.R_OK);
  } catch {
    return { ok: false, reason: "not_readable" };
  }
  try {
    await access(path, fsConstants.W_OK);
  } catch {
    return { ok: false, reason: "not_writable" };
  }
  return { ok: true };
}

function parseRelativePath(
  value: unknown,
  extension: ".md" | null,
): string[] | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_RELATIVE_PATH_LENGTH ||
    value.includes("\0") ||
    value.includes("\\") ||
    value.startsWith("/") ||
    /^[A-Za-z]:/.test(value)
  ) {
    return null;
  }
  const parts = value.split("/");
  for (const part of parts) {
    if (
      !part ||
      part === "." ||
      part === ".." ||
      part.startsWith(".") ||
      part.endsWith(".") ||
      part.endsWith(" ") ||
      part.includes(":") ||
      hasControlChars(part) ||
      WINDOWS_RESERVED_NAME.test(part) ||
      Array.from(part).length > MAX_SEGMENT_CODE_POINTS
    ) {
      return null;
    }
  }
  if (extension && !parts[parts.length - 1]?.toLowerCase().endsWith(extension)) {
    return null;
  }
  return parts;
}

function pathKey(parts: readonly string[]): string {
  return parts.join("/").toLowerCase();
}

function pathPrefixes(parts: readonly string[]): string[][] {
  return parts.slice(1).map((_, index) => parts.slice(0, index + 1));
}

function parsePayload(request: {
  directories: unknown;
  files: unknown;
}): ParsedPayload {
  if (
    !Array.isArray(request.directories) ||
    !Array.isArray(request.files)
  ) {
    return {
      ok: false,
      reason: "invalid_request",
      error: "Invalid Obsidian sync payload",
    };
  }
  if (
    request.directories.length > MAX_DIRECTORIES ||
    request.files.length > MAX_FILES
  ) {
    return {
      ok: false,
      reason: "too_large",
      error: "Too many files or folders to sync",
    };
  }

  const directories = new Map<string, string[]>();
  for (const value of request.directories) {
    const parts = parseRelativePath(value, null);
    if (!parts) {
      return {
        ok: false,
        reason: "invalid_request",
        error: "Invalid folder path in Obsidian sync payload",
      };
    }
    directories.set(pathKey(parts), parts);
  }

  const files: ParsedFile[] = [];
  const fileKeys = new Set<string>();
  let totalBytes = 0;
  for (const value of request.files) {
    if (!value || typeof value !== "object") {
      return {
        ok: false,
        reason: "invalid_request",
        error: "Invalid file in Obsidian sync payload",
      };
    }
    const candidate = value as { path?: unknown; content?: unknown };
    const parts = parseRelativePath(candidate.path, ".md");
    if (!parts || typeof candidate.content !== "string") {
      return {
        ok: false,
        reason: "invalid_request",
        error: "Invalid Markdown file in Obsidian sync payload",
      };
    }
    const key = pathKey(parts);
    if (fileKeys.has(key)) {
      return {
        ok: false,
        reason: "invalid_request",
        error: "Duplicate Markdown file in Obsidian sync payload",
      };
    }
    const bytes = Buffer.byteLength(candidate.content, "utf8");
    totalBytes += bytes;
    if (bytes > MAX_FILE_BYTES || totalBytes > MAX_TOTAL_BYTES) {
      return {
        ok: false,
        reason: "too_large",
        error: "Knowledge base is too large to sync",
      };
    }
    fileKeys.add(key);
    files.push({ parts, content: candidate.content });
  }

  for (const parts of directories.values()) {
    for (const prefix of [parts, ...pathPrefixes(parts)]) {
      const key = pathKey(prefix);
      if (fileKeys.has(key)) {
        return {
          ok: false,
          reason: "invalid_request",
          error: "A folder and file collide in Obsidian sync payload",
        };
      }
    }
  }
  for (const file of files) {
    for (const prefix of pathPrefixes(file.parts)) {
      if (fileKeys.has(pathKey(prefix))) {
        return {
          ok: false,
          reason: "invalid_request",
          error: "A file is nested under another file in Obsidian sync payload",
        };
      }
    }
  }

  return {
    ok: true,
    directories: [...directories.values()],
    files,
  };
}

async function ensureSafeDirectories(
  root: string,
  parts: readonly string[],
): Promise<string> {
  let current = root;
  for (const part of parts) {
    const next = join(current, part);
    const rel = relative(root, next);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
      throw new UnsafeSyncPathError("Sync path leaves the selected folder");
    }
    let info;
    try {
      info = await lstat(next);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await mkdir(next);
      info = await lstat(next);
    }
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new UnsafeSyncPathError("Sync path crosses a symlink or file");
    }
    current = next;
  }
  return current;
}

async function writeMarkdownFile(
  parent: string,
  filename: string,
  content: string,
): Promise<void> {
  const target = join(parent, filename);
  try {
    const info = await lstat(target);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new UnsafeSyncPathError("Sync target is not a regular file");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const temporary = join(parent, `.multica-sync-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Writes a knowledge-base snapshot into an existing local folder.
 *
 * Paths are validated again here even though the renderer builds them, and
 * symlinks can never redirect a write outside the folder the user selected.
 */
export async function writeObsidianSyncFiles(
  directory: string,
  request: Pick<ObsidianSyncRequest, "directories" | "files">,
): Promise<ObsidianSyncResult> {
  const directoryCheck = await checkDirectory(directory);
  if (!directoryCheck.ok) {
    return {
      ok: false,
      reason: "invalid_directory",
      error:
        directoryCheck.error ??
        `Selected folder is not available: ${directoryCheck.reason}`,
    };
  }
  const payload = parsePayload(request);
  if (!payload.ok) return payload;

  let root: string;
  try {
    root = await realpath(directory);
  } catch (error) {
    return {
      ok: false,
      reason: "invalid_directory",
      error: errorMessage(error),
    };
  }

  try {
    for (const parts of payload.directories) {
      await ensureSafeDirectories(root, parts);
    }
    for (const file of payload.files) {
      const parent = await ensureSafeDirectories(root, file.parts.slice(0, -1));
      await writeMarkdownFile(parent, file.parts[file.parts.length - 1]!, file.content);
    }
  } catch (error) {
    if (error instanceof UnsafeSyncPathError) {
      return { ok: false, reason: "invalid_request", error: error.message };
    }
    return { ok: false, reason: "error", error: errorMessage(error) };
  }

  return {
    ok: true,
    directory,
    fileCount: payload.files.length,
    folderCount: payload.directories.length,
  };
}

export function obsidianPreferencesPath(userDataPath: string): string {
  return join(userDataPath, "obsidian-directories.json");
}

function parseDirectoryMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const candidate = value as { version?: unknown; directories?: unknown };
  if (
    candidate.version !== 1 ||
    !candidate.directories ||
    typeof candidate.directories !== "object" ||
    Array.isArray(candidate.directories)
  ) {
    return {};
  }
  const entries: [string, string][] = [];
  for (const [workspaceId, path] of Object.entries(candidate.directories)) {
    if (validWorkspaceId(workspaceId) && typeof path === "string" && isAbsolute(path)) {
      entries.push([workspaceId, path]);
    }
  }
  return Object.fromEntries(entries);
}

export async function loadObsidianDirectories(
  filePath: string,
): Promise<Record<string, string>> {
  try {
    return parseDirectoryMap(JSON.parse(await readFile(filePath, "utf8")));
  } catch {
    return {};
  }
}

export async function saveObsidianDirectories(
  filePath: string,
  directories: Record<string, string>,
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp`;
  await writeFile(
    temporary,
    JSON.stringify({ version: 1, directories }, null, 2),
    "utf8",
  );
  await rename(temporary, filePath);
}

export function setupObsidianSync(
  windowGetter: () => BrowserWindow | null,
  preferencesPath: string,
): void {
  let directoriesPromise: Promise<Record<string, string>> | null = null;
  const directories = () => {
    directoriesPromise ??= loadObsidianDirectories(preferencesPath);
    return directoriesPromise;
  };

  ipcMain.handle(
    OBSIDIAN_GET_DIRECTORY_CHANNEL,
    async (_event, workspaceId: unknown): Promise<ObsidianDirectory> => {
      if (!validWorkspaceId(workspaceId)) {
        return { path: null, basename: null };
      }
      const saved = await directories();
      const path = Object.hasOwn(saved, workspaceId)
        ? saved[workspaceId]
        : undefined;
      return path
        ? { path, basename: basename(path) }
        : { path: null, basename: null };
    },
  );

  ipcMain.handle(
    OBSIDIAN_PICK_DIRECTORY_CHANNEL,
    async (
      event,
      workspaceId: unknown,
      defaultPath?: unknown,
    ): Promise<PickObsidianDirectoryResult> => {
      if (!validWorkspaceId(workspaceId)) {
        return { ok: false, reason: "invalid_request" };
      }
      const window =
        BrowserWindow.fromWebContents(event.sender) ?? windowGetter();
      if (!window) return { ok: false, reason: "no_window" };
      try {
        const chosen = await dialog.showOpenDialog(window, {
          properties: ["openDirectory", "createDirectory"],
          ...(typeof defaultPath === "string" && isAbsolute(defaultPath)
            ? { defaultPath }
            : {}),
        });
        if (chosen.canceled || chosen.filePaths.length === 0) {
          return { ok: false, reason: "cancelled" };
        }
        const path = chosen.filePaths[0];
        if (!path) return { ok: false, reason: "cancelled" };
        const check = await checkDirectory(path);
        if (!check.ok) {
          return {
            ok: false,
            reason: "invalid_directory",
            error: check.error ?? check.reason,
          };
        }
        const current = await directories();
        const next = { ...current, [workspaceId]: path };
        await saveObsidianDirectories(preferencesPath, next);
        directoriesPromise = Promise.resolve(next);
        return { ok: true, path, basename: basename(path) };
      } catch (error) {
        return { ok: false, reason: "error", error: errorMessage(error) };
      }
    },
  );

  ipcMain.handle(
    OBSIDIAN_SYNC_CHANNEL,
    async (_event, raw: unknown): Promise<ObsidianSyncResult> => {
      if (!raw || typeof raw !== "object") {
        return {
          ok: false,
          reason: "invalid_request",
          error: "Invalid Obsidian sync request",
        };
      }
      const request = raw as {
        workspaceId?: unknown;
        directories?: unknown;
        files?: unknown;
      };
      if (!validWorkspaceId(request.workspaceId)) {
        return {
          ok: false,
          reason: "invalid_request",
          error: "Invalid workspace id",
        };
      }
      const saved = await directories();
      const directory = Object.hasOwn(saved, request.workspaceId)
        ? saved[request.workspaceId]
        : undefined;
      if (!directory) {
        return { ok: false, reason: "no_directory" };
      }
      return writeObsidianSyncFiles(directory, {
        directories: request.directories as string[],
        files: request.files as ObsidianSyncRequest["files"],
      });
    },
  );
}
