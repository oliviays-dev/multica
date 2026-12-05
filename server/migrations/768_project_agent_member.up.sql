-- Private projects authorize agents explicitly. Existing behavior is
-- preserved by backfilling every active agent whose owner is a non-guest
-- project member; owners can then remove individual agents. Rows stay dormant
-- while a project is workspace-visible, matching project_member.
--
-- No foreign keys (repo rule): project deletion and workspace teardown delete
-- these rows in application code. Effectiveness is computed from the current
-- agent and owner membership when access is checked.
CREATE TABLE IF NOT EXISTS project_agent_member (
    workspace_id  UUID NOT NULL,
    project_id    UUID NOT NULL,
    agent_id      UUID NOT NULL,
    added_by_type TEXT NOT NULL CHECK (added_by_type IN ('member', 'agent')),
    added_by_id   UUID NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, agent_id)
);

INSERT INTO project_agent_member
    (workspace_id, project_id, agent_id, added_by_type, added_by_id)
SELECT p.workspace_id, p.id, a.id, 'member', a.owner_id
FROM project p
JOIN agent a ON a.workspace_id = p.workspace_id
    AND a.owner_id IS NOT NULL
    AND a.archived_at IS NULL
JOIN member m ON m.workspace_id = p.workspace_id
    AND m.user_id = a.owner_id
    AND m.role <> 'guest'
JOIN project_member pm ON pm.project_id = p.id
    AND pm.user_id = a.owner_id
WHERE p.visibility = 'private'
ON CONFLICT (project_id, agent_id) DO NOTHING;
