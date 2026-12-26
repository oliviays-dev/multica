export const WEB_PREVIEW_SHOW_CHANNEL = "web-preview:show";
export const WEB_PREVIEW_BOUNDS_CHANNEL = "web-preview:set-bounds";
export const WEB_PREVIEW_HIDE_CHANNEL = "web-preview:hide";

export interface WebPreviewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WebPreviewShowRequest {
  url: string;
  bounds: WebPreviewBounds;
}

export function isValidWebPreviewUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 4096) return false;
  try {
    const url = new URL(raw);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function normalizeWebPreviewBounds(raw: unknown): WebPreviewBounds | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  const numbers = [value.x, value.y, value.width, value.height];
  if (numbers.some((part) => typeof part !== "number" || !Number.isFinite(part))) return null;
  const x = Math.round(value.x as number);
  const y = Math.round(value.y as number);
  const width = Math.round(value.width as number);
  const height = Math.round(value.height as number);
  if (width < 1 || height < 1 || width > 10_000 || height > 10_000) return null;
  return { x, y, width, height };
}
