"use client";

import { useEffect, useRef, useState } from "react";
import type { WorkbenchComponentSize, WorkbenchLayoutNode } from "@multica/core/workbenches";
import { defaultWorkbenchComponentSize } from "@multica/core/workbenches";
import { GripVertical, RefreshCw, RotateCcw, Settings2 } from "@multica/ui/icons";
import { Button } from "@multica/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@multica/ui/components/ui/dialog";
import { Input } from "@multica/ui/components/ui/input";
import { Switch } from "@multica/ui/components/ui/switch";
import { cn } from "@multica/ui/lib/utils";
import { SegmentedToggle } from "../../common/segmented-toggle";
import { useT } from "../../i18n";
import { WORKBENCH_METRIC_DEFINITIONS } from "./workbench-metric-definitions";

type ModuleDraft = {
  size: Required<WorkbenchComponentSize>;
  props: Record<string, unknown>;
};

type ResizeAxis = "width" | "height" | "both";

function clampSize(size: Required<WorkbenchComponentSize>) {
  return {
    columns: Math.max(1, Math.min(6, size.columns)),
    minHeight: Math.max(190, Math.min(900, size.minHeight)),
  };
}

function ResizeHandles({
  size,
  onPreview,
  onCommit,
}: {
  size: Required<WorkbenchComponentSize>;
  onPreview: (size: Required<WorkbenchComponentSize>) => void;
  onCommit: (size: Required<WorkbenchComponentSize>) => void;
}) {
  const { t } = useT("workbench");
  const start = useRef<{
    x: number;
    y: number;
    size: Required<WorkbenchComponentSize>;
    columnWidth: number;
  } | null>(null);
  const latest = useRef<Required<WorkbenchComponentSize>>(size);

  useEffect(() => {
    if (!start.current) latest.current = size;
  }, [size]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const grid = event.currentTarget.closest<HTMLElement>("[data-workbench-grid]");
    const width = grid?.getBoundingClientRect().width ?? 0;
    start.current = {
      x: event.clientX,
      y: event.clientY,
      size,
      columnWidth: width > 0 ? (width - 5 * 14) / 6 : 160,
    };
    latest.current = size;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (axis: ResizeAxis, event: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const next = clampSize({
      columns: axis === "height"
        ? start.current.size.columns
        : start.current.size.columns + Math.round((event.clientX - start.current.x) / start.current.columnWidth),
      minHeight: axis === "width"
        ? start.current.size.minHeight
        : start.current.size.minHeight + Math.round(event.clientY - start.current.y),
    });
    latest.current = next;
    onPreview(next);
  };

  const finish = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    start.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onCommit(latest.current);
  };

  const handle = (axis: ResizeAxis, className: string, label: string) => (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={axis === "height" ? "horizontal" : "vertical"}
      className={cn(
        "absolute z-10 touch-none opacity-0 transition-opacity group-hover/module:opacity-100 group-focus-within/module:opacity-100",
        className,
      )}
      onPointerDown={onPointerDown}
      onPointerMove={(event) => onPointerMove(axis, event)}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <span
        className={cn(
          "absolute rounded-full bg-border transition-colors",
          axis === "height"
            ? "inset-x-2 top-0.5 h-0.5"
            : axis === "width"
              ? "inset-y-2 right-0.5 w-0.5"
              : "right-1 bottom-1 size-1.5",
        )}
      />
    </div>
  );

  return (
    <>
      {handle("width", "inset-y-10 right-0 w-2 cursor-ew-resize", t(($) => $.resize_width))}
      {handle("height", "inset-x-3 bottom-0 h-2 cursor-ns-resize", t(($) => $.resize_height))}
      {handle("both", "right-0 bottom-0 size-4 cursor-nwse-resize", t(($) => $.resize_component))}
    </>
  );
}

function booleanProp(props: Record<string, unknown>, key: string, fallback: boolean) {
  return typeof props[key] === "boolean" ? props[key] : fallback;
}

function numberProp(props: Record<string, unknown>, key: string, fallback: number) {
  return typeof props[key] === "number" ? props[key] : fallback;
}

function SettingRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3">
      <span className="text-body">{label}</span>
      {children}
    </div>
  );
}

