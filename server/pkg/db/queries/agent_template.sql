-- name: CreateOrganization :one
INSERT INTO organization (name, slug, settings)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetOrganization :one
SELECT * FROM organization WHERE id = $1;

-- name: GetOrganizationBySlug :one
SELECT * FROM organization WHERE slug = $1;

-- name: ListOrganizationsForUser :many
SELECT o.* FROM organization o
JOIN organization_member om ON om.organization_id = o.id
WHERE om.user_id = $1
ORDER BY o.created_at ASC;

-- name: CreateOrganizationMember :one
INSERT INTO organization_member (organization_id, user_id, role)
VALUES ($1, $2, $3)
RETURNING *;

-- name: GetOrganizationMember :one
SELECT * FROM organization_member
WHERE organization_id = $1 AND user_id = $2;

-- name: ListOrganizationMembers :many
SELECT * FROM organization_member
WHERE organization_id = $1
ORDER BY created_at ASC;

-- name: UpdateOrganizationMemberRole :one
UPDATE organization_member
SET role = $3
WHERE organization_id = $1 AND user_id = $2
RETURNING *;

-- name: DeleteOrganizationMember :exec
DELETE FROM organization_member
WHERE organization_id = $1 AND user_id = $2;

-- name: LinkWorkspaceToOrganization :one
INSERT INTO organization_workspace (organization_id, workspace_id, classification)
VALUES ($1, $2, $3)
ON CONFLICT (organization_id, workspace_id)
DO UPDATE SET classification = EXCLUDED.classification
RETURNING *;

-- name: UnlinkWorkspaceFromOrganization :exec
DELETE FROM organization_workspace
WHERE organization_id = $1 AND workspace_id = $2;

-- name: GetOrganizationForWorkspace :one
SELECT o.* FROM organization o
JOIN organization_workspace ow ON ow.organization_id = o.id
WHERE ow.workspace_id = $1;

-- name: GetWorkspaceClassification :one
SELECT classification FROM organization_workspace
WHERE workspace_id = $1;

-- name: CreateAgentTemplate :one
INSERT INTO agent_template (
    organization_id, workspace_categories, role_key, name, description,
    avatar_url, instructions_core, behavior_guardrails, goals,
    workflow_steps, allowed_tool_categories, denied_tool_categories,
    mcp_config_template, composio_allowlist, allowed_skill_categories,
    default_model, default_runtime_config, max_concurrent_tasks,
    conversation_starters, skill_ids, permission_scope, member_ids,
    status, version, created_by
) VALUES (
    $1, $2, $3, $4, $5,
    $6, $7, $8, $9,
    $10, $11, $12,
    $13, $14, $15,
    $16, $17, $18,
    $19, $20, $21, $22,
    $23, $24, $25
)
RETURNING *;

-- name: GetAgentTemplate :one
SELECT * FROM agent_template WHERE id = $1;

-- name: ListAgentTemplatesForOrg :many
SELECT * FROM agent_template
WHERE organization_id = $1
ORDER BY created_at ASC;

-- name: ListActiveAgentTemplatesForWorkspace :many
SELECT at.* FROM agent_template at
LEFT JOIN organization_workspace ow ON ow.workspace_id = $1
  AND ow.organization_id = at.organization_id
WHERE (at.organization_id IS NULL OR ow.id IS NOT NULL)
  AND at.status = 'active'
  AND ('*' = ANY(at.workspace_categories) OR ow.classification = ANY(at.workspace_categories))
ORDER BY at.created_at ASC;

