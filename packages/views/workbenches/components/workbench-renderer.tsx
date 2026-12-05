"use client";

import { cn } from "@multica/ui/lib/utils";
import type { Issue, Project } from "@multica/core/types";
import type { WorkbenchDataResponse } from "@multica/core/api/schemas";
import {
  workbenchPageById,
  workbenchPageTitle,
  type WorkbenchLayoutNode,
} from "@multica/core/workbenches";
import { useT } from "../../i18n";

type RendererData = {
  definition: unknown;
  pageId?: string;
  locale: string;
  data?: WorkbenchDataResponse;
};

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

function MetricGrid({ issues, projects }: { issues?: Issue[]; projects?: Project[] }) {
  const metrics = [
    { label: "Tasks", value: issues?.length ?? 0 },
    { label: "Projects", value: projects?.length ?? 0 },
    { label: "Completed", value: (issues ?? []).filter((issue) => issue.status === "done").length },
  ];
  return (
    <div className="grid auto-rows-min grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3">
      {metrics.map((metric) => (
        <Card key={metric.label}>
          <p className="text-caption text-muted-foreground">{metric.label}</p>
          <p className="text-heading-lg font-semibold">{metric.value}</p>
        </Card>
      ))}
    </div>
  );
}

function IssueTable({ issues }: { issues?: Issue[] }) {
  const { t } = useT("workbench");
  return (
    <Card>
      <h3 className="mb-3 text-caption font-medium text-muted-foreground">{t(($) => $.tasks)}</h3>
      <ul className="space-y-1">
        {(issues ?? []).slice(0, 20).map((issue) => (
          <li key={issue.id} className="flex items-center gap-2 rounded px-1 py-1 text-body-sm">
            <span className="text-muted-foreground">{issue.identifier}</span>
            <span className="min-w-0 truncate">{issue.title}</span>
          </li>
        ))}
        {!issues?.length && <li className="text-caption text-muted-foreground">{t(($) => $.no_tasks)}</li>}
      </ul>
    </Card>
  );
}

function IssueBoard({ issues }: { issues?: Issue[] }) {
  const groups = new Map<string, Issue[]>();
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
              <li key={issue.id} className="rounded px-1 py-1 text-body-sm">
                {issue.identifier} · {issue.title}
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

function ProjectList({ projects }: { projects?: Project[] }) {
  const { t } = useT("workbench");
  return (
    <Card>
      <h3 className="mb-3 text-caption font-medium text-muted-foreground">{t(($) => $.projects)}</h3>
      <ul className="space-y-1">
        {(projects ?? []).map((project) => (
          <li key={project.id} className="flex items-center gap-2 rounded px-1 py-1 text-body-sm">
            <span className="min-w-0 truncate">{project.title}</span>
            <span className="text-caption text-muted-foreground">{project.issue_count}</span>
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
  const issues = data.data?.sources.issues?.items as Issue[] | undefined;
  const projects = data.data?.sources.projects?.items as Project[] | undefined;
  const className = cn("min-w-0");
  const style = areaStyle(node.area);
  switch (node.component) {
    case "MetricGrid":
      return <div style={style} className={className}><MetricGrid issues={issues} projects={projects} /></div>;
    case "IssueTable":
      return <div style={style} className={className}><IssueTable issues={issues} /></div>;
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

export function WorkbenchRenderer({ definition, pageId, locale, data }: RendererData) {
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
          <LayoutNode key={node.id} node={node} data={{ definition, pageId: page.id, locale, data }} />
        ))}
      </div>
    </div>
  );
}
