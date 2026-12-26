import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isObsidianSyncAvailable,
  loadObsidianDirectory,
  pickObsidianDirectory,
  syncKnowledgeBaseToObsidian,
} from "./obsidian-sync";

const apiMock = vi.hoisted(() => ({
  listDocTree: vi.fn(),
  getDoc: vi.fn(),
}));
vi.mock("@multica/core/api", () => ({ api: apiMock }));

type DesktopAPI = {
  getObsidianDirectory?: ReturnType<typeof vi.fn>;
  pickObsidianDirectory?: ReturnType<typeof vi.fn>;
  syncObsidian?: ReturnType<typeof vi.fn>;
};

const original = (window as unknown as { desktopAPI?: DesktopAPI }).desktopAPI;
const originalShowDirectoryPicker = Object.getOwnPropertyDescriptor(
  window,
  "showDirectoryPicker",
);

class FakeDirectory {
  readonly kind = "directory" as const;
  readonly directories = new Map<string, FakeDirectory>();
  readonly files = new Map<string, string>();
  readonly queryPermission = vi.fn(
    async (_descriptor?: { mode?: string }): Promise<PermissionState> =>
      "granted",
  );
  readonly requestPermission = vi.fn(
    async (_descriptor?: { mode?: string }): Promise<PermissionState> =>
      "granted",
  );

  constructor(readonly name: string) {}

  async getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemDirectoryHandle> {
    const existing = this.directories.get(name);
    if (existing) return existing.asHandle();
    if (!options?.create || this.files.has(name)) {
      throw new DOMException("Not found", "NotFoundError");
    }
    const child = new FakeDirectory(name);
    this.directories.set(name, child);
    return child.asHandle();
  }

  async getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemFileHandle> {
    if (!options?.create && !this.files.has(name)) {
      throw new DOMException("Not found", "NotFoundError");
    }
    if (this.directories.has(name)) {
      throw new DOMException("Directory exists", "TypeMismatchError");
    }
    return {
      kind: "file" as const,
      name,
      createWritable: async () => {
        let content = "";
        return {
          write: async (data: unknown) => {
            content += String(data);
          },
          close: async () => {
            this.files.set(name, content);
          },
          abort: async () => {},
        } as unknown as FileSystemWritableFileStream;
      },
    } as unknown as FileSystemFileHandle;
  }

  asHandle(): FileSystemDirectoryHandle {
    return this as unknown as FileSystemDirectoryHandle;
  }
}

function setDesktopAPI(api: DesktopAPI | undefined) {
  Object.defineProperty(window, "desktopAPI", { configurable: true, value: api });
}

function setBrowserPicker(
  picker: ReturnType<typeof vi.fn> | undefined,
) {
  Object.defineProperty(window, "showDirectoryPicker", {
    configurable: true,
    writable: true,
    value: picker,
  });
}

function doc(id: string, title: string, folderId: string | null, content: string) {
  return {
    id,
    workspaceId: "ws",
    folderId,
    title,
    content,
    revision: 1,
    versionCount: 1,
    createdByType: "member",
    createdById: "me",
    updatedByType: "member",
    updatedById: "me",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  setBrowserPicker(undefined);
});

afterEach(() => {
  setDesktopAPI(original);
  if (originalShowDirectoryPicker) {
    Object.defineProperty(
      window,
      "showDirectoryPicker",
      originalShowDirectoryPicker,
    );
  } else {
    Reflect.deleteProperty(window, "showDirectoryPicker");
  }
});

