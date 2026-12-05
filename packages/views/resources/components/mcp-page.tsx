"use client";

import { useT } from "../../i18n";
import { PageHeader } from "../../layout/page-header";
import { McpTab } from "../../settings/components/mcp-tab";

/** A settings-style full-page surface for the workspace MCP server library. */
export function McpPage() {
  const { t } = useT("layout");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader>
        <h1 className="flex min-w-0 items-center gap-2 px-2 text-body font-medium">
          {t(($) => $.nav.resources)}
        </h1>
      </PageHeader>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[56rem] px-4 py-6 sm:px-6 md:px-10 md:py-8">
          <McpTab />
        </div>
      </div>
    </div>
  );
}