-- name: UpdateAgentTemplate :one
UPDATE agent_template SET
    name = COALESCE(sqlc.narg('name'), name),
    description = COALESCE(sqlc.narg('description'), description),
    avatar_url = COALESCE(sqlc.narg('avatar_url'), avatar_url),
    instructions_core = COALESCE(sqlc.narg('instructions_core'), instructions_core),
    behavior_guardrails = COALESCE(sqlc.narg('behavior_guardrails'), behavior_guardrails),
    goals = COALESCE(sqlc.narg('goals'), goals),
    workflow_steps = COALESCE(sqlc.narg('workflow_steps'), workflow_steps),
    allowed_tool_categories = COALESCE(sqlc.narg('allowed_tool_categories'), allowed_tool_categories),
    denied_tool_categories = COALESCE(sqlc.narg('denied_tool_categories'), denied_tool_categories),
    composio_allowlist = COALESCE(sqlc.narg('composio_allowlist'), composio_allowlist),
    allowed_skill_categories = COALESCE(sqlc.narg('allowed_skill_categories'), allowed_skill_categories),
    workspace_categories = COALESCE(sqlc.narg('workspace_categories'), workspace_categories),
    conversation_starters = COALESCE(sqlc.narg('conversation_starters'), conversation_starters),
    skill_ids = COALESCE(sqlc.narg('skill_ids'), skill_ids),
    permission_scope = COALESCE(sqlc.narg('permission_scope'), permission_scope),
    member_ids = COALESCE(sqlc.narg('member_ids'), member_ids),
    default_model = COALESCE(sqlc.narg('default_model'), default_model),
    max_concurrent_tasks = COALESCE(sqlc.narg('max_concurrent_tasks'), max_concurrent_tasks),
    status = COALESCE(sqlc.narg('status'), status),
    version = version + 1,
    updated_at = now()
WHERE id = $1
RETURNING *;

-- name: CreateAgentTemplateInheritance :one
INSERT INTO agent_template_inheritance (
    agent_id, template_id, template_version, follow_updates,
    merged_config, system_merge_suggestion, override_log,
    compliance_status, compliance_details
) VALUES (
    $1, $2, $3, $4,
    $5, $6, $7,
    $8, $9
)
RETURNING *;

-- name: GetAgentTemplateInheritance :many
SELECT ati.*, at.name AS template_name, at.role_key AS template_role_key
FROM agent_template_inheritance ati
JOIN agent_template at ON at.id = ati.template_id
WHERE ati.agent_id = $1;

-- name: ListInheritancesByTemplate :many
SELECT * FROM agent_template_inheritance
WHERE template_id = $1 AND follow_updates = true;

-- name: UpdateInheritanceCompliance :one
UPDATE agent_template_inheritance SET
    compliance_status = $3,
    compliance_details = $4,
    updated_at = now()
WHERE agent_id = $1 AND template_id = $2
RETURNING *;

-- name: CreateOrgAssignment :one
INSERT INTO org_assignment (
    workspace_id, assignee_type, assignee_id,
    supervisor_type, supervisor_id,
    department, job_title, seat_type, employment_status
) VALUES (
    $1, $2, $3,
    $4, $5,
    $6, $7, $8, $9
)
RETURNING *;

-- name: GetOrgAssignment :many
SELECT * FROM org_assignment
WHERE workspace_id = $1 AND assignee_type = $2 AND assignee_id = $3;

-- name: ListOrgAssignmentsForWorkspace :many
SELECT * FROM org_assignment
WHERE workspace_id = $1
ORDER BY created_at ASC;

-- name: ListOrgAssignmentsForSupervisor :many
SELECT * FROM org_assignment
WHERE workspace_id = $1 AND supervisor_id = $2;

-- name: UpdateOrgAssignment :one
UPDATE org_assignment SET
    supervisor_id = COALESCE(sqlc.narg('supervisor_id'), supervisor_id),
    department = COALESCE(sqlc.narg('department'), department),
    job_title = COALESCE(sqlc.narg('job_title'), job_title),
    employment_status = COALESCE(sqlc.narg('employment_status'), employment_status),
    ended_at = COALESCE(sqlc.narg('ended_at'), ended_at),
    updated_at = now()
WHERE id = $1
RETURNING *;

-- name: DeleteOrgAssignment :exec
DELETE FROM org_assignment WHERE id = $1;
