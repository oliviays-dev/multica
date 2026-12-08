"use client";

import { cn } from "@multica/ui/lib/utils";
import { issueRouteRef, useWorkspacePaths } from "@multica/core/paths";
import type { WorkbenchDataResponse } from "@multica/core/api/schemas";
import {
  workbenchPageById,
  workbenchPageTitle,
  type WorkbenchLayoutNode,
} from "@multica/core/workbenches";
import { AppLink } from "../../navigation";
import { useT } from "../../i18n";
import {
  IssueTable,
  MetricGrid,
  SupplyBrief,
  SupplyExceptionList,
  Watchlist,
} from "./supply-workbench-components";

type RendererData = {
  definition: unknown;
  workbenchId?: string;
  pageId?: string;
  locale: string;
  data?: WorkbenchDataResponse;
};

type WorkbenchIssue = NonNullable<WorkbenchDataResponse["sources"]["issues"]>["items"][number];
type WorkbenchProject = NonNullable<WorkbenchDataResponse["sources"]["projects"]>["items"][number];

function areaStyle(area?: { column?: string; row?: string }): React.CSSProperties {
  return { gridColumn: area?.column, gridRow: area?.row };
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border bg-background p-4", className)}>
      {children}
    </section>
  );
}

function IssueBoard({ issues }: { issues?: WorkbenchIssue[] }) {
  const groups = new Map<string, WorkbenchIssue[]>();
  for (const issue of issues ?? []) {
    const key = issue.status || "unknown";
    groups.set(key, [...(groups.get(key) ?? []), issue]);
  }
  return (
    <div className="grid auto-rows-min grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
      {[...groups.entries()].map(([status, items]) => (
        <Card key={status}>
          <h3 className="mb-2 text-caption font-medium text-muted-foreground">{status}</h3>
          <ul className="space-y-1">
            {items.map((issue) => (
              <li key={issue.id}>
                <IssueBoardLink issue={issue} />
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function IssueBoardLink({ issue }: { issue: WorkbenchIssue }) {
  const p = useWorkspacePaths();
  return (
    <AppLink
      href={p.issueDetail(issueRouteRef(issue))}
      className="block min-w-0 rounded px-1 py-1 text-body-sm transition-colors hover:bg-muted"
    >
      <span className="text-muted-foreground">{issue.identifier}</span>
      {" · "}
      <span>{issue.title}</span>
    </AppLink>
  );
}

function ProjectList({ projects }: { projects?: WorkbenchProject[] }) {
  const { t } = useT("workbench");
  const p = useWorkspacePaths();
  return (
    <Card>
      <h3 className="mb-3 text-caption font-medium text-muted-foreground">{t(($) => $.projects)}</h3>
      <ul className="space-y-1">
        {(projects ?? []).map((project) => (
          <li key={project.id}>
            <AppLink
              href={p.projectDetail(project.id)}
              className="flex w-full min-w-0 items-center justify-start gap-2 rounded px-1 py-1 text-body-sm transition-colors hover:bg-muted"
            >
              <span className="min-w-0 truncate">{project.title}</span>
              <span className="shrink-0 text-caption text-muted-foreground">{project.issue_count}</span>
            </AppLink>
          </li>
        ))}
        {!projects?.length && <li className="text-caption text-muted-foreground">{t(($) => $.no_projects)}</li>}
      </ul>
    </Card>
  );
}

function Unsupported({ name }: { name?: string }) {
  const { t } = useT("workbench");
  return (
    <Card className="border-dashed">
      <p className="text-caption text-muted-foreground">{name ? `${name} ` : ""}{t(($) => $.unsupported)}</p>
    </Card>
  );
}

function LayoutNode({ node, data }: { node: WorkbenchLayoutNode; data: RendererData }) {
  const issues = data.data?.sources.issues?.items ?? [];
  const projects = data.data?.sources.projects?.items ?? [];
  const brief = data.data?.sources.briefs;
  const metrics = data.data?.sources.metrics;
  const workbenchId = data.workbenchId ?? brief?.run.workbench_id ?? "";
  const className = cn("min-w-0");
  const style = areaStyle(node.area);
  switch (node.component) {
    case "MetricGrid":
      return <div style={style} className={className}><MetricGrid metrics={metrics} props={node.props} /></div>;
    case "IssueTable":
      return (
        <div style={style} className={className}>
          <IssueTable
            issues={issues}
            workbenchId={workbenchId}
            props={node.props}
          />
        </div>
      );
    case "SupplyBrief":
      return (
        <div style={style} className={className}>
          <SupplyBrief brief={brief} projects={projects} issues={issues} props={node.props} />
        </div>
      );
    case "Watchlist":
      return (
        <div style={style} className={className}>
          <Watchlist brief={brief} projects={projects} issues={issues} props={node.props} />
        </div>
      );
    case "SupplyExceptionList":
      return (
        <div style={style} className={className}>
          <SupplyExceptionList brief={brief} issues={issues} props={node.props} />
        </div>
      );
    case "IssueBoard":
      return <div style={style} className={className}><IssueBoard issues={issues} /></div>;
    case "ProjectList":
    case "ProjectProgress":
      return <div style={style} className={className}><ProjectList projects={projects} /></div>;
    default:
      return (
        <div style={style} className={className}>
          <Unsupported name={node.component} />
        </div>
      );
  }
}

export function WorkbenchRenderer({ definition, pageId, locale, workbenchId, data }: RendererData) {
  const { t } = useT("workbench");
  const page = workbenchPageById(definition, pageId);
  if (!page) {
    return <div className="p-6 text-caption text-muted-foreground">{t(($) => $.no_pages)}</div>;
  }
  return (
    <div className="space-y-4">
      <h2 className="text-heading-sm font-medium">{workbenchPageTitle(page, locale)}</h2>
      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(12, minmax(0, 1fr))" }}>
        {(page.layout.children ?? []).map((node) => (
          <LayoutNode key={node.id} node={node} data={{ definition, pageId: page.id, locale, workbenchId, data }} />
        ))}
      </div>
    </div>
  );
}
