import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { BridgeError } from "../src/errors.js";
import { TEST_WORKSPACE_ID } from "./helpers.js";

const validEnv = {
  HITEAM_API_URL: "http://localhost:8080",
  HITEAM_WEB_URL: "https://hiteam.example.test",
  HITEAM_WORKSPACE_ID: TEST_WORKSPACE_ID,
  HITEAM_WORKSPACE_SLUG: "poc-team",
  HITEAM_PAT_KEYCHAIN_SERVICE: "hiteam-workbuddy-poc",
};

describe("loadConfig", () => {
  it("lists every missing required setting without exposing secrets", () => {
    try {
      loadConfig({});
      throw new Error("expected config failure");
    } catch (error) {
      expect(error).toBeInstanceOf(BridgeError);
      expect((error as BridgeError).code).toBe("config_invalid");
      expect((error as Error).message).toContain("HITEAM_API_URL");
      expect((error as Error).message).toContain("HITEAM_PAT_KEYCHAIN_SERVICE");
    }
  });

  it("rejects unsafe URL schemes and credentials", () => {
    expect(() => loadConfig({ ...validEnv, HITEAM_API_URL: "file:///tmp/api" })).toThrow(
      "只支持 http 或 https",
    );
    expect(() =>
      loadConfig({ ...validEnv, HITEAM_WEB_URL: "https://user:pass@hiteam.example.test" }),
    ).toThrow("不能包含空主机、用户名或密码");
  });

  it("normalizes valid configuration and defaults the timeout", () => {
    const config = loadConfig(validEnv);
    expect(config.apiUrl.toString()).toBe("http://localhost:8080/");
    expect(config.webOrigin).toBe("https://hiteam.example.test");
    expect(config.requestTimeoutMs).toBe(10_000);
    expect(config.previewStorePath).toContain("mcp-servers/hiteam/state/previews");
  });

  it("rejects invalid workspace IDs, slugs, and timeout values", () => {
    expect(() => loadConfig({ ...validEnv, HITEAM_WORKSPACE_ID: "not-a-uuid" })).toThrow(
      "必须是 UUID",
    );
    expect(() => loadConfig({ ...validEnv, HITEAM_WORKSPACE_SLUG: "bad/slug" })).toThrow(
      "不能包含路径分隔符",
    );
    expect(() => loadConfig({ ...validEnv, HITEAM_REQUEST_TIMEOUT_MS: "10" })).toThrow(
      "1000 到 60000",
    );
  });
});
