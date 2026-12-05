// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { RAIL_SPACES } from "../paths/spaces";
import { resolveRailOrder, useRailOrderStore } from "./rail-order-store";

describe("resolveRailOrder", () => {
  it("uses the default order until the user reorders", () => {
    expect(resolveRailOrder(null)).toEqual(RAIL_SPACES);
  });

  it("inserts Docs into a saved layout from before Docs existed", () => {
    expect(
      resolveRailOrder(["chat", "inbox", "work", "team", "autopilots"]),
    ).toEqual([
      "workbench",
      "chat",
      "work",
      "team",
      "agentCenter",
      "autopilots",
      "docs",
      "resources",
      "governance",
    ]);
  });

  it("keeps a saved order", () => {
    const saved = [
      "workbench",
      "chat",
      "work",
      "docs",
      "team",
      "agentCenter",
      "autopilots",
      "resources",
      "governance",
    ];
    expect(resolveRailOrder(saved)).toEqual(saved);
  });

  it("drops unknown and repeated ids", () => {
    expect(
      resolveRailOrder([
        "chat",
        "settings",
        3,
        "chat",
        "work",
        "docs",
        "team",
        "autopilots",
      ]),
    ).toEqual([
      "workbench",
      "chat",
      "work",
      "docs",
      "resources",
      "governance",
      "team",
      "agentCenter",
      "autopilots",
    ]);
  });

  it("drops the retired Inbox space from an order saved before it moved into Work", () => {
    expect(
      resolveRailOrder(["chat", "inbox", "work", "docs", "team", "autopilots"]),
    ).toEqual([
      "workbench",
      "chat",
      "work",
      "docs",
      "resources",
      "governance",
      "team",
      "agentCenter",
      "autopilots",
    ]);
  });

  it("puts a space missing from the saved order after its default neighbour", () => {
    expect(resolveRailOrder(["chat", "autopilots", "work"])).toEqual([
      "workbench",
      "chat",
      "team",
      "agentCenter",
      "autopilots",
      "docs",
      "resources",
      "governance",
      "work",
    ]);
    expect(resolveRailOrder(["chat", "team", "autopilots"])).toEqual([
      "workbench",
      "work",
      "chat",
      "team",
      "agentCenter",
      "autopilots",
      "docs",
      "resources",
      "governance",
    ]);
  });
});

describe("useRailOrderStore", () => {
  beforeEach(() => {
    useRailOrderStore.setState({ order: null });
  });

  it("saves a custom order", () => {
    const order = [
      "workbench",
      "chat",
      "work",
      "docs",
      "team",
      "agentCenter",
      "autopilots",
      "resources",
      "governance",
    ] as const;
    useRailOrderStore.getState().setOrder(order);
    expect(useRailOrderStore.getState().order).toEqual(order);
  });

  it("forgets the order once it is back to the default", () => {
    useRailOrderStore
      .getState()
      .setOrder([
      "workbench",
      "team",
      "work",
      "docs",
      "chat",
      "agentCenter",
      "autopilots",
      "resources",
      "governance",
    ]);
    useRailOrderStore.getState().setOrder(RAIL_SPACES);
    expect(useRailOrderStore.getState().order).toBeNull();
  });
});
