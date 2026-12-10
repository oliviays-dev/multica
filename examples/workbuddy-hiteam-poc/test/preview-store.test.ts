import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewStore, type PreviewStoreOptions } from "../src/preview-store.js";
import { testDraft } from "./helpers.js";

const directories: string[] = [];

function testStore(options: Omit<PreviewStoreOptions, "directory"> = {}) {
  const directory = mkdtempSync(join(tmpdir(), "hiteam-preview-store-"));
  directories.push(directory);
  return { directory, store: new PreviewStore({ directory, ...options }) };
}

afterEach(() => {
  while (directories.length) rmSync(directories.pop()!, { recursive: true, force: true });
});

describe("PreviewStore", () => {
  it("expires previews after fifteen minutes", async () => {
    let now = 1_000;
    const { store } = testStore({ now: () => now, createToken: () => "preview-token" });
    const preview = await store.create(testDraft());
    now = preview.expiresAt - 1;
    await expect(store.get(preview.token)).resolves.toMatchObject({ state: "preview" });
    now = preview.expiresAt;
    await expect(store.get(preview.token)).rejects.toThrow("任务预览已失效，请重新生成");
  });

  it("caps retained previews at fifty records", async () => {
    let sequence = 0;
    const { store } = testStore({
      now: () => 1_000,
      createToken: () => `token-${++sequence}`,
    });
    for (let index = 0; index < 55; index += 1) await store.create(testDraft());
    await expect(store.size()).resolves.toBe(50);
    await expect(store.get("token-1")).rejects.toThrow("任务预览已失效");
    await expect(store.get("token-55")).resolves.toMatchObject({ token: "token-55" });
  });

  it("atomically transitions preview to creating", async () => {
    const { store } = testStore({ createToken: () => "token" });
    const preview = await store.create(testDraft());
    await expect(store.beginCreate(preview.token)).resolves.toMatchObject({ kind: "started" });
    await expect(store.beginCreate(preview.token)).rejects.toThrow("请勿重复提交");
  });

  it("persists records with directory 0700 and file 0600 permissions", async () => {
    const { directory, store } = testStore();
    await store.create(testDraft());
    expect(statSync(directory).mode & 0o777).toBe(0o700);
    const records = readdirSync(directory).filter((name) => name.endsWith(".json"));
    expect(records).toHaveLength(1);
    expect(statSync(join(directory, records[0]!)).mode & 0o777).toBe(0o600);
  });
});
