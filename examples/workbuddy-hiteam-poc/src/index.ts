import { readFile } from "node:fs/promises";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { HiTeamClient } from "./hiteam-client.js";
import { MacOSKeychainSecretReader } from "./keychain.js";
import { PreviewStore } from "./preview-store.js";
import { HiTeamBridgeService } from "./service.js";
import { createHiteamServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const secrets = new MacOSKeychainSecretReader(config.keychainService, config.workspaceId);
  const client = new HiTeamClient(config, secrets);
  const previews = new PreviewStore({ directory: config.previewStorePath });
  const service = new HiTeamBridgeService(config, client, previews);
  const cardHtml = await readFile(new URL("./task-card.html", import.meta.url), "utf8");
  const server = createHiteamServer(service, cardHtml);
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  process.stderr.write(`hiteam-workbuddy-poc: ${message}\n`);
  process.exitCode = 1;
});