function ModuleSettings({
  node,
  draft,
  onChange,
}: {
  node: WorkbenchLayoutNode;
  draft: ModuleDraft;
  onChange: (next: ModuleDraft) => void;
}) {
  const { t } = useT("workbench");
  const widthOptions = [1, 2, 3, 4, 6];
  const variant = typeof draft.props.variant === "string" ? draft.props.variant : "default";
  const metricKeys = Array.isArray(draft.props.metricKeys)
    ? draft.props.metricKeys.filter((key): key is string => typeof key === "string")
    : [];
  const allMetricKeys = WORKBENCH_METRIC_DEFINITIONS.map((metric) => metric.key);
  const effectiveMetricKeys = metricKeys.length ? metricKeys : allMetricKeys;

  const patchProps = (patch: Record<string, unknown>) =>
    onChange({ ...draft, props: { ...draft.props, ...patch } });

  return (
    <div className="space-y-5">
      <section>
        <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.module_width)}</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {widthOptions.map((columns) => (
            <Button
              key={columns}
              type="button"
              size="xs"
              variant={draft.size.columns === columns ? "brand" : "outline"}
              aria-pressed={draft.size.columns === columns}
              onClick={() => onChange({ ...draft, size: { ...draft.size, columns } })}
            >
              {columns === 6 ? t(($) => $.full_width) : t(($) => $.column_count, { count: columns })}
            </Button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.module_height)}</h3>
        <div className="mt-2 flex items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onChange({
              ...draft,
              size: { ...draft.size, minHeight: Math.max(190, draft.size.minHeight - 40) },
            })}
          >
            {t(($) => $.height_minus)}
          </Button>
          <Input
            type="number"
            min={190}
            max={900}
            step={10}
            value={draft.size.minHeight}
            onChange={(event) => {
              const minHeight = Math.max(190, Math.min(900, Number(event.target.value) || 190));
              onChange({ ...draft, size: { ...draft.size, minHeight } });
            }}
            className="w-28"
            aria-label={t(($) => $.module_height)}
          />
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onChange({
              ...draft,
              size: { ...draft.size, minHeight: Math.min(900, draft.size.minHeight + 40) },
            })}
          >
            {t(($) => $.height_plus)}
          </Button>
        </div>
        <p className="mt-2 text-caption text-muted-foreground">{t(($) => $.module_height_hint)}</p>
      </section>

      {node.component === "MetricGrid" && (
        <section>
          <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.metric_settings)}</h3>
          <div className="mt-2 grid gap-2">
            {WORKBENCH_METRIC_DEFINITIONS.map((metric) => {
              const selected = effectiveMetricKeys.includes(metric.key);
              return (
                <button
                  key={metric.key}
                  type="button"
                  aria-pressed={selected}
                  className={cn(
                    "flex items-center justify-between rounded-md border px-3 py-2 text-left transition-colors",
                    selected ? "border-brand/40 bg-brand/5" : "hover:bg-muted/50",
                  )}
                  onClick={() => {
                    const next = selected
                      ? effectiveMetricKeys.filter((key) => key !== metric.key)
                      : [...effectiveMetricKeys, metric.key];
                    if (!next.length) return;
                    patchProps({ metricKeys: next });
                  }}
                >
                  <span className="text-body">{metric.label}</span>
                  <span className="text-caption text-muted-foreground">{metric.description}</span>
                </button>
              );
            })}
          </div>
          {!metricKeys.length && (
            <p className="mt-2 text-caption text-muted-foreground">{t(($) => $.all_metrics_hint)}</p>
          )}
        </section>
      )}

      {node.component === "SupplyBrief" && (
        <section className="divide-y">
          <SettingRow label={t(($) => $.show_counts)}>
            <Switch
              checked={booleanProp(draft.props, "showCounts", true)}
              onCheckedChange={(checked) => patchProps({ showCounts: checked })}
              aria-label={t(($) => $.show_counts)}
            />
          </SettingRow>
        </section>
      )}

      {node.component === "IssueTable" && (
        <section className="space-y-3">
          <h3 className="text-caption font-medium text-muted-foreground">{t(($) => $.task_view)}</h3>
          <SegmentedToggle
            value={variant === "todo" ? "todo" : "default"}
            options={[
              ["default", t(($) => $.component_issue_table)],
              ["todo", t(($) => $.todo)],
            ]}
            onChange={(next) => patchProps({ variant: next })}
          />
          <div className="divide-y">
            {[
              ["showDescription", t(($) => $.show_description), variant === "todo"],
              ["showPriority", t(($) => $.show_priority), true],
              ["showAssignee", t(($) => $.show_assignee), true],
              ["showDueDate", t(($) => $.show_due_date), true],
            ].map(([key, label, fallback]) => (
              <SettingRow key={key as string} label={label as string}>
                <Switch
                  checked={booleanProp(draft.props, key as string, fallback as boolean)}
                  onCheckedChange={(checked) => patchProps({ [key as string]: checked })}
                  aria-label={label as string}
                />
              </SettingRow>
            ))}
          </div>
        </section>
      )}

      {(node.component === "Watchlist" || node.component === "SupplyExceptionList") && (
        <SettingRow label={t(($) => $.item_limit)}>
          <Input
            type="number"
            min={1}
            max={100}
            value={numberProp(draft.props, "limit", 20)}
            onChange={(event) => {
              const limit = Math.max(1, Math.min(100, Number(event.target.value) || 1));
              patchProps({ limit });
            }}
            className="w-24"
            aria-label={t(($) => $.item_limit)}
          />
        </SettingRow>
      )}
    </div>
  );
}

