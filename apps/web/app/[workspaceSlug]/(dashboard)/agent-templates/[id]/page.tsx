"use client";

import { use } from "react";
import { AgentTemplateEditor } from "@multica/views/agent-templates";

export default function AgentTemplateDetailRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return <AgentTemplateEditor templateId={id} />;
}
