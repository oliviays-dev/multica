// Enterprise agent template types (docs/product-design/agent-template-personal-companion.md).

export interface AgentTemplateList {
  templates: AgentTemplate[];
  total: number;
  organization_linked?: boolean;
  can_manage: boolean;
}

export interface AgentTemplate {
  id: string;
  organization_id: string;
  workspace_categories: string[];
  role_key: string;
  name: string;
  description: string;
  avatar_url?: string | null;
  instructions_core: string;
  behavior_guardrails: string[];
  goals: unknown;
  workflow_steps: unknown;
  allowed_tool_categories: string[];
  denied_tool_categories: string[];
  composio_allowlist: string[];
  allowed_skill_categories: string[];
  default_model: string;
  max_concurrent_tasks: number;
  conversation_starters: Array<{ label: string; prompt: string }>;
  skill_ids: string[];
  permission_scope: "private" | "workspace" | "members";
  member_ids: string[];
  status: "draft" | "active" | "deprecated" | "archived";
  is_system?: boolean;
  version: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TemplateContribution {
  template_id: string;
  template_name: string;
  role_key: string;
  guardrails: string[];
}

export interface MergedConfig {
  instructions_core: string;
  behavior_guardrails: string[];
  goals: unknown;
  workflow_steps: unknown;
  allowed_tool_categories: string[];
  denied_tool_categories: string[];
  composio_allowlist: string[];
  allowed_skill_categories: string[];
}

export interface MergeSuggestionResponse {
  merged_config: MergedConfig;
  template_contributions: TemplateContribution[];
}

export interface MergeViolation {
  field: string;
  detail: string;
}

export interface ValidateMergeResponse {
  valid: boolean;
  violations: MergeViolation[];
  compliance_status: "compliant" | "review_required" | "violation";
}

export interface TemplateInheritance {
  template_id: string;
  template_name: string;
  template_role_key: string;
  template_version: number;
  follow_updates: boolean;
  compliance_status: "compliant" | "review_required" | "violation";
}

export interface ValidateMergeWireInput {
  template_ids: string[];
  instructions_core?: string;
  behavior_guardrails: string[];
  allowed_tool_categories: string[];
  denied_tool_categories: string[];
  composio_allowlist: string[];
  allowed_skill_categories: string[];
  instructions_personal?: string;
}

export interface CreateAgentTemplateInput {
  workspace_categories?: string[];
  role_key?: string;
  name: string;
  description: string;
  avatar_url?: string | null;
  instructions_core?: string;
  behavior_guardrails?: string[];
  goals?: unknown;
  workflow_steps?: unknown;
  allowed_tool_categories?: string[];
  denied_tool_categories?: string[];
  composio_allowlist?: string[];
  allowed_skill_categories?: string[];
  default_model?: string;
  max_concurrent_tasks?: number;
  conversation_starters?: Array<{ label: string; prompt: string }>;
  skill_ids?: string[];
  permission_scope?: "private" | "workspace" | "members";
  member_ids?: string[];
}

export interface UpdateAgentTemplateInput
  extends Partial<Omit<CreateAgentTemplateInput, "role_key">> {
  status?: AgentTemplate["status"];
}

export function toCreateAgentTemplateRequest(
  input: CreateAgentTemplateInput,
): CreateAgentTemplateInput {
  return input;
}

/** The built-in generic agents exposed in the Team panel. */
export const SYSTEM_AGENT_TEMPLATE_ROLE_KEYS = [
  "system_project_manager",
  "system_data_analyst",
  "system_meeting_host",
  "system_project_memory",
] as const;
