export const OBSIDIAN_GET_DIRECTORY_CHANNEL = "obsidian:get-directory";
export const OBSIDIAN_PICK_DIRECTORY_CHANNEL = "obsidian:pick-directory";
export const OBSIDIAN_SYNC_CHANNEL = "obsidian:sync";

export interface ObsidianDirectory {
  path: string | null;
  basename: string | null;
}

export type PickObsidianDirectoryResult =
  | { ok: true; path: string; basename: string }
  | {
      ok: false;
      reason: "cancelled" | "no_window" | "invalid_request" | "invalid_directory" | "error";
      error?: string;
    };

export interface ObsidianSyncFile {
  path: string;
  content: string;
}

export interface ObsidianSyncRequest {
  workspaceId: string;
  directories: string[];
  files: ObsidianSyncFile[];
}

export type ObsidianSyncResult =
  | {
      ok: true;
      directory: string;
      fileCount: number;
      folderCount: number;
    }
  | {
      ok: false;
      reason:
        | "no_directory"
        | "invalid_directory"
        | "invalid_request"
        | "too_large"
        | "error";
      error?: string;
    };
