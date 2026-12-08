import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  localFileManagerKind,
  saveTextFile,
  saveTextFileAndReveal,
} from "./document-export";

type DesktopAPI = {
  appInfo?: { os?: "macos" | "windows" | "linux" | "unknown" };
  saveTextFile?: ReturnType<typeof vi.fn>;
};

const original = (window as unknown as { desktopAPI?: DesktopAPI }).desktopAPI;

function setDesktopAPI(api: DesktopAPI | undefined) {
  Object.defineProperty(window, "desktopAPI", { configurable: true, value: api });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  setDesktopAPI(original);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("document export platform", () => {
  it("downloads a Markdown file when no desktop bridge is available", async () => {
    setDesktopAPI(undefined);
    const createObjectURL = vi.fn(() => "blob:document");
    const revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "remove").mockImplementation(() => {});
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    await expect(saveTextFile({ filename: "Plan.md", content: "# Plan" })).resolves.toEqual({
      ok: true,
    });
    expect(createObjectURL).toHaveBeenCalledWith(new Blob(["# Plan"], { type: "text/markdown" }));
    expect(click).toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:document");
  });

  it("uses the desktop save bridge and marks reveal as its own action", async () => {
    const saveTextFileBridge = vi.fn().mockResolvedValue({ ok: true, path: "/Saved.md" });
    setDesktopAPI({ saveTextFile: saveTextFileBridge });

    const request = { filename: "Plan.md", content: "# Plan" };
    await expect(saveTextFile(request)).resolves.toEqual({ ok: true, path: "/Saved.md" });
    expect(saveTextFileBridge).toHaveBeenCalledWith(request);
    expect(saveTextFileBridge).toHaveBeenLastCalledWith(expect.not.objectContaining({ reveal: true }));

    await expect(saveTextFileAndReveal(request)).resolves.toEqual({ ok: true, path: "/Saved.md" });
    expect(saveTextFileBridge).toHaveBeenLastCalledWith({ ...request, reveal: true });
  });

  it.each([
    ["macos", "finder"],
    ["windows", "explorer"],
    ["linux", "file-manager"],
    ["unknown", null],
  ] as const)("names the file manager for %s", (os, kind) => {
    setDesktopAPI({ appInfo: { os }, saveTextFile: vi.fn() });
    expect(localFileManagerKind()).toBe(kind);
  });

  it("hides reveal when the desktop build predates the bridge", () => {
    setDesktopAPI({ appInfo: { os: "macos" } });
    expect(localFileManagerKind()).toBe(null);
  });
});
