export type {
  AgentTemplate,
  CreateAgentTemplateInput,
  MergeViolation,
  MergedConfig,
  MergeSuggestionResponse,
  TemplateContribution,
  TemplateInheritance,
  UpdateAgentTemplateInput,
  ValidateMergeResponse,
  ValidateMergeWireInput,
} from "./types";
export { SYSTEM_AGENT_TEMPLATE_ROLE_KEYS } from "./types";
export {
  agentTemplateKeys,
  agentTemplateOptions,
  agentInheritanceOptions,
  agentTemplatesOptions,
  createAgentTemplate,
  getAgentTemplate,
  listAgentTemplates,
  updateAgentTemplate,
} from "./queries";
export { useCreateAgentTemplate, useUpdateAgentTemplate } from "./mutations";
export { mergeSuggestions, validateMerge, getAgentInheritance } from "./queries";
