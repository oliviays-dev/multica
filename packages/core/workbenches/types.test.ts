// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  addWorkbenchComponent,
  defaultWorkbenchComponentSize,
  removeWorkbenchComponent,
  setWorkbenchComponentOrder,
  updateWorkbenchComponent,
  type WorkbenchDefinition,
} from "./types";

const definition: WorkbenchDefinition = {
  version: 1,
  entryPageId: "overview",
  pages: [{
    id: "overview",
    layout: {
      children: [
        { id: "brief", component: "SupplyBrief", dataSource: "briefs", area: { column: "1 / 10", row: "1" } },
        { id: "watchlist", component: "Watchlist", dataSource: "briefs", area: { column: "10 / 13", row: "1" } },
        { id: "todos", component: "IssueTable", dataSource: "issues", area: { column: "1 / 13", row: "3" } },
      ],
    },
  }],
  dataSources: [
    { id: "briefs", type: "briefs", scope: "activeScope" },
    { id: "issues", type: "issues", scope: "activeScope" },
  ],
};

describe("workbench component layout", () => {
  it("adds a component in a new full-width row and reuses its data source", () => {
    const next = addWorkbenchComponent(definition, {
      key: "IssueTable",
      data_source_types: ["issues"],
      default_props: { variant: "default" },
    });
    const children = next?.pages?.[0]?.layout.children ?? [];

    expect(children).toHaveLength(4);
    expect(children[3]).toMatchObject({
      component: "IssueTable",
      dataSource: "issues",
      area: { column: "1 / 7", row: "4" },
      size: { columns: 4, minHeight: 440 },
      props: { variant: "default" },
    });
    expect(next?.dataSources).toHaveLength(2);
    expect(definition.pages?.[0]?.layout.children).toHaveLength(3);
  });

  it("removes a component and closes a row left empty", () => {
    const next = removeWorkbenchComponent(definition, "brief");

    expect(next?.pages?.[0]?.layout.children).toEqual([
      expect.objectContaining({
        id: "watchlist",
        area: expect.objectContaining({ row: "1" }),
      }),
      expect.objectContaining({
        id: "todos",
        area: expect.objectContaining({ row: "2" }),
      }),
    ]);
  });

  it("updates a component frame and props without changing the source", () => {
    const next = updateWorkbenchComponent(definition, "todos", {
      size: { columns: 2, minHeight: 320 },
      props: { showDescription: true },
    });

    expect(next?.pages?.[0]?.layout.children?.[2]).toMatchObject({
      size: { columns: 2, minHeight: 320 },
      props: { showDescription: true },
    });
    expect(definition.pages?.[0]?.layout.children?.[2]?.size).toBeUndefined();
    expect(defaultWorkbenchComponentSize("SupplyBrief")).toEqual({
      columns: 6,
      minHeight: 900,
    });
  });

  it("persists a manual component order", () => {
    const next = setWorkbenchComponentOrder(definition, ["todos", "watchlist", "brief"]);
    expect(next?.pages?.[0]?.layout.order).toBe("manual");
    expect(next?.pages?.[0]?.layout.children?.map((node) => node.id)).toEqual([
      "todos",
      "watchlist",
      "brief",
    ]);
  });
});
