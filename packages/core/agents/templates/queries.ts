// @vitest-environment node
import type { AgentTemplate, MergeSuggestionResponse, ValidateMergeResponse, TemplateInheritance, ValidateMergeWireInput } from "./types";
import { getApi } from "../../api/index";

export async function listAgentTemplates(): Promise<{ templates: AgentTemplate[]; total: number }> {
  return getApi().listAgentTemplates();
}

export async function getAgentTemplate(id: string): Promise<AgentTemplate> {
  return getApi().getAgentTemplate(id);
}

export async function mergeSuggestions(templateIds: string[]): Promise<MergeSuggestionResponse> {
  return getApi().mergeAgentTemplateSuggestions(templateIds);
}

export async function validateMerge(input: ValidateMergeWireInput): Promise<ValidateMergeResponse> {
  return getApi().validateAgentTemplateMerge(input);
}

export async function getAgentInheritance(agentId: string): Promise<{ inheritance: TemplateInheritance[] }> {
  return getApi().getAgentInheritance(agentId);
}
