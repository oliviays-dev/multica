import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { useCurrentWorkspace } from "../../paths";
import {
  agentTemplateKeys,
  type UpdateAgentTemplateInput,
} from "./queries";
import type { AgentTemplate, CreateAgentTemplateInput } from "./types";

/** Reads the routed workspace without taking another server-state store. */
export function useAgentTemplateWorkspaceId(): string {
  return useCurrentWorkspace()?.id ?? "";
}

function useInvalidateTemplates() {
  const queryClient = useQueryClient();
  const wsId = useAgentTemplateWorkspaceId();
  return () => {
    if (!wsId) return;
    void queryClient.invalidateQueries({ queryKey: agentTemplateKeys.all(wsId) });
  };
}

export function useCreateAgentTemplate() {
  const invalidate = useInvalidateTemplates();
  return useMutation<AgentTemplate, Error, CreateAgentTemplateInput>({
    mutationFn: (input) => api.createAgentTemplate(input),
    onSettled: invalidate,
  });
}

export function useUpdateAgentTemplate() {
  const invalidate = useInvalidateTemplates();
  return useMutation<AgentTemplate, Error, { id: string; input: UpdateAgentTemplateInput }>({
    mutationFn: ({ id, input }) => api.updateAgentTemplate(id, input),
    onSettled: invalidate,
  });
}
