import { describe, expect, it } from "vitest";
import { MacOSKeychainSecretReader } from "../src/keychain.js";
import { TEST_PAT, TEST_WORKSPACE_ID } from "./helpers.js";

describe("MacOSKeychainSecretReader", () => {
  it("replaces command failures with a safe public error", async () => {
    const reader = new MacOSKeychainSecretReader(
      "hiteam-workbuddy-poc",
      TEST_WORKSPACE_ID,
      async () => {
        throw new Error(`Authorization: Bearer ${TEST_PAT}`);
      },
    );
    await expect(reader.readPat()).rejects.toMatchObject({
      code: "credential_unavailable",
      message: "无法从 Keychain 读取 HiTeam PAT。",
    });
  });

  it("rejects empty Keychain values", async () => {
    const reader = new MacOSKeychainSecretReader(
      "hiteam-workbuddy-poc",
      TEST_WORKSPACE_ID,
      async () => "  ",
    );
    await expect(reader.readPat()).rejects.toMatchObject({
      code: "credential_unavailable",
      message: "Keychain 中的 HiTeam PAT 为空。",
    });
  });

  it("returns the Keychain value to the HTTP client only", async () => {
    const reader = new MacOSKeychainSecretReader(
      "hiteam-workbuddy-poc",
      TEST_WORKSPACE_ID,
      async () => TEST_PAT,
    );
    await expect(reader.readPat()).resolves.toBe(TEST_PAT);
  });
});
