// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DocFolder, DocSummary, DocTree } from "../types";
import { buildObsidianSyncPlan } from "./obsidian";

function folder(id: string, title: string, parentId: string | null = null): DocFolder {
  return {
    id,
    workspaceId: "ws",
    parentId,
    title,
    createdByType: "member",
    createdById: "me",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

function doc(id: string, title: string, folderId: string | null = null): DocSummary {
  return {
    id,
    workspaceId: "ws",
    folderId,
    title,
    revision: 1,
    versionCount: 1,
    createdByType: "member",
    createdById: "me",
    updatedByType: "member",
    updatedById: "me",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

const contents = (...pairs: [string, string][]) => new Map(pairs);

describe("buildObsidianSyncPlan", () => {
  it("preserves folders and writes Markdown documents under them", () => {
    const tree: DocTree = {
      folders: [
        folder("work", "Work"),
        folder("specs", "Specs", "work"),
        folder("empty", "Empty"),
      ],
      docs: [
        doc("home", "Home"),
        doc("runbook", "Runbook", "work"),
        doc("api", "API", "specs"),
      ],
    };

    expect(
      buildObsidianSyncPlan(
        tree,
        contents(
          ["home", "Welcome"],
          ["runbook", "Steps"],
          ["api", "# API\n\nEndpoints"],
        ),
      ),
    ).toEqual({
      directories: ["Work", "Empty", "Work/Specs"],
      files: [
        { path: "Home.md", content: "# Home\n\nWelcome" },
        { path: "Work/Runbook.md", content: "# Runbook\n\nSteps" },
        { path: "Work/Specs/API.md", content: "# API\n\nEndpoints" },
      ],
    });
  });

  it("keeps duplicate and unsafe names distinct and out of dot directories", () => {
    const tree: DocTree = {
      folders: [
        folder("dot", ".obsidian"),
        folder("plan-folder", "Plan.md"),
        folder("duplicate-a", "Specs"),
        folder("duplicate-b", "Specs"),
      ],
      docs: [
        doc("plan", "Plan"),
        doc("guide-a", "Guide"),
        doc("guide-b", "Guide: Part/2?"),
        doc("nul", "NUL"),
        doc("bad", "..\\bad"),
      ],
    };
    const plan = buildObsidianSyncPlan(
      tree,
      contents(
        ["plan", "Plan body"],
        ["guide-a", "A"],
        ["guide-b", "B"],
        ["nul", "N"],
        ["bad", "Bad"],
      ),
    );

    expect(plan.directories).toEqual([
      "obsidian",
      "Plan.md",
      "Specs",
      "Specs (2)",
    ]);
    expect(plan.files.map((file) => file.path)).toEqual([
      "Plan (2).md",
      "Guide.md",
      "Guide Part 2.md",
      "_NUL.md",
      "bad.md",
    ]);
  });

  it("unwraps a top-level 知识库 folder so its children match the destination root", () => {
    const tree: DocTree = {
      folders: [
        folder("kb", "知识库"),
        folder("projects", "01_项目", "kb"),
        folder("domains", "02_领域", "kb"),
        folder("shared", "03_共享资源", "kb"),
        folder("archive", "04_归档", "kb"),
        folder("duplicates", "99_重复归档", "kb"),
      ],
      docs: [
        doc("overview", "概览", "kb"),
        doc("project-a", "项目 A", "projects"),
      ],
    };

    const plan = buildObsidianSyncPlan(
      tree,
      contents(["overview", "介绍"], ["project-a", "内容"]),
    );
    expect(plan.directories).toEqual([
      "01_项目",
      "02_领域",
      "03_共享资源",
      "04_归档",
      "99_重复归档",
    ]);
    expect(plan.files).toEqual([
      { path: "概览.md", content: "# 概览\n\n介绍" },
      { path: "01_项目/项目 A.md", content: "# 项目 A\n\n内容" },
    ]);
  });

  it("fails before producing a partial plan when a document body is missing", () => {
    const tree: DocTree = {
      folders: [],
      docs: [doc("a", "A"), doc("b", "B")],
    };
    expect(() => buildObsidianSyncPlan(tree, contents(["a", "A"]))).toThrow(
      "Missing content for doc b",
    );
  });

  it("keeps documents in a malformed folder cycle instead of recursing forever", () => {
    const tree: DocTree = {
      folders: [folder("a", "A", "b"), folder("b", "B", "a")],
      docs: [doc("inside", "Inside", "a")],
    };
    expect(
      buildObsidianSyncPlan(tree, contents(["inside", "Body"])),
    ).toEqual({
      directories: [],
      files: [{ path: "Inside.md", content: "# Inside\n\nBody" }],
    });
  });
});
