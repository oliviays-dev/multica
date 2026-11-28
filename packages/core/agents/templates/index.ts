export type {
  AgentTemplate,
  TemplateContribution,
  MergedConfig,
  MergeSuggestionResponse,
  MergeViolation,
  ValidateMergeResponse,
  TemplateInheritance,
} from "./types";
export { listAgentTemplates, getAgentTemplate, mergeSuggestions, validateMerge, getAgentInheritance } from "./queries";
