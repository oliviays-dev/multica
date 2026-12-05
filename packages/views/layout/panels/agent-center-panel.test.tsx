// @vitest-environment jsdom

import { cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "../../test/i18n";
import { AgentCenterPanel } from "./agent-center-panel";

const nav = vi.hoisted(() => ({ pathname: "/acme/runtimes" }));

vi.mock("@multica/core/paths", () => ({
  useWorkspacePaths: () => ({
    runtimes: () => "/acme/runtimes",
    agentTemplates: () => "/acme/agent-templates",
  }),
}));
vi.mock("../../navigation", () => ({
  useNavigation: () => ({ pathname: nav.pathname, searchParams: new URLSearchParams() }),
  AppLink: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href} aria-current={href === `/acme/${nav.pathname.split("/")[2]}` ? "page" : undefined}>
      {children}
    </a>
  ),
}));

beforeEach(() => { nav.pathname = "/acme/runtimes"; });
afterEach(cleanup);

describe("AgentCenterPanel", () => {
  it("shows the two agent-platform destinations and keeps runtime detail as home", () => {
    renderWithI18n(<AgentCenterPanel />);
    expect(screen.getByRole("link", { name: "Runtimes" })).toHaveAttribute("href", "/acme/runtimes");
    expect(screen.getByRole("link", { name: "Agent templates" })).toHaveAttribute(
      "href",
      "/acme/agent-templates",
    );
    expect(screen.queryByRole("link", { name: "Agents" })).not.toBeInTheDocument();
  });

  it("localizes the simplified template label", () => {
    renderWithI18n(<AgentCenterPanel />, { locale: "zh-Hans" });
    expect(screen.getByRole("heading", { name: "智能体" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "智能体模版" })).toHaveAttribute(
      "href",
      "/acme/agent-templates",
    );
  });
});
