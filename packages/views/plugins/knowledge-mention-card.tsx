"use client";

import { selectPageContextRoute, usePageContextStore } from "@multica/core/chat";
import { useWorkspaceId } from "@multica/core/hooks";
import { FileText } from "@multica/ui/icons";
import { cn } from "@multica/ui/lib/utils";
import { AppLink } from "../navigation";

/**
 * Semantic reference to a document in a workspace-page plugin (currently the
 * personal knowledge library). The route registry is populated when the plugin
 * publishes its active document, so a sent mention can navigate back during
 * the current app session.
 */
export function KnowledgeMentionCard({
  documentId,
  fallbackLabel,
}: {
  documentId: string;
  fallbackLabel?: string;
}) {
  const wsId = useWorkspaceId();
  const route = usePageContextStore(selectPageContextRoute(wsId, documentId));
  const title = fallbackLabel || "知识库文档";
  const chip = (
    <span className="doc-chip mx-0.5 inline-flex min-w-0 max-w-[min(22rem,100%)] items-center gap-1.5 rounded-md border px-2 py-0.5 text-caption">
      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
      <span className={cn("min-w-0 truncate", route ? "text-foreground" : "text-muted-foreground")}>
        {title}
      </span>
      <span className="shrink-0 text-muted-foreground">知识库</span>
    </span>
  );
  if (!route) return <span title="知识库文档">{chip}</span>;
  return (
    <AppLink href={route} newTabTitle={title} className="doc-mention align-middle">
      {chip}
    </AppLink>
  );
}
