export interface SaveTextFileRequest {
  filename: string;
  content: string;
  /** The desktop bridge uses this to show the saved file in the file manager. */
  reveal?: boolean;
}

/** Pure helpers for exporting a doc as a standalone Markdown file. */

/** Keep names comfortable and safely below the filesystem 255-byte limit. */
const MAX_FILE_STEM_CODE_POINTS = 48;

function truncateCodePoints(value: string, maxLength: number): string {
  const chars = Array.from(value);
  return chars.length <= maxLength ? value : chars.slice(0, maxLength).join("");
}

/** Turns a doc title into a Markdown filename without path separators or reserved characters. */
export function documentFileName(title: string): string {
  const stem = truncateCodePoints(title.trim(), MAX_FILE_STEM_CODE_POINTS)
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  return `${stem || "Untitled"}.md`;
}

function isTitleHeading(body: string, title: string): boolean {
  const firstLine = body.match(/^#[ \t]+([^\n]*)/);
  if (!firstLine) return false;
  return firstLine[1]?.trim() === title.trim();
}

/**
 * The standalone Markdown representation. The doc's title is separate state,
 * so it becomes the file heading unless the body already opens with that exact
 * heading.
 */
export function markdownDocument(title: string, content: string): string {
  const heading = title.trim();
  if (!heading || isTitleHeading(content, heading)) return content;
  return `# ${heading}\n\n${content}`;
}
