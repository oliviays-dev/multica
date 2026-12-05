import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceSlugProvider } from "@multica/core/paths";
import { NavigationProvider, type NavigationAdapter } from "../../navigation";
import { renderWithI18n } from "../../test/i18n";
import { GovernancePanel } from "./governance-panel";

vi.mock("@multica/core/paths", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@multica/core/paths")>();
  return {
    ...actual,
    useWorkspacePaths: () => actual.paths.workspace("acme"),
  };
});

const adapter: NavigationAdapter = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  pathname: "/acme/usage",
  searchParams: new URLSearchParams(),
  hash: "",
  getShareableUrl: (path) => path,
};

describe("GovernancePanel", () => {
  it("shows Analytics as its current nav entry", () => {
    renderWithI18n(
      <WorkspaceSlugProvider slug="acme">
        <NavigationProvider value={adapter}>
          <GovernancePanel />
        </NavigationProvider>
      </WorkspaceSlugProvider>,
    );

    expect(screen.getByRole("heading", { name: "Governance" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Analytics" })).toHaveAttribute("aria-current", "page");
  });
});
