-- Enterprise agent templates, personal AI companion inheritance, and org
-- hierarchy (docs/product-design/agent-template-personal-companion.md).
--
-- organization: cross-workspace entity that owns the shared template library.
-- organization_member: org-level admin role assignments.
-- organization_workspace: links workspaces to an org with a classification
--   label that filters template visibility.
-- agent_template: Admin-defined job role (SOP + guardrails + tool boundary).
--   Not runnable; personal agents inherit from it.
-- agent_template_inheritance: links a personal agent to its source templates,
--   tracks the merged config and compliance status.
-- org_assignment: places members and agents in the org chart with a unique
--   human supervisor.
--
-- All foreign keys follow the repo rule (no FK / no cascade); integrity is
-- enforced in application code. New tables use inline UNIQUE/PK constraints;
-- secondary indexes ship in a follow-up concurrent migration.

CREATE TABLE organization (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    settings JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE organization_member (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member'
        CHECK (role IN ('org_owner','org_admin','member')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(organization_id, user_id)
);

CREATE TABLE organization_workspace (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    classification TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(organization_id, workspace_id)
);

CREATE TABLE agent_template (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organization(id) ON DELETE CASCADE,
    workspace_categories TEXT[] NOT NULL DEFAULT '{*}',
    role_key TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    instructions_core TEXT NOT NULL DEFAULT '',
    behavior_guardrails TEXT[] NOT NULL DEFAULT '{}',
    goals JSONB NOT NULL DEFAULT '[]',
    workflow_steps JSONB NOT NULL DEFAULT '[]',
    allowed_tool_categories TEXT[] NOT NULL DEFAULT '{}',
    denied_tool_categories TEXT[] NOT NULL DEFAULT '{}',
    mcp_config_template JSONB,
    composio_allowlist TEXT[] NOT NULL DEFAULT '{}',
    allowed_skill_categories TEXT[] NOT NULL DEFAULT '{}',
    default_model TEXT NOT NULL DEFAULT '',
    default_runtime_config JSONB NOT NULL DEFAULT '{}',
    max_concurrent_tasks INT NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft','active','deprecated','archived')),
    version INT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL REFERENCES "user"(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(organization_id, role_key)
);

CREATE TABLE agent_template_inheritance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES agent(id) ON DELETE CASCADE,
    template_id UUID NOT NULL REFERENCES agent_template(id) ON DELETE CASCADE,
    template_version INT NOT NULL,
    follow_updates BOOLEAN NOT NULL DEFAULT true,
    merged_config JSONB NOT NULL DEFAULT '{}',
    system_merge_suggestion JSONB NOT NULL DEFAULT '{}',
    override_log JSONB NOT NULL DEFAULT '[]',
    compliance_status TEXT NOT NULL DEFAULT 'compliant'
        CHECK (compliance_status IN ('compliant','review_required','violation')),
    compliance_details JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(agent_id, template_id)
);

CREATE TABLE org_assignment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    assignee_type TEXT NOT NULL CHECK (assignee_type IN ('member','agent')),
    assignee_id UUID NOT NULL,
    supervisor_type TEXT NOT NULL CHECK (supervisor_type IN ('member')),
    supervisor_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    department TEXT NOT NULL DEFAULT '',
    job_title TEXT NOT NULL DEFAULT '',
    seat_type TEXT NOT NULL DEFAULT 'ai_companion'
        CHECK (seat_type IN ('human','ai_companion')),
    employment_status TEXT NOT NULL DEFAULT 'active'
        CHECK (employment_status IN ('onboarding','active','suspended','offboarded')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(workspace_id, assignee_type, assignee_id)
);
