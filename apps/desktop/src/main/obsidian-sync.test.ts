// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { IpcMainInvokeEvent } from "electron";
import {
  loadObsidianDirectories,
  obsidianPreferencesPath,
  saveObsidianDirectories,
  setupObsidianSync,
  writeObsidianSyncFiles,
} from "./obsidian-sync";
import {
  OBSIDIAN_GET_DIRECTORY_CHANNEL,
  OBSIDIAN_PICK_DIRECTORY_CHANNEL,
  OBSIDIAN_SYNC_CHANNEL,
} from "../shared/obsidian-sync";

const mocks = vi.hoisted(() => ({
  handle: vi.fn(),
  showOpenDialog: vi.fn(),
  fromWebContents: vi.fn(),
}));
vi.mock("electron", () => ({
  ipcMain: { handle: mocks.handle },
  dialog: { showOpenDialog: mocks.showOpenDialog },
  BrowserWindow: { fromWebContents: mocks.fromWebContents },
}));

const event = { sender: {} } as IpcMainInvokeEvent;
let root: string;
let outside: string;

function invoke(channel: string, ...args: unknown[]) {
  const call = mocks.handle.mock.calls.findLast(
    ([name]) => name === channel,
  );
  if (!call) throw new Error(`Missing handler: ${channel}`);
  return call[1](event, ...args);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.fromWebContents.mockReturnValue({});
  root = mkdtempSync(join(tmpdir(), "obsidian-root-"));
  outside = mkdtempSync(join(tmpdir(), "obsidian-outside-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe("writeObsidianSyncFiles", () => {
  it("writes nested Markdown, creates empty folders, and leaves other files alone", async () => {
    writeFileSync(join(root, "Keep.md"), "mine");
    await expect(
      writeObsidianSyncFiles(root, {
        directories: ["Work", "Work/Specs", "Empty"],
        files: [
          { path: "Home.md", content: "# Home\n\nWelcome" },
          { path: "Work/Runbook.md", content: "# Runbook\n\nSteps" },
        ],
      }),
    ).resolves.toEqual({
      ok: true,
      directory: root,
      fileCount: 2,
      folderCount: 3,
    });

    expect(readFileSync(join(root, "Keep.md"), "utf8")).toBe("mine");
    expect(readFileSync(join(root, "Home.md"), "utf8")).toBe(
      "# Home\n\nWelcome",
    );
    expect(readFileSync(join(root, "Work", "Runbook.md"), "utf8")).toBe(
      "# Runbook\n\nSteps",
    );
    expect(existsSync(join(root, "Work", "Specs"))).toBe(true);
    expect(existsSync(join(root, "Empty"))).toBe(true);
  });

  it.each([
    ["parent traversal", { directories: ["../escape"], files: [] }],
    ["absolute path", { directories: ["/tmp/escape"], files: [] }],
    ["Windows drive path", { directories: ["C:/escape"], files: [] }],
    ["backslash path", { directories: ["a\\b"], files: [] }],
    ["dot directory", { directories: [".obsidian"], files: [] }],
    ["bad extension", { directories: [], files: [{ path: "note.txt", content: "" }] }],
    [
      "folder and file collision",
      { directories: ["Plan.md"], files: [{ path: "Plan.md", content: "" }] },
    ],
  ])("rejects %s", async (_name, payload) => {
    await expect(writeObsidianSyncFiles(root, payload)).resolves.toMatchObject({
      ok: false,
      reason: "invalid_request",
    });
  });

  it("does not follow a symlinked directory or overwrite a symlinked file", async () => {
    symlinkSync(outside, join(root, "linked"));
    await expect(
      writeObsidianSyncFiles(root, {
        directories: ["linked"],
        files: [{ path: "linked/Escape.md", content: "nope" }],
      }),
    ).resolves.toMatchObject({ ok: false, reason: "invalid_request" });
    expect(existsSync(join(outside, "Escape.md"))).toBe(false);

    writeFileSync(join(outside, "Original.md"), "original");
    symlinkSync(join(outside, "Original.md"), join(root, "Note.md"));
    await expect(
      writeObsidianSyncFiles(root, {
        directories: [],
        files: [{ path: "Note.md", content: "overwritten" }],
      }),
    ).resolves.toMatchObject({ ok: false, reason: "invalid_request" });
    expect(readFileSync(join(outside, "Original.md"), "utf8")).toBe("original");
  });

  it("reports an unavailable destination folder", async () => {
    await expect(
      writeObsidianSyncFiles(join(root, "missing"), {
        directories: [],
        files: [],
      }),
    ).resolves.toMatchObject({ ok: false, reason: "invalid_directory" });
  });
});

describe("Obsidian directory preferences", () => {
  it("round-trips workspace folders and ignores malformed data", async () => {
    const file = obsidianPreferencesPath(root);
    await saveObsidianDirectories(file, { ws: join(root, "Vault") });
    await expect(loadObsidianDirectories(file)).resolves.toEqual({
      ws: join(root, "Vault"),
    });

    writeFileSync(file, "{bad json");
    await expect(loadObsidianDirectories(file)).resolves.toEqual({});
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        directories: { ws: "relative", "../bad": "/tmp", other: root },
      }),
    );
    await expect(loadObsidianDirectories(file)).resolves.toEqual({
      other: root,
    });
  });

  it("uses a native folder picker, remembers the folder, and syncs there", async () => {
    const vault = join(root, "Vault");
    mkdirSync(vault);
    mocks.showOpenDialog.mockResolvedValue({
      canceled: false,
      filePaths: [vault],
    });
    setupObsidianSync(() => null, obsidianPreferencesPath(root));

    await expect(
      invoke(OBSIDIAN_PICK_DIRECTORY_CHANNEL, "ws", join(root, "Old")),
    ).resolves.toEqual({
      ok: true,
      path: vault,
      basename: "Vault",
    });
    expect(mocks.showOpenDialog).toHaveBeenCalledWith(
      {},
      {
        properties: ["openDirectory", "createDirectory"],
        defaultPath: join(root, "Old"),
      },
    );
    await expect(invoke(OBSIDIAN_GET_DIRECTORY_CHANNEL, "ws")).resolves.toEqual({
      path: vault,
      basename: "Vault",
    });
    await expect(
      invoke(OBSIDIAN_SYNC_CHANNEL, {
        workspaceId: "ws",
        directories: ["Work"],
        files: [{ path: "Work/Plan.md", content: "# Plan" }],
      }),
    ).resolves.toEqual({
      ok: true,
      directory: vault,
      fileCount: 1,
      folderCount: 1,
    });
    expect(readFileSync(join(vault, "Work", "Plan.md"), "utf8")).toBe("# Plan");
  });

  it("refuses to sync a workspace with no remembered folder", async () => {
    setupObsidianSync(() => null, obsidianPreferencesPath(root));
    await expect(
      invoke(OBSIDIAN_SYNC_CHANNEL, {
        workspaceId: "unknown",
        directories: [],
        files: [],
      }),
    ).resolves.toEqual({ ok: false, reason: "no_directory" });
  });
});
