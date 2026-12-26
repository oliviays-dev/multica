import type { DocFolder, DocSummary, DocTree } from "../types";
import { documentFileName, markdownDocument } from "./export";

/** A relative path and Markdown body to write under the chosen Obsidian folder. */
export interface ObsidianSyncFile {
  path: string;
  content: string;
}

/** The filesystem-neutral plan for syncing a workspace knowledge base. */
export interface ObsidianSyncPlan {
  directories: string[];
  files: ObsidianSyncFile[];
}

const MAX_FOLDER_NAME_CODE_POINTS = 48;
const MAX_FILE_STEM_CODE_POINTS = 48;
const KNOWLEDGE_BASE_ROOT_TITLE = "知识库";
const INVALID_SEGMENT_CHARS = /[\\/:*?"<>|]/g;
const WINDOWS_RESERVED_NAME =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function truncateCodePoints(value: string, maxLength: number): string {
  const chars = Array.from(value);
  return chars.length <= maxLength ? value : chars.slice(0, maxLength).join("");
}

function printable(value: string): string {
  return Array.from(value)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code > 31 && code !== 127;
    })
    .join("");
}

function pathSegment(
  raw: string,
  fallback: string,
  maxCodePoints: number,
): string {
  let value = truncateCodePoints(printable(raw.trim()), maxCodePoints)
    .replace(INVALID_SEGMENT_CHARS, " ")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .replace(/[. ]+$/g, "")
    .trim();
  if (!value) value = fallback;
  if (WINDOWS_RESERVED_NAME.test(value)) value = `_${value}`;
  return value;
}

function allocateName(
  base: string,
  extension: string,
  used: Set<string>,
  maxStemCodePoints: number,
): string {
  let index = 1;
  for (;;) {
    const suffix = index === 1 ? "" : ` (${index})`;
    const stem =
      truncateCodePoints(
        base,
        Math.max(1, maxStemCodePoints - Array.from(suffix).length),
      ) + suffix;
    const candidate = `${stem}${extension}`;
    const key = candidate.toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      return candidate;
    }
    index += 1;
  }
}

function documentStem(title: string): string {
  return pathSegment(
    documentFileName(title).replace(/\.md$/i, ""),
    "Untitled",
    MAX_FILE_STEM_CODE_POINTS,
  );
}

function isKnownFolder(
  folderId: string | null,
  folderIds: ReadonlySet<string>,
): folderId is string {
  return folderId !== null && folderIds.has(folderId);
}

/**
 * Maps the knowledge base into relative folders and Markdown files.
 *
 * Folder and doc names are sanitized for the local filesystem. Duplicate names
 * in the same directory get a numeric suffix, including collisions between a
 * folder and a Markdown file with the same name. Empty folders are retained.
 *
 * When the tree has one top-level folder named "知识库", it is the knowledge
 * base root rather than content: its children and docs are emitted directly
 * under the selected destination.
 */
export function buildObsidianSyncPlan(
  tree: DocTree,
  contents: ReadonlyMap<string, string>,
): ObsidianSyncPlan {
  const folderIds = new Set(tree.folders.map((folder) => folder.id));
  const childrenByParent = new Map<string | null, DocFolder[]>();
  const docsByFolder = new Map<string | null, DocSummary[]>();

  const normalizedParents = new Map<string, string | null>();
  for (const folder of tree.folders) {
    const parent =
      folder.parentId &&
      folder.parentId !== folder.id &&
      folderIds.has(folder.parentId)
        ? folder.parentId
        : null;
    normalizedParents.set(folder.id, parent);
  }

  const knowledgeBaseRoots = tree.folders.filter(
    (folder) =>
      normalizedParents.get(folder.id) === null &&
      folder.title.trim() === KNOWLEDGE_BASE_ROOT_TITLE,
  );
  const knowledgeBaseRootId =
    knowledgeBaseRoots.length === 1 ? knowledgeBaseRoots[0]!.id : null;

  for (const folder of tree.folders) {
    if (folder.id === knowledgeBaseRootId) continue;
    const parent = normalizedParents.get(folder.id) ?? null;
    const destinationParent =
      parent === knowledgeBaseRootId ? null : parent;
    const siblings = childrenByParent.get(destinationParent) ?? [];
    siblings.push(folder);
    childrenByParent.set(destinationParent, siblings);
  }

  for (const doc of tree.docs) {
    const sourceFolderId = isKnownFolder(doc.folderId, folderIds)
      ? doc.folderId
      : null;
    const folderId =
      sourceFolderId === knowledgeBaseRootId ? null : sourceFolderId;
    const siblings = docsByFolder.get(folderId) ?? [];
    siblings.push(doc);
    docsByFolder.set(folderId, siblings);
  }

  const directories: string[] = [];
  const files: ObsidianSyncFile[] = [];
  const writtenDocs = new Set<string>();

  const writeDocs = (
    folderId: string | null,
    folderPath: string,
    used: Set<string>,
  ) => {
    for (const doc of docsByFolder.get(folderId) ?? []) {
      const content = contents.get(doc.id);
      if (content === undefined) {
        throw new Error(`Missing content for doc ${doc.id}`);
      }
      const filename = allocateName(
        documentStem(doc.title),
        ".md",
        used,
        MAX_FILE_STEM_CODE_POINTS,
      );
      files.push({
        path: folderPath ? `${folderPath}/${filename}` : filename,
        content: markdownDocument(doc.title, content),
      });
      writtenDocs.add(doc.id);
    }
  };

  const visit = (
    parentId: string | null,
    parentPath: string,
    ancestry: ReadonlySet<string>,
  ): Set<string> => {
    const used = new Set<string>();
    const children: {
      folder: DocFolder;
      path: string;
      ancestry: Set<string>;
    }[] = [];

    for (const folder of childrenByParent.get(parentId) ?? []) {
      if (ancestry.has(folder.id)) continue;
      const name = allocateName(
        pathSegment(folder.title, "Untitled folder", MAX_FOLDER_NAME_CODE_POINTS),
        "",
        used,
        MAX_FOLDER_NAME_CODE_POINTS,
      );
      const path = parentPath ? `${parentPath}/${name}` : name;
      directories.push(path);
      children.push({
        folder,
        path,
        ancestry: new Set([...ancestry, folder.id]),
      });
    }

    writeDocs(parentId, parentPath, used);

    for (const child of children) {
      visit(child.folder.id, child.path, child.ancestry);
    }
    return used;
  };

  const rootUsed = visit(null, "", new Set());
  // A malformed cyclic folder tree has no root path. Keep its docs visible at
  // the top level instead of recursing forever or dropping content.
  for (const doc of tree.docs) {
    if (writtenDocs.has(doc.id)) continue;
    const content = contents.get(doc.id);
    if (content === undefined) {
      throw new Error(`Missing content for doc ${doc.id}`);
    }
    const filename = allocateName(
      documentStem(doc.title),
      ".md",
      rootUsed,
      MAX_FILE_STEM_CODE_POINTS,
    );
    files.push({
      path: filename,
      content: markdownDocument(doc.title, content),
    });
  }

  return { directories, files };
}
