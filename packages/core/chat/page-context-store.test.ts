import { beforeEach, describe, expect, it } from "vitest";
import {
  selectPageContext,
  selectPageContextRoute,
  usePageContextStore,
} from "./page-context-store";

const CONTEXT = {
  type: "knowledge" as const,
  id: "source-1",
  label: "客户方案",
  description: "个人知识库 · 客户项目",
};

describe("workspace page context store", () => {
  beforeEach(() => {
    usePageContextStore.setState({ byWorkspace: {}, routesByDocument: {} });
  });

  it("publishes the active document and remembers its route after leaving", () => {
    const store = usePageContextStore.getState();
    store.setPageContext("ws-1", "installation:surface", CONTEXT, "/acme/plugins/i/s?document=source-1");

    expect(selectPageContext("ws-1")(usePageContextStore.getState())).toMatchObject(CONTEXT);
    expect(selectPageContextRoute("ws-1", "source-1")(usePageContextStore.getState()))
      .toBe("/acme/plugins/i/s?document=source-1");

    store.clearPageContext("ws-1", "installation:surface");
    expect(selectPageContext("ws-1")(usePageContextStore.getState())).toBeNull();
    expect(selectPageContextRoute("ws-1", "source-1")(usePageContextStore.getState()))
      .toBe("/acme/plugins/i/s?document=source-1");
  });

  it("does not let an old surface cleanup clear a newer surface's context", () => {
    const store = usePageContextStore.getState();
    store.setPageContext("ws-1", "surface-a", CONTEXT, "/route-a");
    store.setPageContext("ws-1", "surface-b", { ...CONTEXT, id: "source-2" }, "/route-b");
    store.clearPageContext("ws-1", "surface-a");

    expect(selectPageContext("ws-1")(usePageContextStore.getState())).toMatchObject({
      ownerId: "surface-b",
      id: "source-2",
    });
  });
});
