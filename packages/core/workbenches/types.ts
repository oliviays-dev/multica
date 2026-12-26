import type { WorkbenchComponentMetadata } from "../api/schemas";

export type WorkbenchComponentName =
  | "MetricGrid"
  | "IssueTable"
  | "SupplyBrief"
  | "Watchlist"
  | "SupplyExceptionList"
  | "IssueBoard"
  | "ProjectList"
  | "ProjectProgress"
  | "AgentActivity"
  | "Chart"
  | "Markdown"
  | "Image"
  | "Tabs"
  | "Container";

export type WorkbenchArea = {
  column?: string;
  row?: string;
};

export type WorkbenchComponentSize = {
  columns?: number;
  minHeight?: number;
};

export type WorkbenchLayoutNode = {
  id: string;
  component?: WorkbenchComponentName;
  dataSource?: string;
  area?: WorkbenchArea;
  size?: WorkbenchComponentSize;
  props?: Record<string, unknown>;
  children?: WorkbenchLayoutNode[];
};

export type WorkbenchLayout = {
  type?: string;
  columns?: number;
  gap?: number;
  order?: "manual";
  children?: WorkbenchLayoutNode[];
};

export type WorkbenchLocalizedText = Partial<Record<"en" | "zh-Hans" | "zh-Hant", string>>;

export type WorkbenchPage = {
  id: string;
  title?: WorkbenchLocalizedText;
  layout: WorkbenchLayout;
};

export type WorkbenchDataSource = {
  id: string;
  type: "issues" | "projects" | "briefs" | "agentRuns" | "metrics";
  scope: "activeScope";
};

export type WorkbenchDefinition = {
  version?: number;
  entryPageId?: string;
  pages?: WorkbenchPage[];
  dataSources?: WorkbenchDataSource[];
  theme?: Record<string, unknown>;
};

type WorkbenchComponentTemplate = Pick<
  WorkbenchComponentMetadata,
  "key" | "data_source_types"
> & {
  default_props?: Record<string, unknown>;
};

const COMPONENT_SIZE_DEFAULTS: Record<WorkbenchComponentName, Required<WorkbenchComponentSize>> = {
  MetricGrid: { columns: 6, minHeight: 260 },
  SupplyBrief: { columns: 6, minHeight: 900 },
  IssueTable: { columns: 4, minHeight: 440 },
  Watchlist: { columns: 2, minHeight: 440 },
  SupplyExceptionList: { columns: 6, minHeight: 360 },
  IssueBoard: { columns: 6, minHeight: 360 },
  ProjectList: { columns: 6, minHeight: 260 },
  ProjectProgress: { columns: 6, minHeight: 260 },
  AgentActivity: { columns: 6, minHeight: 260 },
  Chart: { columns: 6, minHeight: 260 },
  Markdown: { columns: 6, minHeight: 190 },
  Image: { columns: 6, minHeight: 190 },
  Tabs: { columns: 6, minHeight: 190 },
  Container: { columns: 6, minHeight: 190 },
};

export function defaultWorkbenchComponentSize(component?: string): Required<WorkbenchComponentSize> {
  return COMPONENT_SIZE_DEFAULTS[component as WorkbenchComponentName] ?? {
    columns: 6,
    minHeight: 260,
  };
}

export function workbenchPageTitle(page: WorkbenchPage, locale: string): string {
  const text = page.title;
  if (!text) return page.id;
  const exact = text[locale as keyof typeof text];
  return exact || text.en || page.id;
}

export function workbenchPageById(
  definition: unknown,
  pageId?: string,
): WorkbenchPage | null {
  const pages = (definition as WorkbenchDefinition | null)?.pages ?? [];
  if (!pages.length) return null;
  if (pageId) return pages.find((page) => page.id === pageId) ?? null;
  const entry = (definition as WorkbenchDefinition | null)?.entryPageId;
  return pages.find((page) => page.id === entry) ?? pages[0]!;
}

function cloneWorkbenchDefinition(definition: unknown): WorkbenchDefinition | null {
  if (!definition || typeof definition !== "object") return null;
  return JSON.parse(JSON.stringify(definition)) as WorkbenchDefinition;
}

function layoutChildren(page: WorkbenchPage): WorkbenchLayoutNode[] {
  if (!Array.isArray(page.layout.children)) page.layout.children = [];
  return page.layout.children;
}

function uniqueId(base: string, used: ReadonlySet<string>) {
  if (!used.has(base)) return base;
  let sequence = 2;
  while (used.has(`${base}-${sequence}`)) sequence += 1;
  return `${base}-${sequence}`;
}

function firstGridRow(value: string | undefined): number | null {
  const match = value?.match(/^(\d+)/);
  return match ? Number(match[1]) : null;
}

