import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { WorkbenchDataResponse, WorkbenchDataScope } from "../api/schemas";
import { workbenchKeys } from "./queries";

export function useCreateWorkbench(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      description?: string | null;
      icon?: string | null;
      definition?: unknown;
      activeScope?: WorkbenchDataScope;
    }) => api.createWorkbench({
      title: input.title,
      description: input.description,
      icon: input.icon,
      definition: input.definition,
      active_scope: input.activeScope,
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: workbenchKeys.all(wsId) }),
  });
}

export function useUpdateWorkbench(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: string;
      title?: string;
      description?: string | null;
      icon?: string | null;
      definition?: unknown;
      activeScope?: WorkbenchDataScope;
    }) => api.updateWorkbench(input.id, {
      title: input.title,
      description: input.description,
      icon: input.icon,
      definition: input.definition,
      active_scope: input.activeScope,
    }),
    onSuccess: (workbench) => {
      qc.setQueryData(workbenchKeys.detail(wsId, workbench.id), workbench);
      void qc.invalidateQueries({ queryKey: workbenchKeys.data(wsId, workbench.id) });
    },
    onSettled: (_data, _error, variables) => {
      void qc.invalidateQueries({ queryKey: workbenchKeys.detail(wsId, variables.id) });
      void qc.invalidateQueries({ queryKey: workbenchKeys.list(wsId) });
    },
  });
}

export function useDeleteWorkbench(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteWorkbench(id),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: workbenchKeys.detail(wsId, id) });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: workbenchKeys.all(wsId) });
    },
  });
}

export function useImportWorkbench(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { file: File; title: string; activeScope?: WorkbenchDataScope }) =>
      api.importWorkbench(input.file, input.title, input.activeScope),
    onSuccess: () => qc.invalidateQueries({ queryKey: workbenchKeys.all(wsId) }),
  });
}

export function useRefreshWorkbenchBrief(wsId: string, workbenchId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.refreshWorkbenchBrief(workbenchId),
    onSuccess: (brief) => {
      qc.setQueryData(
        workbenchKeys.data(wsId, workbenchId),
        (old: WorkbenchDataResponse | undefined) =>
          old ? { ...old, sources: { ...old.sources, briefs: brief } } : old,
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: workbenchKeys.data(wsId, workbenchId) }),
  });
}

export function useSetBriefItemRead(wsId: string, workbenchId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, read }: { itemId: string; read: boolean }) =>
      read ? api.markBriefItemRead(itemId) : api.markBriefItemUnread(itemId),
    onSettled: () => qc.invalidateQueries({ queryKey: workbenchKeys.data(wsId, workbenchId) }),
  });
}
