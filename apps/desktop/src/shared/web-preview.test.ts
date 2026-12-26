import { describe, expect, it } from "vitest";
import {
  isValidWebPreviewUrl,
  normalizeWebPreviewBounds,
} from "./web-preview";

describe("desktop web preview request validation", () => {
  it("accepts only credential-free HTTP(S) URLs", () => {
    expect(isValidWebPreviewUrl("https://gist.github.com/example")).toBe(true);
    expect(isValidWebPreviewUrl("http://example.com/article")).toBe(true);
    expect(isValidWebPreviewUrl("javascript:alert(1)")).toBe(false);
    expect(isValidWebPreviewUrl("file:///etc/passwd")).toBe(false);
    expect(isValidWebPreviewUrl("https://user:pass@example.com")).toBe(false);
  });

  it("normalizes finite preview rectangles and rejects malformed bounds", () => {
    expect(normalizeWebPreviewBounds({ x: 10.4, y: 20.6, width: 300.2, height: 400.8 }))
      .toEqual({ x: 10, y: 21, width: 300, height: 401 });
    expect(normalizeWebPreviewBounds({ x: 0, y: 0, width: 0, height: 100 })).toBeNull();
    expect(normalizeWebPreviewBounds({ x: 0, y: 0, width: Number.NaN, height: 100 })).toBeNull();
  });
});
