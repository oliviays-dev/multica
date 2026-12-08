// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IpcMainInvokeEvent } from "electron";
import { saveTextFile } from "./document-export";

const mocks = vi.hoisted(() => ({
  getPath: vi.fn(),
  showSaveDialog: vi.fn(),
  fromWebContents: vi.fn(),
  showItemInFolder: vi.fn(),
  writeFile: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { getPath: mocks.getPath },
  BrowserWindow: { fromWebContents: mocks.fromWebContents },
  dialog: { showSaveDialog: mocks.showSaveDialog },
  shell: { showItemInFolder: mocks.showItemInFolder },
}));
vi.mock("fs/promises", () => ({ writeFile: mocks.writeFile }));

const event = { sender: {} } as IpcMainInvokeEvent;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getPath.mockReturnValue("/Downloads");
  mocks.fromWebContents.mockReturnValue({});
  mocks.writeFile.mockResolvedValue(undefined);
});

describe("save text file IPC", () => {
  it("writes the requested Markdown and can reveal it afterwards", async () => {
    mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/Saved/report.md" });
    await expect(
      saveTextFile(event.sender as never, {
        filename: "Plan.md",
        content: "# Plan",
        reveal: true,
      }),
    ).resolves.toEqual({ ok: true, path: "/Saved/report.md" });
    expect(mocks.showSaveDialog).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ defaultPath: "/Downloads/Plan.md" }),
    );
    expect(mocks.writeFile).toHaveBeenCalledWith("/Saved/report.md", Buffer.from("# Plan", "utf8"));
    expect(mocks.showItemInFolder).toHaveBeenCalledWith("/Saved/report.md");
  });

  it("rejects renderer-provided path characters but preserves the document name", async () => {
    mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/Saved/ignored.md" });
    await saveTextFile(event.sender as never, { filename: "../Bad:name?.md", content: "" });
    expect(mocks.showSaveDialog).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ defaultPath: "/Downloads/Bad name.md" }),
    );
  });

  it("reports cancellation and write failures without revealing", async () => {
    mocks.showSaveDialog.mockResolvedValue({ canceled: true, filePath: undefined });
    await expect(saveTextFile(event.sender as never, { filename: "a.md", content: "" }))
      .resolves.toEqual({ ok: false, reason: "cancelled" });

    mocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: "/Saved/a.md" });
    mocks.writeFile.mockRejectedValue(new Error("Disk full"));
    await expect(saveTextFile(event.sender as never, { filename: "a.md", content: "", reveal: true }))
      .resolves.toEqual({ ok: false, reason: "error", error: "Disk full" });
    expect(mocks.showItemInFolder).not.toHaveBeenCalled();
  });
});
