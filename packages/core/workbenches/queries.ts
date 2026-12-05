import { queryOptions } from "@tanstack/react-query";
import { api } from "../api";

export const workbenchKeys = {
  all: (wsId: string) => ["workbenches", wsId] as const,
  list: (wsId: string) => [...workbenchKeys.all(wsId), "list"] as const,
  detail: (wsId: string, id: string) =>
    [...workbenchKeys.all(wsId), "detail", id] as const,
  data: (wsId: string, id: string) => [...workbenchKeys.detail(wsId, id), "data"] as const,
};

export function workbenchListOptions(wsId: string) {
  return queryOptions({
    queryKey: workbenchKeys.list(wsId),
    queryFn: () => api.listWorkbenches(),
    select: (data) => data.workbenches,
    enabled: !!wsId,
  });
}

export function workbenchDetailOptions(wsId: string, id: string) {
  return queryOptions({
    queryKey: workbenchKeys.detail(wsId, id),
    queryFn: () => api.getWorkbench(id),
    enabled: !!wsId && !!id,
  });
}

export function workbenchDataOptions(wsId: string, id: string) {
  return queryOptions({
    queryKey: workbenchKeys.data(wsId, id),
    queryFn: () => api.getWorkbenchData(id, ["issues", "projects"]),
    enabled: !!wsId && !!id,
  });
}
