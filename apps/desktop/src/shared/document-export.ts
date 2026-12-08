/** Request/result contract for saving a Markdown document from the renderer. */
export interface SaveTextFileRequest {
  /** A renderer-generated Markdown filename; main sanitizes it again. */
  filename: string;
  content: string;
  /** Show the saved file in the OS file manager after writing. */
  reveal?: boolean;
}

export type SaveTextFileResult =
  | { ok: true; path?: string }
  | { ok: false; reason: "cancelled" | "unsupported" | "error"; error?: string };
