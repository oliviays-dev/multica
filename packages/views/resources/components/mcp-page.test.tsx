// @vitest-environment jsdom

import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@multica/ui/components/ui/sidebar";
import { renderWithI18n } from "../../test/i18n";
import { McpPage } from "./mcp-page";

vi.mock("../../settings/components/mcp-tab", () => ({
  McpTab: () => <div>workspace MCP servers</div>,
}));

afterEach(cleanup);

describe("McpPage", () => {
  it("frames the workspace MCP library under Resources", () => {
    renderWithI18n(
      <SidebarProvider hasExternalTrigger>
        <McpPage />
      </SidebarProvider>,
    );
    expect(screen.getByRole("heading", { name: "Resources" })).toBeInTheDocument();
    expect(screen.getByText("workspace MCP servers")).toBeInTheDocument();
  });
});
