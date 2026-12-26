import {
  BrowserWindow,
  WebContentsView,
  ipcMain,
  type IpcMainInvokeEvent,
} from "electron";
import {
  WEB_PREVIEW_BOUNDS_CHANNEL,
  WEB_PREVIEW_HIDE_CHANNEL,
  WEB_PREVIEW_SHOW_CHANNEL,
  isValidWebPreviewUrl,
  normalizeWebPreviewBounds,
  type WebPreviewBounds,
} from "../shared/web-preview";

interface ManagedWebPreview {
  view: WebContentsView;
  url: string;
}

const previews = new Map<number, ManagedWebPreview>();

function windowForEvent(event: IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

function clampBounds(window: BrowserWindow, bounds: WebPreviewBounds): WebPreviewBounds {
  const content = window.getContentBounds();
  const x = Math.max(0, Math.min(bounds.x, content.width - 1));
  const y = Math.max(0, Math.min(bounds.y, content.height - 1));
  return {
    x,
    y,
    width: Math.max(1, Math.min(bounds.width, content.width - x)),
    height: Math.max(1, Math.min(bounds.height, content.height - y)),
  };
}

function disposePreview(windowId: number): void {
  const managed = previews.get(windowId);
  if (!managed) return;
  previews.delete(windowId);
  const window = BrowserWindow.fromId(windowId);
  try {
    window?.contentView.removeChildView(managed.view);
  } catch {
    // The window may already be tearing down.
  }
  if (!managed.view.webContents.isDestroyed()) managed.view.webContents.close();
}

function showPreview(event: IpcMainInvokeEvent, request: unknown): { native: boolean } {
  const window = windowForEvent(event);
  if (!window || typeof request !== "object" || request === null) return { native: false };
  const candidate = request as { url?: unknown; bounds?: unknown };
  if (!isValidWebPreviewUrl(candidate.url)) return { native: false };
  const bounds = normalizeWebPreviewBounds(candidate.bounds);
  if (!bounds) return { native: false };

  let managed = previews.get(window.id);
  if (!managed) {
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        // No persist: prefix. Every preview gets an in-memory, isolated browser
        // session which is destroyed with the view.
        partition: `web-preview-${window.id}-${Date.now()}`,
      },
    });
    view.setBackgroundColor("#ffffff");
    view.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (isValidWebPreviewUrl(url)) void view.webContents.loadURL(url);
      return { action: "deny" };
    });
    window.contentView.addChildView(view);
    managed = { view, url: candidate.url };
    previews.set(window.id, managed);
    window.once("closed", () => disposePreview(window.id));
  }
  managed.view.setBounds(clampBounds(window, bounds));
  if (managed.url !== candidate.url) {
    managed.url = candidate.url;
    void managed.view.webContents.loadURL(candidate.url);
  }
  return { native: true };
}

function setPreviewBounds(event: IpcMainInvokeEvent, rawBounds: unknown): boolean {
  const window = windowForEvent(event);
  if (!window) return false;
  const managed = previews.get(window.id);
  const bounds = normalizeWebPreviewBounds(rawBounds);
  if (!managed || !bounds) return false;
  managed.view.setBounds(clampBounds(window, bounds));
  return true;
}

export function installWebPreviewHandlers(): void {
  ipcMain.handle(WEB_PREVIEW_SHOW_CHANNEL, showPreview);
  ipcMain.handle(WEB_PREVIEW_BOUNDS_CHANNEL, setPreviewBounds);
  ipcMain.handle(WEB_PREVIEW_HIDE_CHANNEL, (event) => {
    const window = windowForEvent(event);
    if (window) disposePreview(window.id);
  });
}

export function disposeAllWebPreviews(): void {
  for (const windowId of [...previews.keys()]) disposePreview(windowId);
}
