"use client";

import { useQuery } from "@tanstack/react-query";
import { Bot, Plus } from "@multica/ui/icons";
import { buttonVariants } from "@multica/ui/components/ui/button";
import { agentTemplatesOptions } from "@multica/core/agents/templates";
import { useWorkspaceId } from "@multica/core/hooks";
import { useWorkspacePaths } from "@multica/core/paths";
import { PageHeader, PAGE_GUTTER, PAGE_RAIL, PAGE_TOOLBAR } from "../../layout/page-header";
import { AppLink } from "../../navigation";
import { useT } from "../../i18n";

export function AgentTemplatesPage() {
  const { t } = useT("agent-templates");
  const wsId = useWorkspaceId();
  const p = useWorkspacePaths();
  const { data, isLoading, isError } = useQuery(
    agentTemplatesOptions(wsId),
  );
  const templates = data?.templates ?? [];
  const organizationLinked = data?.organization_linked === true;
  const canManage = data?.can_manage === true;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader>
        <h1 className="min-w-0 truncate px-2 text-label font-medium">
          {t(($) => $.nav_agent_templates)}
        </h1>
      </PageHeader>
      <div className={`${PAGE_TOOLBAR} border-b`}>
        <span className="text-caption text-muted-foreground">
          {templates.length ? t(($) => $.count, { count: templates.length }) : ""}
        </span>
        <div className="flex flex-1 items-center justify-end gap-3">
          {!canManage && (
            <span className="text-caption text-muted-foreground">
              {t(organizationLinked ? ($) => $.managed_by_org : ($) => $.organization_required)}
            </span>
          )}
          <AppLink
            href={p.agentTemplateNew()}
            className={buttonVariants({ variant: "default", size: "sm" })}
          >
            <Plus aria-hidden className="size-4" />
            {t(($) => $.new_template)}
          </AppLink>
        </div>
      </div>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className={`${PAGE_RAIL} ${PAGE_GUTTER} py-5`}>
          {isLoading ? (
            <p className="text-label text-muted-foreground">{t(($) => $.loading)}</p>
          ) : isError ? (
            <p className="text-label text-destructive">{t(($) => $.load_failed)}</p>
          ) : templates.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <Bot aria-hidden className="mx-auto size-6 text-muted-foreground" />
              <p className="mt-3 text-label text-muted-foreground">{t(($) => $.empty)}</p>
            </div>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {templates.map((template) => (
                <li key={template.id}>
                  <AppLink
                    href={p.agentTemplateDetail(template.id)}
                    className="block rounded-xl border p-4 transition-colors hover:bg-muted"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-label font-medium">{template.name}</span>
                      <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-caption">
                        {t(($) => $.statuses[template.status as keyof typeof $.statuses] ?? template.status)}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-caption text-muted-foreground">
                      {template.role_key}
                    </p>
                    {template.description ? (
                      <p className="mt-2 line-clamp-2 text-caption text-muted-foreground">
                        {template.description}
                      </p>
                    ) : null}
                  </AppLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
}