function nextGridRow(children: WorkbenchLayoutNode[]) {
  const rows = children
    .map((node) => firstGridRow(node.area?.row))
    .filter((row): row is number => row !== null);
  return String((rows.length ? Math.max(...rows) : 0) + 1);
}

/**
 * Adds a registry component to the entry page. The component keeps its
 * registry defaults, reuses a compatible active-scope data source when one
 * exists, and gets its own full-width row at the end of the page.
 */
export function addWorkbenchComponent(
  definition: unknown,
  component: WorkbenchComponentTemplate,
): WorkbenchDefinition | null {
  const next = cloneWorkbenchDefinition(definition);
  if (!next) return null;
  const page = workbenchPageById(next);
  if (!page) return null;

  const children = layoutChildren(page);
  if (children.length >= 100) return null;
  const usedNodeIds = new Set(children.map((node) => node.id));
  const nodeId = uniqueId(component.key.toLowerCase(), usedNodeIds);

  let dataSource: WorkbenchDataSource | undefined;
  const sourceType = component.data_source_types.find((type) => type.trim());
  if (sourceType) {
    const sources = Array.isArray(next.dataSources) ? next.dataSources : (next.dataSources = []);
    dataSource = sources.find(
      (source) => source.type === sourceType && source.scope === "activeScope",
    );
    if (!dataSource) {
      const usedSourceIds = new Set(sources.map((source) => source.id));
      dataSource = {
        id: uniqueId(sourceType, usedSourceIds),
        type: sourceType as WorkbenchDataSource["type"],
        scope: "activeScope",
      };
      sources.push(dataSource);
    }
  }

  children.push({
    id: nodeId,
    component: component.key as WorkbenchComponentName,
    dataSource: dataSource?.id,
    area: { column: "1 / 7", row: nextGridRow(children) },
    size: defaultWorkbenchComponentSize(component.key),
    props: structuredClone(component.default_props ?? {}),
  });
  return next;
}

function compactGridRows(children: WorkbenchLayoutNode[]) {
  const rowStarts = [
    ...new Set(
      children
        .map((node) => firstGridRow(node.area?.row))
        .filter((row): row is number => row !== null),
    ),
  ].sort((a, b) => a - b);
  const compacted = new Map(rowStarts.map((row, index) => [row, index + 1]));

  return children.map((node) => {
    const row = node.area?.row;
    const match = row?.match(/^(\d+)(\s*\/\s*(\d+))?$/);
    if (!match || !node.area) return node;
    const start = compacted.get(Number(match[1]));
    if (start === undefined) return node;
    const span = match[3] ? Number(match[3]) - Number(match[1]) : 0;
    return {
      ...node,
      area: {
        ...node.area,
        row: span > 0 ? `${start} / ${start + span}` : String(start),
      },
    };
  });
}

/** Removes one top-level component and closes any empty row it leaves behind. */
export function removeWorkbenchComponent(
  definition: unknown,
  nodeId: string,
): WorkbenchDefinition | null {
  const next = cloneWorkbenchDefinition(definition);
  if (!next) return null;
  const page = workbenchPageById(next);
  if (!page) return null;
  const children = layoutChildren(page).filter((node) => node.id !== nodeId);
  if (children.length === layoutChildren(page).length) return null;
  page.layout.children = compactGridRows(children);
  return next;
}

/** Updates one component's frame or validated component props in its page. */
export function updateWorkbenchComponent(
  definition: unknown,
  nodeId: string,
  patch: {
    size?: WorkbenchComponentSize;
    props?: Record<string, unknown>;
  },
): WorkbenchDefinition | null {
  const next = cloneWorkbenchDefinition(definition);
  if (!next) return null;
  const page = workbenchPageById(next);
  if (!page) return null;
  const node = layoutChildren(page).find((entry) => entry.id === nodeId);
  if (!node) return null;
  if (patch.size) node.size = { ...node.size, ...patch.size };
  if (patch.props) node.props = { ...node.props, ...patch.props };
  return next;
}

/** Persists a drag-reordered page and switches the page to manual ordering. */
export function setWorkbenchComponentOrder(
  definition: unknown,
  orderedIds: string[],
): WorkbenchDefinition | null {
  const next = cloneWorkbenchDefinition(definition);
  if (!next) return null;
  const page = workbenchPageById(next);
  if (!page) return null;
  const byId = new Map(layoutChildren(page).map((node) => [node.id, node]));
  const ordered = orderedIds.flatMap((id) => {
    const node = byId.get(id);
    if (!node) return [];
    byId.delete(id);
    return [node];
  });
  page.layout.children = [...ordered, ...byId.values()];
  page.layout.order = "manual";
  return next;
}
