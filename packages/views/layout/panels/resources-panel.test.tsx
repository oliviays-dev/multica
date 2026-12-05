// @vitest-environment jsdom

import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "../../test/i18n";
import { ResourcesPanel } from "./resources-panel";

const nav = vi.hoisted(() => ({ pathname: "/acme/skills" }));

vi.mock("@multica/core/paths", () => ({
  useWorkspacePaths: () => ({
    skills: () => "/acme/skills",
    mcp: () => "/acme/mcp",
  }),
}));
vi.mock("../../navigation", () => ({
  useNavigation: () => ({ pathname: nav.pathname, searchParams: new URLSearchParams() }),
  AppLink: ({ href, children, ...props }: { href: string; children: React.ReactNode } & React.ComponentProps<"a">) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

beforeEach(() => { nav.pathname = "/acme/skills"; });
afterEach(cleanup);

describe("ResourcesPanel", () => {
  it("links Skills and MCP as the resource destinations", () => {
    renderWithI18n(<ResourcesPanel />);
    expect(screen.getByRole("link", { name: "Skills" })).toHaveAttribute("href", "/acme/skills");
    expect(screen.getByRole("link", { name: "MCP" })).toHaveAttribute("href", "/acme/mcp");
  });

  it("stays on Skills while a skill detail is open", () => {
    nav.pathname = "/acme/skills/skill-1";
    renderWithI18n(<ResourcesPanel />);
    expect(screen.getByRole("link", { name: "Skills" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "MCP" })).not.toHaveAttribute("aria-current");
  });
});
