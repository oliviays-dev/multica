-- name: CreateWorkbench :one
INSERT INTO workbench (
    workspace_id, user_id, title, description, icon,
    source, template_id, template_version, definition, active_scope
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
) RETURNING *;

-- name: ListWorkbenches :many
SELECT * FROM workbench
WHERE workspace_id = $1 AND user_id = $2
ORDER BY updated_at DESC;

-- name: GetWorkbench :one
SELECT * FROM workbench
WHERE id = $1 AND workspace_id = $2 AND user_id = $3;

-- name: UpdateWorkbench :one
UPDATE workbench SET
    title = COALESCE(sqlc.narg('title'), title),
    description = CASE WHEN sqlc.arg('description_set')::boolean THEN sqlc.narg('description') ELSE description END,
    icon = CASE WHEN sqlc.arg('icon_set')::boolean THEN sqlc.narg('icon') ELSE icon END,
    definition = COALESCE(sqlc.narg('definition'), definition),
    active_scope = COALESCE(sqlc.narg('active_scope'), active_scope),
    updated_at = now()
WHERE id = $1 AND workspace_id = $2 AND user_id = $3
RETURNING *;

-- name: DeleteWorkbench :exec
DELETE FROM workbench
WHERE id = $1 AND workspace_id = $2 AND user_id = $3;

-- name: DeleteWorkspaceWorkbenches :exec
DELETE FROM workbench WHERE workspace_id = $1;

-- name: ListWorkbenchIssues :many
SELECT i.id, i.workspace_id, i.title, i.description, i.status, i.priority,
       i.assignee_type, i.assignee_id, i.creator_type, i.creator_id, i.requester_user_id,
       i.parent_issue_id, i.position, i.start_date, i.due_date, i.created_at, i.updated_at, i.last_activity_at, i.number, i.project_id, i.metadata, i.stage, i.properties,
       i.revision, i.duplicate_of_issue_id
FROM issue i
WHERE i.workspace_id = sqlc.arg('workspace_id')::uuid
  AND (cardinality(sqlc.narg('project_ids')::uuid[]) = 0 OR i.project_id = ANY(sqlc.narg('project_ids')::uuid[]))
  AND (sqlc.narg('statuses')::text[] IS NULL OR i.status = ANY(sqlc.narg('statuses')::text[]))
  AND (sqlc.narg('assignee_user_id')::uuid IS NULL OR (i.assignee_type = 'member' AND i.assignee_id = sqlc.narg('assignee_user_id')::uuid))
  AND (sqlc.narg('hidden_project_ids')::uuid[] IS NULL OR NOT (COALESCE(i.project_id, '00000000-0000-0000-0000-000000000000'::uuid) = ANY(sqlc.narg('hidden_project_ids')::uuid[])))
ORDER BY i.updated_at DESC
LIMIT 100;
