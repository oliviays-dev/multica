import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { BridgeError, type PublicToolError } from "./errors.js";
import type { IssueWire } from "./schemas.js";
import type { PreviewRecord, TaskDraft } from "./types.js";

const PREVIEW_TTL_MS = 15 * 60 * 1_000;
const MAX_PREVIEWS = 50;
const LOCK_WAIT_MS = 2_000;
const STALE_LOCK_MS = 30_000;
const LOCK_FILE = ".lock";
const STATES = new Set(["preview", "creating", "created", "failed", "uncertain"]);

export interface PreviewStoreOptions {
  directory: string;
  now?: () => number;
  createToken?: () => string;
}

export class PreviewStore {
  private readonly directory: string;
  private readonly now: () => number;
  private readonly createToken: () => string;

  constructor(options: PreviewStoreOptions) {
    this.directory = options.directory;
    this.now = options.now ?? Date.now;
    this.createToken = options.createToken ?? (() => randomBytes(32).toString("base64url"));
  }

  async size(): Promise<number> {
    return this.withLock(async () => (await this.listRecordsUnlocked()).length);
  }

  async create(draft: TaskDraft): Promise<PreviewRecord> {
    return this.withLock(async () => {
      const records = await this.listRecordsUnlocked();
      while (records.length >= MAX_PREVIEWS) {
        const oldest = records.shift();
        if (!oldest) break;
        await this.removeUnlocked(oldest.token);
      }

      const existing = new Set(records.map((record) => record.token));
      let token = this.createToken();
      while (existing.has(token)) token = this.createToken();
      const createdAt = this.now();
      const record: PreviewRecord = {
        token,
        createdAt,
        expiresAt: createdAt + PREVIEW_TTL_MS,
        draft,
        state: "preview",
      };
      await this.writeUnlocked(record);
      return record;
    });
  }

  async get(token: string): Promise<PreviewRecord> {
    return this.withLock(() => this.readUnlocked(token));
  }

  async beginCreate(
    token: string,
  ): Promise<{ kind: "started" | "already_created"; record: PreviewRecord }> {
    return this.withLock(async () => {
      const record = await this.readUnlocked(token);
      if (record.state === "preview") {
        record.state = "creating";
        await this.writeUnlocked(record);
        return { kind: "started", record };
      }
      if (record.state === "created") {
        return { kind: "already_created", record };
      }
      if (record.state === "creating") {
        throw new BridgeError("preview_already_creating", "任务正在创建，请勿重复提交。");
      }
      if (record.state === "uncertain") {
        throw new BridgeError(
          "create_uncertain",
          "无法确认创建结果，请先在 HiTeam 查看，避免重复创建。",
        );
      }
      throw new BridgeError("create_rejected", "本次预览未能创建任务，请返回对话重新生成预览。");
    });
  }

  async markCreated(token: string, issue: IssueWire, line: string): Promise<PreviewRecord> {
    return this.withLock(async () => {
      const record = await this.readUnlocked(token);
      record.state = "created";
      record.issue = issue;
      record.line = line;
      delete record.error;
      await this.writeUnlocked(record);
      return record;
    });
  }

  async markFailed(token: string, error: PublicToolError): Promise<PreviewRecord> {
    return this.withLock(async () => {
      const record = await this.readUnlocked(token);
      record.state = "failed";
      record.error = error;
      await this.writeUnlocked(record);
      return record;
    });
  }

  async markUncertain(token: string, error: PublicToolError): Promise<PreviewRecord> {
    return this.withLock(async () => {
      const record = await this.readUnlocked(token);
      record.state = "uncertain";
      record.error = error;
      await this.writeUnlocked(record);
      return record;
    });
  }

  private async ensureDirectory(): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await chmod(this.directory, 0o700);
  }

  private async listRecordsUnlocked(): Promise<PreviewRecord[]> {
    const records: PreviewRecord[] = [];
    const entries = await readdir(this.directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const path = join(this.directory, entry.name);
      const record = await this.readRecordFile(path);
      if (!record || record.expiresAt <= this.now()) {
        await rm(path, { force: true });
        continue;
      }
      records.push(record);
    }
    records.sort(
      (left, right) => left.createdAt - right.createdAt || left.token.localeCompare(right.token),
    );
    return records;
  }

  private async readUnlocked(token: string): Promise<PreviewRecord> {
    const record = await this.readRecordFile(this.recordPath(token));
    if (!record || record.token !== token) {
      throw new BridgeError("preview_expired", "任务预览已失效，请重新生成。");
    }
    if (record.expiresAt <= this.now()) {
      await this.removeUnlocked(token);
      throw new BridgeError("preview_expired", "任务预览已失效，请重新生成。");
    }
    return record;
  }

  private async readRecordFile(path: string): Promise<PreviewRecord | null> {
    try {
      const raw = await readFile(path, "utf8");
      const value = JSON.parse(raw) as unknown;
      return isPreviewRecord(value) ? value : null;
    } catch (error) {
      if (isErrorCode(error, "ENOENT") || error instanceof SyntaxError) return null;
      throw storageError(error);
    }
  }

  private async writeUnlocked(record: PreviewRecord): Promise<void> {
    const path = this.recordPath(record.token);
    const temporary = join(this.directory, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(record), {
        encoding: "utf8",
        mode: 0o600,
        flag: "wx",
      });
      await chmod(temporary, 0o600);
      await rename(temporary, path);
      await chmod(path, 0o600);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private async removeUnlocked(token: string): Promise<void> {
    await rm(this.recordPath(token), { force: true });
  }

  private recordPath(token: string): string {
    const digest = createHash("sha256").update(token).digest("hex");
    return join(this.directory, `${digest}.json`);
  }

  private async withLock<T>(operation: () => Promise<T>): Promise<T> {
    await this.ensureDirectory();
    const lockPath = join(this.directory, LOCK_FILE);
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (true) {
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(lockPath, "wx", 0o600);
        await handle.writeFile(String(Date.now()));
        return await operation();
      } catch (error) {
        if (!isErrorCode(error, "EEXIST")) {
          throw storageError(error);
        }
        if (await lockIsStale(lockPath)) {
          await rm(lockPath, { force: true });
          continue;
        }
        if (Date.now() >= deadline) {
          throw new BridgeError("server_error", "任务预览状态暂时不可用，请稍后重试。");
        }
        await delay(25);
      } finally {
        if (handle) {
          await handle.close();
          await rm(lockPath, { force: true });
        }
      }
    }
  }
}

function isPreviewRecord(value: unknown): value is PreviewRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PreviewRecord>;
  return (
    typeof record.token === "string" &&
    record.token.length > 0 &&
    typeof record.createdAt === "number" &&
    Number.isFinite(record.createdAt) &&
    typeof record.expiresAt === "number" &&
    Number.isFinite(record.expiresAt) &&
    typeof record.state === "string" &&
    STATES.has(record.state) &&
    !!record.draft &&
    typeof record.draft === "object"
  );
}

async function lockIsStale(path: string): Promise<boolean> {
  try {
    const info = await stat(path);
    return Date.now() - info.mtimeMs > STALE_LOCK_MS;
  } catch (error) {
    return isErrorCode(error, "ENOENT");
  }
}

function isErrorCode(error: unknown, code: string): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function storageError(error: unknown): BridgeError {
  if (error instanceof BridgeError) return error;
  return new BridgeError("server_error", "任务预览状态暂时不可用，请稍后重试。", {
    cause: error,
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
