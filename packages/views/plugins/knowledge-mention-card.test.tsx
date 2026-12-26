import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { usePageContextStore } from "@multica/core/chat";
import { NavigationProvider } from "../navigation/context";
import type { NavigationAdapter } from "../navigation/types";

vi.mock("@multica/core/hooks", () => ({ useWorkspaceId: () => "ws-1" }));

import { KnowledgeMentionCard } from "./knowledge-mention-card";

function makeAdapter(): NavigationAdapter {
  return {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    pathname: "/acme/plugins/i/my-knowledge",
    searchParams: new URLSearchParams(),
    hash: "",
    getShareableUrl: (path) => path,
  };
}

describe("KnowledgeMentionCard", () => {
  beforeEach(() => {
    usePageContextStore.setState({ byWorkspace: {}, routesByDocument: {} });
  });

  it("renders a navigable business chip when the document route is known", () => {
    usePageContextStore.getState().setPageContext(
      "ws-1",
      "installation:my-knowledge",
      { type: "knowledge", id: "source-1", label: "客户方案" },
      "/acme/plugins/installation/my-knowledge?document=source-1",
    );
    const { container } = render(
      <NavigationProvider value={makeAdapter()}>
        <KnowledgeMentionCard documentId="source-1" fallbackLabel="客户方案" />
      </NavigationProvider>,
    );
    const anchor = container.querySelector("a");
    expect(anchor).not.toBeNull();
    expect(anchor).toHaveAttribute("href", "/acme/plugins/installation/my-knowledge?document=source-1");
    expect(anchor).toHaveTextContent("客户方案知识库");
  });

  it("keeps a readable semantic chip after a reload without a live route", () => {
    const { container } = render(
      <NavigationProvider value={makeAdapter()}>
        <KnowledgeMentionCard documentId="source-1" fallbackLabel="客户方案" />
      </NavigationProvider>,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(container).toHaveTextContent("客户方案知识库");
  });
});
