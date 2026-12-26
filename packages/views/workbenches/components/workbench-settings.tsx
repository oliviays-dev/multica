"use client";

import { useQuery } from "@tanstack/react-query";
import type { Workbench, WorkbenchComponentMetadata } from "@multica/core/api/schemas";
import { useCurrentWorkspace } from "@multica/core/paths";
import {
  addWorkbenchComponent,
  removeWorkbenchComponent,
  useUpdateWorkbench,
  workbenchComponentsOptions,
  workbenchPageById,
} from "@multica/core/workbenches";
import { Blocks, Settings2 } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@multica/ui/components/ui/sheet";
import { Switch } from "@multica/ui/components/ui/switch";
import { useT } from "../../i18n";

function componentLabel(t: ReturnType<typeof useT<"workbench">>["t"], key: string) {
  switch (key) {
    case "MetricGrid":
      return t(($) => $.component_metric_grid);
    case "IssueTable":
      return t(($) => $.component_issue_table);
    case "SupplyBrief":
      return t(($) => $.component_supply_brief);
    case "Watchlist":
      return t(($) => $.component_watchlist);
    case "SupplyExceptionList":
      return t(($) => $.component_supply_exceptions);
    default:
      return key;
  }
}

export function WorkbenchSettings({ workbench }: { workbench: Workbench }) {
  const { t } = useT("workbench");
  const wsId = useCurrentWorkspace()?.id ?? "";
  const { data: registry, isLoading, isError } = useQuery(workbenchComponentsOptions());
  const update = useUpdateWorkbench(wsId);
  const page = workbenchPageById(workbench.definition);
  const nodes = page?.layout.children ?? [];

  const toggleComponent = (component: WorkbenchComponentMetadata) => {
    const matching = nodes.filter((node) => node.component === component.key);
    if (matching.length) {
      let definition = workbench.definition;
      for (const node of matching) {
        definition = removeWorkbenchComponent(definition, node.id) ?? definition;
      }
      update.mutate({ id: workbench.id, definition });
      return;
    }
    const definition = addWorkbenchComponent(workbench.definition, component);
    if (definition) update.mutate({ id: workbench.id, definition });
  };

  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button variant="outline" size="sm" disabled={!page}>
            <Settings2 aria-hidden="true" />
            {t(($) => $.workbench_settings)}
          </Button>
        }
      />
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader className="pr-14">
          <SheetTitle>{t(($) => $.workbench_settings)}</SheetTitle>
          <SheetDescription>{t(($) => $.workbench_settings_description)}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
          <section className="space-y-2">
            <div>
              <h3 className="text-caption font-medium text-muted-foreground">
                {t(($) => $.page_components)}
              </h3>
              <p className="mt-1 text-caption text-muted-foreground">
                {t(($) => $.page_components_hint)}
              </p>
            </div>
            {isLoading ? (
              <p className="text-caption text-muted-foreground">{t(($) => $.loading_components)}</p>
            ) : isError ? (
              <p className="text-caption text-muted-foreground">{t(($) => $.components_unavailable)}</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {registry?.components.map((component) => {
                  const count = nodes.filter((node) => node.component === component.key).length;
                  const label = componentLabel(t, component.key);
                  return (
                    <div key={component.key} className="flex min-w-0 items-center gap-3 px-3 py-3">
                      <Blocks aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-body">{label}</p>
                        {count > 1 && (
                          <p className="mt-0.5 text-caption text-muted-foreground">
                            {t(($) => $.component_instance_count, { count })}
                          </p>
                        )}
                      </div>
                      <Switch
                        checked={count > 0}
                        disabled={update.isPending}
                        aria-label={t(($) => $.toggle_component, { name: label })}
                        onCheckedChange={() => toggleComponent(component)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
