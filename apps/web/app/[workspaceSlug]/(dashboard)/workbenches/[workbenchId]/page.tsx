"use client";

import { use } from "react";
import { WorkbenchDetailPage } from "@multica/views/workbenches";

export default function WorkbenchDetailRoute({
  params,
}: {
  params: Promise<{ workbenchId: string }>;
}) {
  const { workbenchId } = use(params);
  return <WorkbenchDetailPage workbenchId={workbenchId} />;
}