export function WorkbenchModuleFrame({
  node,
  title,
  count,
  headerControls,
  size,
  dragHandleProps,
  onResizePreview,
  onResizeCommit,
  onRefresh,
  onSave,
  children,
}: {
  node: WorkbenchLayoutNode;
  title: string;
  count?: number;
  headerControls?: React.ReactNode;
  size: Required<WorkbenchComponentSize>;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement> & { draggable?: boolean };
  onResizePreview: (size: Required<WorkbenchComponentSize>) => void;
  onResizeCommit: (size: Required<WorkbenchComponentSize>) => void;
  onRefresh: () => Promise<unknown>;
  onSave: (
    nodeId: string,
    size: Required<WorkbenchComponentSize>,
    props: Record<string, unknown>,
  ) => Promise<void>;
  children: React.ReactNode;
}) {
  const { t } = useT("workbench");
  const defaults = defaultWorkbenchComponentSize(node.component);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<ModuleDraft>({
    size,
    props: { ...node.props },
  });

  useEffect(() => {
    if (!settingsOpen) return;
    setDraft({
      size,
      props: { ...node.props },
    });
  }, [
    defaults.columns,
    defaults.minHeight,
    node.id,
    node.props,
    size.columns,
    size.minHeight,
    settingsOpen,
  ]);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(node.id, draft.size, draft.props);
      setSettingsOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      data-workbench-module={node.id}
      className="group/module relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-background shadow-xs"
      style={{ maxHeight: size.minHeight }}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <div
          {...dragHandleProps}
          aria-label={t(($) => $.drag_component)}
          className="flex size-5 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground opacity-45 hover:bg-muted hover:opacity-100 active:cursor-grabbing"
        >
          <GripVertical aria-hidden="true" className="size-3.5" />
        </div>
        <h3 className="shrink-0 text-label font-semibold">{title}</h3>
        {count !== undefined && count > 0 && (
          <span className="text-caption text-muted-foreground">{count}</span>
        )}
        {headerControls && (
          <div className="ml-2 min-w-0 flex-1 overflow-hidden">{headerControls}</div>
        )}
        <div className={cn("flex items-center gap-0.5", !headerControls && "ml-auto")}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t(($) => $.module_settings)}
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2 aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={refreshing}
            aria-busy={refreshing}
            aria-label={t(($) => $.module_refresh)}
            onClick={() => void refresh()}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn(refreshing && "animate-spin motion-reduce:animate-none")}
            />
          </Button>
        </div>
      </header>
      <div
        data-slot="workbench-module-body"
        className="scrollbar-slim min-h-0 flex-1 overflow-y-auto overscroll-contain p-3"
      >
        {children}
      </div>
      <ResizeHandles size={size} onPreview={onResizePreview} onCommit={onResizeCommit} />

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(($) => $.module_settings_title, { name: title })}</DialogTitle>
          </DialogHeader>
          <ModuleSettings node={node} draft={draft} onChange={setDraft} />
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => setDraft({
                size: defaults,
                props: { ...node.props },
              })}
            >
              <RotateCcw aria-hidden="true" />
              {t(($) => $.reset_module_size)}
            </Button>
            <Button type="button" disabled={saving} aria-busy={saving} onClick={() => void save()}>
              {t(($) => $.save)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
