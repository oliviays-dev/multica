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

export type WorkbenchLayoutNode = {
  id: string;
  component?: WorkbenchComponentName;
  dataSource?: string;
  area?: WorkbenchArea;
  props?: Record<string, unknown>;
  children?: WorkbenchLayoutNode[];
};

export type WorkbenchLayout = {
  type?: string;
  columns?: number;
  gap?: number;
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
