import { execFile } from "node:child_process";
import { BridgeError } from "./errors.js";

export interface SecretReader {
  readPat(): Promise<string>;
}

type KeychainCommand = (service: string, account: string) => Promise<string>;

function runSecurityFind(service: string, account: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "/usr/bin/security",
      ["find-generic-password", "-s", service, "-a", account, "-w"],
      { encoding: "utf8", timeout: 5_000, maxBuffer: 4_096 },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(stdout.trim());
      },
    );
  });
}

export class MacOSKeychainSecretReader implements SecretReader {
  constructor(
    private readonly service: string,
    private readonly account: string,
    private readonly command: KeychainCommand = runSecurityFind,
  ) {}

  async readPat(): Promise<string> {
    if (process.platform !== "darwin") {
      throw new BridgeError("credential_unavailable", "当前 POC 只支持从 macOS Keychain 读取 PAT。");
    }

    let value: string;
    try {
      value = (await this.command(this.service, this.account)).trim();
    } catch {
      throw new BridgeError("credential_unavailable", "无法从 Keychain 读取 HiTeam PAT。");
    }

    if (!value) {
      throw new BridgeError("credential_unavailable", "Keychain 中的 HiTeam PAT 为空。");
    }
    return value;
  }
}

export class MemorySecretReader implements SecretReader {
  constructor(private readonly pat: string) {}

  async readPat(): Promise<string> {
    return this.pat;
  }
}
