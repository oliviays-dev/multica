import { api } from "@multica/core/api";
import { buildObsidianSyncPlan } from "@multica/core/docs/obsidian";
import type { Doc } from "@multica/core/types";

const DOC_FETCH_CONCURRENCY = 4;
const BROWSER_DIRECTORY_DB = "multica-obsidian-sync";
const BROWSER_DIRECTORY_STORE = "directories";
const BROWSER_PICKER_ID = "multica-obsidian";

export interface ObsidianDirectoryState {
  path: string | null;
  basename: string | null;
}

export type PickObsidianDirectoryResult =
  | { ok: true; path: string; basename: string }
  | {
      ok: false;
      reason:
        | "cancelled"
        | "no_window"
        | "invalid_request"
        | "invalid_directory"
        | "permission_denied"
        | "unsupported"
        | "error";
      error?: string;
    };

export interface ObsidianSyncFile {
  path: string;
  content: string;
}

export interface ObsidianSyncRequest {
  workspaceId: string;
  directories: string[];
  files: ObsidianSyncFile[];
}

export type ObsidianSyncResult =
  | {
      ok: true;
      directory: string;
      fileCount: number;
      folderCount: number;
    }
  | {
      ok: false;
      reason:
        | "no_directory"
        | "invalid_directory"
        | "invalid_request"
        | "too_large"
        | "permission_denied"
        | "unsupported"
        | "error";
      error?: string;
    };

interface DesktopObsidianAPI {
  getObsidianDirectory?: (workspaceId: string) => Promise<unknown>;
  pickObsidianDirectory?: (
    workspaceId: string,
    defaultPath?: string,
  ) => Promise<PickObsidianDirectoryResult>;
  syncObsidian?: (request: ObsidianSyncRequest) => Promise<ObsidianSyncResult>;
}

type DirectoryPermissionMode = "read" | "readwrite";

type BrowserDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor?: {
    mode?: DirectoryPermissionMode;
  }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: {
    mode?: DirectoryPermissionMode;
  }) => Promise<PermissionState>;
};

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: DirectoryPermissionMode;
  }) => Promise<FileSystemDirectoryHandle>;
}

const browserDirectories = new Map<string, BrowserDirectoryHandle>();

function readDesktopAPI(): DesktopObsidianAPI | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window as unknown as { desktopAPI?: DesktopObsidianAPI }
  ).desktopAPI;
}

function hasDesktopBridge(
  bridge: DesktopObsidianAPI | undefined,
): bridge is Required<DesktopObsidianAPI> {
  return (
    typeof bridge?.getObsidianDirectory === "function" &&
    typeof bridge.pickObsidianDirectory === "function" &&
    typeof bridge.syncObsidian === "function"
  );
}

function browserDirectoryPicker():
  | ((options?: {
      id?: string;
      mode?: DirectoryPermissionMode;
    }) => Promise<FileSystemDirectoryHandle>)
  | null {
  if (typeof window === "undefined") return null;
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  return typeof picker === "function" ? picker.bind(window) : null;
}

export function isObsidianSyncAvailable(): boolean {
  return hasDesktopBridge(readDesktopAPI()) || browserDirectoryPicker() !== null;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function openBrowserDirectoryDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable"));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(BROWSER_DIRECTORY_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(BROWSER_DIRECTORY_STORE)) {
        db.createObjectStore(BROWSER_DIRECTORY_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error("IndexedDB open was blocked"));
  });
}

async function readBrowserDirectory(
  workspaceId: string,
): Promise<BrowserDirectoryHandle | null> {
  try {
    const db = await openBrowserDirectoryDb();
    try {
      const handle = await requestResult(
        db
          .transaction(BROWSER_DIRECTORY_STORE, "readonly")
          .objectStore(BROWSER_DIRECTORY_STORE)
          .get(workspaceId),
      );
      return handle && typeof handle === "object"
        ? (handle as BrowserDirectoryHandle)
        : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

async function storeBrowserDirectory(
  workspaceId: string,
  handle: BrowserDirectoryHandle,
): Promise<void> {
  try {
    const db = await openBrowserDirectoryDb();
    try {
      const transaction = db.transaction(
        BROWSER_DIRECTORY_STORE,
        "readwrite",
      );
      const done = transactionDone(transaction);
      transaction
        .objectStore(BROWSER_DIRECTORY_STORE)
        .put(handle, workspaceId);
      await done;
    } finally {
      db.close();
    }
  } catch {
    // Some browsers do not support structured-cloning directory handles.
    // The in-memory handle still works until the page closes.
  }
}

async function browserPermission(
  handle: BrowserDirectoryHandle,
): Promise<PermissionState> {
  if (typeof handle.queryPermission !== "function") return "granted";
  try {
    return await handle.queryPermission({ mode: "readwrite" });
  } catch {
    return "prompt";
  }
}

async function requestBrowserWritePermission(
  handle: BrowserDirectoryHandle,
): Promise<boolean> {
  if (typeof handle.requestPermission === "function") {
    try {
      return (
        (await handle.requestPermission({ mode: "readwrite" })) === "granted"
      );
    } catch {
      return false;
    }
  }
  return (await browserPermission(handle)) !== "denied";
}

async function loadBrowserDirectoryHandle(
  workspaceId: string,
): Promise<BrowserDirectoryHandle | null> {
  const remembered = browserDirectories.get(workspaceId);
  if (remembered) return remembered;
  const stored = await readBrowserDirectory(workspaceId);
  if (!stored || stored.kind !== "directory") return null;
  if ((await browserPermission(stored)) === "denied") return null;
  browserDirectories.set(workspaceId, stored);
  return stored;
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof DOMException
      ? error.name === "AbortError"
      : typeof error === "object" &&
        error !== null &&
        "name" in error &&
        error.name === "AbortError"
  );
}

function isPermissionError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("name" in error)) return false;
  return error.name === "NotAllowedError" || error.name === "SecurityError";
}

