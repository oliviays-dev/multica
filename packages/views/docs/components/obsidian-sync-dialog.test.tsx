import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { I18nProvider } from "@multica/core/i18n/react";
import { ObsidianSyncDialog } from "./obsidian-sync-dialog";
import enDocs from "../../locales/en/docs.json";

const platformMock = vi.hoisted(() => ({
  loadObsidianDirectory: vi.fn(),
  pickObsidianDirectory: vi.fn(),
  syncKnowledgeBaseToObsidian: vi.fn(),
}));
vi.mock("../../platform/obsidian-sync", () => platformMock);
vi.mock("@multica/core/hooks", () => ({
  useWorkspaceId: () => "ws",
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  platformMock.loadObsidianDirectory.mockResolvedValue({
    path: null,
    basename: null,
  });
});

afterEach(cleanup);

function mount(open = true, onOpenChange = vi.fn()) {
  const result = render(
    <I18nProvider locale="en" resources={{ en: { docs: enDocs } }}>
      <ObsidianSyncDialog open={open} onOpenChange={onOpenChange} />
    </I18nProvider>,
  );
  return { ...result, onOpenChange };
}

it("syncs to the remembered folder and reports the document count", async () => {
  platformMock.loadObsidianDirectory.mockResolvedValue({
    path: "/Users/me/Vault",
    basename: "Vault",
  });
  platformMock.syncKnowledgeBaseToObsidian.mockResolvedValue({
    ok: true,
    directory: "/Users/me/Vault",
    fileCount: 2,
    folderCount: 1,
  });
  const { onOpenChange } = mount();

  expect(await screen.findByText("/Users/me/Vault")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Sync" }));

  await waitFor(() =>
    expect(platformMock.syncKnowledgeBaseToObsidian).toHaveBeenCalledWith("ws"),
  );
  expect(toast.success).toHaveBeenCalledWith("Synced 2 docs to Obsidian");
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("lets the user choose a local Obsidian folder before syncing", async () => {
  platformMock.pickObsidianDirectory.mockResolvedValue({
    ok: true,
    path: "/Users/me/Vault",
    basename: "Vault",
  });
  mount();

  const sync = screen.getByRole("button", { name: "Sync" });
  expect(sync.hasAttribute("disabled")).toBe(true);
  const choose = screen.getByRole("button", { name: "Choose folder" });
  await waitFor(() => expect(choose.hasAttribute("disabled")).toBe(false));
  fireEvent.click(choose);

  expect(await screen.findByText("/Users/me/Vault")).toBeTruthy();
  expect(platformMock.pickObsidianDirectory).toHaveBeenCalledWith("ws", undefined);
  expect(screen.getByRole("button", { name: "Change folder" })).toBeTruthy();
  expect(sync.hasAttribute("disabled")).toBe(false);
});

it("keeps the dialog open and explains when the folder is unavailable", async () => {
  platformMock.loadObsidianDirectory.mockResolvedValue({
    path: "/Users/me/Moved",
    basename: "Moved",
  });
  platformMock.syncKnowledgeBaseToObsidian.mockResolvedValue({
    ok: false,
    reason: "invalid_directory",
  });
  const { onOpenChange } = mount();

  expect(await screen.findByText("/Users/me/Moved")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Sync" }));

  expect(
    await screen.findByRole("alert"),
  ).toHaveTextContent("This folder isn't available. Choose another folder.");
  expect(onOpenChange).not.toHaveBeenCalled();
});

it("asks the user to restore browser folder write access", async () => {
  platformMock.loadObsidianDirectory.mockResolvedValue({
    path: "Vault",
    basename: "Vault",
  });
  platformMock.syncKnowledgeBaseToObsidian.mockResolvedValue({
    ok: false,
    reason: "permission_denied",
  });
  mount();

  expect(await screen.findByText("Vault")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Sync" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Allow write access to this folder and try again.",
  );
});
