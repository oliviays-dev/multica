import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorkbenchLayoutNode } from "@multica/core/workbenches";
import { renderWithI18n } from "../../test/i18n";
import { WorkbenchModuleFrame } from "./workbench-module-frame";

const node: WorkbenchLayoutNode = {
  id: "brief",
  component: "SupplyBrief",
  props: { showCounts: true },
  size: { columns: 6, minHeight: 900 },
};

describe("WorkbenchModuleFrame", () => {
  it("refreshes and saves settings for one module independently", async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderWithI18n(
      <WorkbenchModuleFrame
        node={node}
        title="Daily brief"
        count={7}
        size={{ columns: 6, minHeight: 900 }}
        onResizePreview={vi.fn()}
        onResizeCommit={vi.fn()}
        onRefresh={onRefresh}
        onSave={onSave}
      >
        <div>Module body</div>
      </WorkbenchModuleFrame>,
    );

    const module = document.querySelector('[data-workbench-module="brief"]') as HTMLElement;
    expect(module).toHaveStyle({ maxHeight: "900px" });
    expect(module.querySelector('[data-slot="workbench-module-body"]')).toHaveClass(
      "overflow-y-auto",
    );

    fireEvent.click(screen.getByRole("button", { name: "Refresh module" }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Module settings" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Daily brief settings");
    fireEvent.click(screen.getByRole("button", { name: "2 columns" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Height" }), {
      target: { value: "520" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        "brief",
        { columns: 2, minHeight: 520 },
        { showCounts: true },
      ),
    );
  });
});