export async function loadObsidianDirectory(
  workspaceId: string,
): Promise<ObsidianDirectoryState> {
  const bridge = readDesktopAPI();
  if (typeof bridge?.getObsidianDirectory === "function") {
    try {
      const value = await bridge.getObsidianDirectory(workspaceId);
      if (!value || typeof value !== "object") {
        return { path: null, basename: null };
      }
      const candidate = value as { path?: unknown; basename?: unknown };
      if (typeof candidate.path !== "string" || !candidate.path) {
        return { path: null, basename: null };
      }
      return {
        path: candidate.path,
        basename:
          typeof candidate.basename === "string" ? candidate.basename : null,
      };
    } catch {
      return { path: null, basename: null };
    }
  }

  try {
    const handle = await loadBrowserDirectoryHandle(workspaceId);
    if (!handle) return { path: null, basename: null };
    return {
      path: handle.name,
      basename: handle.name,
    };
  } catch {
    return { path: null, basename: null };
  }
}

export async function pickObsidianDirectory(
  workspaceId: string,
  defaultPath?: string,
): Promise<PickObsidianDirectoryResult> {
  const bridge = readDesktopAPI();
  if (typeof bridge?.pickObsidianDirectory === "function") {
    try {
      return await bridge.pickObsidianDirectory(workspaceId, defaultPath);
    } catch (error) {
      return {
        ok: false,
        reason: "error",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const picker = browserDirectoryPicker();
  if (!picker) return { ok: false, reason: "unsupported" };
  try {
    const handle = (await picker({
      id: BROWSER_PICKER_ID,
      mode: "readwrite",
    })) as BrowserDirectoryHandle;
    if ((await browserPermission(handle)) === "denied") {
      return { ok: false, reason: "permission_denied" };
    }
    browserDirectories.set(workspaceId, handle);
    await storeBrowserDirectory(workspaceId, handle);
    return { ok: true, path: handle.name, basename: handle.name };
  } catch (error) {
    if (isAbortError(error)) return { ok: false, reason: "cancelled" };
    if (isPermissionError(error)) {
      return { ok: false, reason: "permission_denied" };
    }
    return {
      ok: false,
      reason: "error",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function fetchDocsForExport(ids: readonly string[]): Promise<Doc[]> {
  const results: (Doc | undefined)[] = new Array(ids.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(DOC_FETCH_CONCURRENCY, ids.length) },
    async () => {
      for (;;) {
        const index = next;
        next += 1;
        const id = ids[index];
        if (id === undefined) return;
        results[index] = await api.getDoc(id, { flush: true });
      }
    },
  );
  await Promise.all(workers);
  return results.map((doc, index) => {
    if (!doc) throw new Error(`Missing doc response for ${ids[index]}`);
    return doc;
  });
}

async function loadObsidianSyncPlan() {
  const tree = await api.listDocTree();
  const docs = await fetchDocsForExport(tree.docs.map((doc) => doc.id));
  const contents = new Map(docs.map((doc) => [doc.id, doc.content]));
  return buildObsidianSyncPlan(tree, contents);
}

async function writeBrowserDirectory(
  root: BrowserDirectoryHandle,
  plan: Awaited<ReturnType<typeof loadObsidianSyncPlan>>,
): Promise<void> {
  const directoryFor = async (parts: readonly string[]) => {
    let current: FileSystemDirectoryHandle = root;
    for (const part of parts) {
      current = await current.getDirectoryHandle(part, { create: true });
    }
    return current;
  };

  for (const path of plan.directories) {
    await directoryFor(path.split("/"));
  }
  for (const file of plan.files) {
    const parts = file.path.split("/");
    const filename = parts.pop();
    if (!filename) continue;
    const parent = await directoryFor(parts);
    const handle = await parent.getFileHandle(filename, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(file.content);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => undefined);
      throw error;
    }
  }
}

async function syncKnowledgeBaseToBrowser(
  workspaceId: string,
): Promise<ObsidianSyncResult> {
  // The handle is cached during the dialog's load so requestPermission runs
  // directly from the sync click, while the browser still grants user activation.
  const handle = browserDirectories.get(workspaceId);
  if (!handle) return { ok: false, reason: "no_directory" };
  try {
    if (!(await requestBrowserWritePermission(handle))) {
      return { ok: false, reason: "permission_denied" };
    }
    const plan = await loadObsidianSyncPlan();
    await writeBrowserDirectory(handle, plan);
    return {
      ok: true,
      directory: handle.name,
      fileCount: plan.files.length,
      folderCount: plan.directories.length,
    };
  } catch (error) {
    if (isPermissionError(error)) {
      return { ok: false, reason: "permission_denied" };
    }
    return {
      ok: false,
      reason: "error",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Fetches the current tree and writes it into the workspace's remembered folder. */
export async function syncKnowledgeBaseToObsidian(
  workspaceId: string,
): Promise<ObsidianSyncResult> {
  const bridge = readDesktopAPI();
  if (typeof bridge?.syncObsidian === "function") {
    try {
      const plan = await loadObsidianSyncPlan();
      return await bridge.syncObsidian({
        workspaceId,
        directories: plan.directories,
        files: plan.files,
      });
    } catch (error) {
      return {
        ok: false,
        reason: "error",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  if (browserDirectoryPicker()) {
    return syncKnowledgeBaseToBrowser(workspaceId);
  }
  return { ok: false, reason: "unsupported" };
}