describe("desktop Obsidian bridge", () => {
  it("reports availability and delegates remembered-directory calls", async () => {
    setDesktopAPI({});
    expect(isObsidianSyncAvailable()).toBe(false);
    await expect(pickObsidianDirectory("ws")).resolves.toEqual({
      ok: false,
      reason: "unsupported",
    });

    const bridge = {
      getObsidianDirectory: vi.fn().mockResolvedValue({
        path: "/Users/me/Vault",
        basename: "Vault",
      }),
      pickObsidianDirectory: vi.fn().mockResolvedValue({
        ok: true,
        path: "/Users/me/Vault2",
        basename: "Vault2",
      }),
      syncObsidian: vi.fn(),
    };
    setDesktopAPI(bridge);
    expect(isObsidianSyncAvailable()).toBe(true);
    await expect(loadObsidianDirectory("ws")).resolves.toEqual({
      path: "/Users/me/Vault",
      basename: "Vault",
    });
    await expect(pickObsidianDirectory("ws", "/Users/me/Vault")).resolves.toEqual({
      ok: true,
      path: "/Users/me/Vault2",
      basename: "Vault2",
    });
    expect(bridge.pickObsidianDirectory).toHaveBeenCalledWith(
      "ws",
      "/Users/me/Vault",
    );
  });

  it("flushes every doc, builds the folder plan, and sends it to the desktop bridge", async () => {
    const syncObsidian = vi.fn().mockResolvedValue({
      ok: true,
      directory: "/Users/me/Vault",
      fileCount: 2,
      folderCount: 1,
    });
    setDesktopAPI({ syncObsidian });
    apiMock.listDocTree.mockResolvedValue({
      folders: [
        {
          id: "work",
          workspaceId: "ws",
          parentId: null,
          title: "Work",
          createdByType: "member",
          createdById: "me",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
      docs: [
        doc("home", "Home", null, ""),
        doc("runbook", "Runbook", "work", ""),
      ],
    });
    apiMock.getDoc.mockImplementation(async (id: string) =>
      id === "home"
        ? doc("home", "Home", null, "Welcome")
        : doc("runbook", "Runbook", "work", "Steps"),
    );

    await expect(syncKnowledgeBaseToObsidian("ws")).resolves.toEqual({
      ok: true,
      directory: "/Users/me/Vault",
      fileCount: 2,
      folderCount: 1,
    });
    expect(apiMock.getDoc).toHaveBeenCalledWith("home", { flush: true });
    expect(apiMock.getDoc).toHaveBeenCalledWith("runbook", { flush: true });
    expect(syncObsidian).toHaveBeenCalledWith({
      workspaceId: "ws",
      directories: ["Work"],
      files: [
        { path: "Home.md", content: "# Home\n\nWelcome" },
        { path: "Work/Runbook.md", content: "# Runbook\n\nSteps" },
      ],
    });
  });

  it("returns fetch failures without writing any files", async () => {
    const syncObsidian = vi.fn();
    setDesktopAPI({ syncObsidian });
    apiMock.listDocTree.mockResolvedValue({
      folders: [],
      docs: [doc("home", "Home", null, "")],
    });
    apiMock.getDoc.mockRejectedValue(new Error("offline"));

    await expect(syncKnowledgeBaseToObsidian("ws")).resolves.toEqual({
      ok: false,
      reason: "error",
      error: "offline",
    });
    expect(syncObsidian).not.toHaveBeenCalled();
  });

  it("uses the browser directory picker when the desktop bridge is absent", async () => {
    setDesktopAPI(undefined);
    const directory = new FakeDirectory("Vault");
    const picker = vi.fn().mockResolvedValue(directory.asHandle());
    setBrowserPicker(picker);

    expect(isObsidianSyncAvailable()).toBe(true);
    await expect(loadObsidianDirectory("web-pick")).resolves.toEqual({
      path: null,
      basename: null,
    });
    await expect(pickObsidianDirectory("web-pick")).resolves.toEqual({
      ok: true,
      path: "Vault",
      basename: "Vault",
    });
    expect(picker).toHaveBeenCalledWith({
      id: "multica-obsidian",
      mode: "readwrite",
    });
    await expect(loadObsidianDirectory("web-pick")).resolves.toEqual({
      path: "Vault",
      basename: "Vault",
    });
  });

  it("writes the knowledge base through a browser directory handle", async () => {
    setDesktopAPI(undefined);
    const directory = new FakeDirectory("Vault");
    setBrowserPicker(vi.fn().mockResolvedValue(directory.asHandle()));
    await pickObsidianDirectory("web-sync");
    apiMock.listDocTree.mockResolvedValue({
      folders: [
        {
          id: "work",
          workspaceId: "ws",
          parentId: null,
          title: "Work",
          createdByType: "member",
          createdById: "me",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
        {
          id: "specs",
          workspaceId: "ws",
          parentId: "work",
          title: "Specs",
          createdByType: "member",
          createdById: "me",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
        {
          id: "empty",
          workspaceId: "ws",
          parentId: null,
          title: "Empty",
          createdByType: "member",
          createdById: "me",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
      docs: [
        doc("home", "Home", null, ""),
        doc("runbook", "Runbook", "work", ""),
      ],
    });
    apiMock.getDoc.mockImplementation(async (id: string) =>
      id === "home"
        ? doc("home", "Home", null, "Welcome")
        : doc("runbook", "Runbook", "work", "Steps"),
    );

    await expect(syncKnowledgeBaseToObsidian("web-sync")).resolves.toEqual({
      ok: true,
      directory: "Vault",
      fileCount: 2,
      folderCount: 3,
    });
    expect(directory.requestPermission).toHaveBeenCalledWith({
      mode: "readwrite",
    });
    expect(directory.files.get("Home.md")).toBe("# Home\n\nWelcome");
    expect(directory.directories.get("Work")?.files.get("Runbook.md")).toBe(
      "# Runbook\n\nSteps",
    );
    expect(directory.directories.get("Work")?.directories.has("Specs")).toBe(
      true,
    );
    expect(directory.directories.has("Empty")).toBe(true);
  });

  it("asks for browser write access before fetching documents", async () => {
    setDesktopAPI(undefined);
    const directory = new FakeDirectory("Vault");
    directory.requestPermission.mockResolvedValueOnce("denied");
    setBrowserPicker(vi.fn().mockResolvedValue(directory.asHandle()));
    await pickObsidianDirectory("web-denied");

    await expect(
      syncKnowledgeBaseToObsidian("web-denied"),
    ).resolves.toEqual({
      ok: false,
      reason: "permission_denied",
    });
    expect(apiMock.listDocTree).not.toHaveBeenCalled();
  });

  it("preserves browser picker cancellation", async () => {
    setDesktopAPI(undefined);
    setBrowserPicker(
      vi.fn().mockRejectedValue(new DOMException("Aborted", "AbortError")),
    );
    await expect(pickObsidianDirectory("web-cancel")).resolves.toEqual({
      ok: false,
      reason: "cancelled",
    });
  });
});
