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
       COALESCE(assignee_member.name, assignee_agent.name, '')::text AS assignee_name,
       i.parent_issue_id, i.position, i.start_date, i.due_date, i.created_at, i.updated_at, i.last_activity_at, i.number, i.project_id, i.metadata, i.stage, i.properties,
       i.revision, i.duplicate_of_issue_id,
       (i.assignee_type = 'member' AND i.assignee_id = sqlc.arg('viewer_user_id')::uuid) AS assigned_to_me,
       EXISTS (
           SELECT 1 FROM issue_unread iu
           WHERE iu.workspace_id = i.workspace_id
             AND iu.user_id = sqlc.arg('viewer_user_id')::uuid
             AND iu.issue_id = i.id
       ) AS unread,
       COALESCE((
           SELECT s.reason FROM issue_subscriber s
           WHERE s.issue_id = i.id
             AND s.user_type = 'member'
             AND s.user_id = sqlc.arg('viewer_user_id')::uuid
             AND s.unsubscribed_at IS NULL
           ORDER BY s.created_at DESC
           LIMIT 1
       ), CASE
           WHEN i.project_id IS NOT NULL
             AND EXISTS (
                 SELECT 1 FROM project_subscriber ps
                 WHERE ps.project_id = i.project_id
                   AND ps.workspace_id = i.workspace_id
                   AND ps.user_id = sqlc.arg('viewer_user_id')::uuid
             )
             AND NOT EXISTS (
                 SELECT 1 FROM issue_subscriber s
                 WHERE s.issue_id = i.id
                   AND s.user_type = 'member'
                   AND s.user_id = sqlc.arg('viewer_user_id')::uuid
                   AND s.unsubscribed_at IS NOT NULL
             )
           THEN 'project'
       END, '')::text AS subscription_reason,
       (
           EXISTS (
               SELECT 1 FROM issue_subscriber s
               WHERE s.issue_id = i.id
                 AND s.user_type = 'member'
                 AND s.user_id = sqlc.arg('viewer_user_id')::uuid
                 AND s.unsubscribed_at IS NULL
           ) OR (
               i.project_id IS NOT NULL
               AND EXISTS (
                   SELECT 1 FROM project_subscriber ps
                   WHERE ps.project_id = i.project_id
                     AND ps.workspace_id = i.workspace_id
                     AND ps.user_id = sqlc.arg('viewer_user_id')::uuid
               )
               AND NOT EXISTS (
                   SELECT 1 FROM issue_subscriber s
                   WHERE s.issue_id = i.id
                     AND s.user_type = 'member'
                     AND s.user_id = sqlc.arg('viewer_user_id')::uuid
                     AND s.unsubscribed_at IS NOT NULL
               )
           )
       ) AS subscribed
FROM issue i
LEFT JOIN "user" assignee_member
  ON i.assignee_type = 'member' AND assignee_member.id = i.assignee_id
LEFT JOIN agent assignee_agent
  ON i.assignee_type = 'agent' AND assignee_agent.id = i.assignee_id
WHERE i.workspace_id = sqlc.arg('workspace_id')::uuid
  AND (sqlc.narg('project_ids')::uuid[] IS NULL OR cardinality(sqlc.narg('project_ids')::uuid[]) = 0 OR i.project_id = ANY(sqlc.narg('project_ids')::uuid[]))
  AND (sqlc.narg('statuses')::text[] IS NULL OR i.status = ANY(sqlc.narg('statuses')::text[]))
  AND (sqlc.narg('assignee_user_id')::uuid IS NULL OR (i.assignee_type = 'member' AND i.assignee_id = sqlc.narg('assignee_user_id')::uuid))
  AND (sqlc.narg('hidden_project_ids')::uuid[] IS NULL OR NOT (COALESCE(i.project_id, '00000000-0000-0000-0000-000000000000'::uuid) = ANY(sqlc.narg('hidden_project_ids')::uuid[])))
ORDER BY i.updated_at DESC
LIMIT 100;
