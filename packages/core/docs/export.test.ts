// @vitest-environment node
import { describe, expect, it } from "vitest";
import { documentFileName, markdownDocument } from "./export";

describe("documentFileName", () => {
  it("removes path and filesystem-unsafe characters", () => {
    expect(documentFileName('  Launch: Plan/Part 2?  ')).toBe("Launch Plan Part 2.md");
    expect(documentFileName("   ")).toBe("Untitled.md");
  });

  it("keeps the name short enough for filesystems", () => {
    expect(documentFileName("x".repeat(120)).length).toBeLessThanOrEqual(51);
  });
});

describe("markdownDocument", () => {
  it("adds the title as the document heading", () => {
    expect(markdownDocument("Plan", "Steps")).toBe("# Plan\n\nSteps");
  });

  it("does not duplicate an identical opening heading", () => {
    expect(markdownDocument("Plan", "# Plan\n\nSteps")).toBe("# Plan\n\nSteps");
  });

  it("keeps a different opening heading and still names the doc", () => {
    expect(markdownDocument("Plan", "# Overview\n\nSteps")).toBe(
      "# Plan\n\n# Overview\n\nSteps",
    );
  });
});
