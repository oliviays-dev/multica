import { queryOptions } from "@tanstack/react-query";
import { api } from "../../api";
import type { AgentTemplate, CreateAgentTemplateInput, MergeSuggestionResponse, TemplateInheritance, UpdateAgentTemplateInput, ValidateMergeResponse, ValidateMergeWireInput } from "./types";

export const agentTemplateKeys = {
  all: (wsId: string) => ["workspaces", wsId, "agent-templates"] as const,
  list: (wsId: string, includeInactive: boolean) =>
    [...agentTemplateKeys.all(wsId), includeInactive ? "managed" : "active"] as const,
  detail: (wsId: string, templateId: string) =>
    [...agentTemplateKeys.all(wsId), "detail", templateId] as const,
};

export function agentTemplatesOptions(wsId: string, includeInactive = false) {
  return queryOptions({
    queryKey: agentTemplateKeys.list(wsId, includeInactive),
    queryFn: () => api.listAgentTemplates({ include_inactive: includeInactive }),
    enabled: !!wsId,
  });
}

export const agentInheritanceKey = (agentId: string) =>
  ["agents", agentId, "template-inheritance"] as const;

export function agentInheritanceOptions(agentId: string) {
  return queryOptions({
    queryKey: agentInheritanceKey(agentId),
    queryFn: () => getAgentInheritance(agentId),
    enabled: !!agentId,
    retry: false,
  });
}

export function agentTemplateOptions(wsId: string, templateId: string) {
  return queryOptions({
    queryKey: agentTemplateKeys.detail(wsId, templateId),
    queryFn: () => api.getAgentTemplate(templateId),
    enabled: !!wsId && !!templateId,
    retry: false,
  });
}

export type { UpdateAgentTemplateInput };

export async function listAgentTemplates(includeInactive = false): Promise<{
    templates: AgentTemplate[];
    total: number;
    organization_linked?: boolean;
    can_manage: boolean;
  }> {
  return api.listAgentTemplates({ include_inactive: includeInactive });
}

export async function getAgentTemplate(id: string): Promise<AgentTemplate> {
  return api.getAgentTemplate(id);
}

export async function createAgentTemplate(input: CreateAgentTemplateInput): Promise<AgentTemplate> {
  return api.createAgentTemplate(input);
}

export async function updateAgentTemplate(id: string, input: UpdateAgentTemplateInput): Promise<AgentTemplate> {
  return api.updateAgentTemplate(id, input);
}

export async function mergeSuggestions(templateIds: string[]): Promise<MergeSuggestionResponse> {
  return api.mergeAgentTemplateSuggestions(templateIds);
}

export async function validateMerge(input: ValidateMergeWireInput): Promise<ValidateMergeResponse> {
  return api.validateAgentTemplateMerge(input);
}

export async function getAgentInheritance(agentId: string): Promise<{ inheritance: TemplateInheritance[] }> {
  return api.getAgentInheritance(agentId);
}
