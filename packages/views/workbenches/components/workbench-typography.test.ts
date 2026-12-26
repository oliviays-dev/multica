// @vitest-environment node

import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const componentDir = __dirname;
const componentFiles = readdirSync(componentDir).filter(
  (name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"),
);

describe("workbench typography", () => {
  it("uses the shared role-named type scale", () => {
    for (const file of componentFiles) {
      const source = readFileSync(resolve(componentDir, file), "utf8");
      expect(source, file).not.toMatch(/\btext-heading-(?:sm|lg)\b/);
      expect(source, file).not.toMatch(/\btext-body-sm\b/);
    }
  });
});
