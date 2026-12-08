-- name: UpsertBriefRun :one
INSERT INTO brief_run (
    workspace_id, workbench_id, user_id, brief_date, timezone, status
) VALUES (
    sqlc.arg('workspace_id')::uuid,
    sqlc.arg('workbench_id')::uuid,
    sqlc.arg('user_id')::uuid,
    sqlc.arg('brief_date')::date,
    sqlc.arg('timezone')::text,
    'generating'
)
ON CONFLICT (workbench_id, brief_date) DO UPDATE SET
    timezone = EXCLUDED.timezone,
    status = 'generating',
    error_code = NULL,
    updated_at = now()
RETURNING *;

-- name: GetBriefRun :one
SELECT * FROM brief_run
WHERE workspace_id = sqlc.arg('workspace_id')::uuid
  AND workbench_id = sqlc.arg('workbench_id')::uuid
  AND user_id = sqlc.arg('user_id')::uuid
  AND brief_date = sqlc.arg('brief_date')::date;

-- name: MarkBriefRunReady :one
UPDATE brief_run SET
    status = 'ready',
    generated_at = now(),
    error_code = NULL,
    updated_at = now()
WHERE id = $1
RETURNING *;

-- name: MarkBriefRunEnhanced :exec
UPDATE brief_run SET
    enhanced_at = now(),
    updated_at = now()
WHERE id = $1;

-- name: MarkBriefRunFailed :exec
UPDATE brief_run SET
    status = 'failed',
    error_code = $2,
    updated_at = now()
WHERE id = $1;

-- name: UpsertBriefProjectSnapshot :one
INSERT INTO brief_project_snapshot (
    brief_run_id, workspace_id, project_id, title, background, members,
    goal, achievement, project_status, evidence
) VALUES (
    sqlc.arg('brief_run_id')::uuid,
    sqlc.arg('workspace_id')::uuid,
    sqlc.arg('project_id')::uuid,
    sqlc.arg('title')::text,
    sqlc.narg('background')::text,
    sqlc.arg('members')::jsonb,
    sqlc.narg('goal')::text,
    sqlc.narg('achievement')::text,
    sqlc.arg('project_status')::text,
    sqlc.arg('evidence')::jsonb
)
ON CONFLICT (brief_run_id, project_id) DO UPDATE SET
    title = EXCLUDED.title,
    background = EXCLUDED.background,
    members = EXCLUDED.members,
    goal = EXCLUDED.goal,
    achievement = EXCLUDED.achievement,
    project_status = EXCLUDED.project_status,
    evidence = EXCLUDED.evidence,
    updated_at = now()
RETURNING *;

-- name: DeleteBriefSnapshotsNotIn :exec
DELETE FROM brief_project_snapshot
WHERE brief_run_id = $1
  AND NOT (project_id = ANY(sqlc.arg('project_ids')::uuid[]));

-- name: UpsertBriefItem :one
INSERT INTO brief_item (
    brief_run_id, workspace_id, workbench_id, project_id, issue_id,
    kind, priority, rule_id, source_type, source_id, title, summary,
    impact, next_step, evidence, rule_score, dedupe_key, content_hash,
    source_updated_at
) VALUES (
    sqlc.arg('brief_run_id')::uuid,
    sqlc.arg('workspace_id')::uuid,
    sqlc.arg('workbench_id')::uuid,
    sqlc.narg('project_id')::uuid,
    sqlc.narg('issue_id')::uuid,
    sqlc.arg('kind')::text,
    sqlc.arg('priority')::text,
    sqlc.arg('rule_id')::text,
    sqlc.arg('source_type')::text,
    sqlc.arg('source_id')::text,
    sqlc.arg('title')::text,
    sqlc.arg('summary')::text,
    sqlc.narg('impact')::text,
    sqlc.narg('next_step')::text,
    sqlc.arg('evidence')::jsonb,
    sqlc.arg('rule_score')::integer,
    sqlc.arg('dedupe_key')::text,
    sqlc.arg('content_hash')::text,
    sqlc.narg('source_updated_at')::timestamptz
)
ON CONFLICT (brief_run_id, dedupe_key) DO UPDATE SET
    project_id = EXCLUDED.project_id,
    issue_id = EXCLUDED.issue_id,
    kind = EXCLUDED.kind,
    priority = EXCLUDED.priority,
    rule_id = EXCLUDED.rule_id,
    source_type = EXCLUDED.source_type,
    source_id = EXCLUDED.source_id,
    title = EXCLUDED.title,
    summary = EXCLUDED.summary,
    impact = EXCLUDED.impact,
    next_step = EXCLUDED.next_step,
    evidence = EXCLUDED.evidence,
    rule_score = EXCLUDED.rule_score,
    content_hash = EXCLUDED.content_hash,
    content_version = CASE
        WHEN brief_item.content_hash = EXCLUDED.content_hash
        THEN brief_item.content_version
        ELSE brief_item.content_version + 1
    END,
    source_updated_at = EXCLUDED.source_updated_at,
    updated_at = now()
RETURNING *;

-- name: UpdateBriefItemPresentation :one
UPDATE brief_item SET
    title = sqlc.arg('title')::text,
    summary = sqlc.arg('summary')::text,
    impact = sqlc.narg('impact')::text,
    next_step = sqlc.narg('next_step')::text,
    content_hash = sqlc.arg('content_hash')::text,
    content_version = CASE
        WHEN content_hash = sqlc.arg('content_hash')::text
        THEN content_version
        ELSE content_version + 1
    END,
    updated_at = now()
WHERE id = sqlc.arg('id')::uuid
RETURNING *;

-- name: ListBriefItemsForPruning :many
SELECT id, dedupe_key
FROM brief_item
WHERE brief_run_id = $1;

-- name: DeleteBriefReadReceipts :exec
DELETE FROM brief_item_read_receipt
WHERE brief_item_id = ANY(sqlc.arg('brief_item_ids')::uuid[]);

-- name: DeleteBriefFeedback :exec
DELETE FROM brief_feedback
WHERE brief_item_id = ANY(sqlc.arg('brief_item_ids')::uuid[]);

-- name: DeleteBriefItems :exec
DELETE FROM brief_item
WHERE brief_run_id = $1
  AND id = ANY(sqlc.arg('brief_item_ids')::uuid[]);

-- name: ListBriefProjectSnapshots :many
SELECT * FROM brief_project_snapshot
WHERE brief_run_id = $1
ORDER BY title, project_id;

-- name: ListBriefItems :many
SELECT bi.*,
       CASE
           WHEN bi.issue_id IS NULL THEN NOT EXISTS (
               SELECT 1
               FROM brief_item_read_receipt r
               WHERE r.brief_item_id = bi.id
                 AND r.user_id = sqlc.arg('user_id')::uuid
                 AND r.content_version >= bi.content_version
           )
           ELSE EXISTS (
               SELECT 1
               FROM issue_unread iu
               WHERE iu.workspace_id = bi.workspace_id
                 AND iu.user_id = sqlc.arg('user_id')::uuid
                 AND iu.issue_id = bi.issue_id
           )
       END::boolean AS unread,
       EXISTS (
           SELECT 1
           FROM issue_subscriber s
           WHERE s.issue_id = bi.issue_id
             AND s.user_type = 'member'
             AND s.user_id = sqlc.arg('user_id')::uuid
             AND s.unsubscribed_at IS NULL
           UNION ALL
           SELECT 1
           FROM project_subscriber ps
           WHERE bi.project_id IS NOT NULL
             AND ps.project_id = bi.project_id
             AND ps.workspace_id = bi.workspace_id
             AND ps.user_id = sqlc.arg('user_id')::uuid
             AND NOT EXISTS (
                 SELECT 1
                 FROM issue_subscriber opted_out
                 WHERE opted_out.issue_id = bi.issue_id
                   AND opted_out.user_type = 'member'
                   AND opted_out.user_id = sqlc.arg('user_id')::uuid
                   AND opted_out.unsubscribed_at IS NOT NULL
             )
       ) AS subscribed
FROM brief_item bi
WHERE bi.brief_run_id = $1
ORDER BY
    CASE bi.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 ELSE 2 END,
    bi.rule_score DESC,
    bi.source_updated_at DESC NULLS LAST,
    bi.dedupe_key;

-- name: GetBriefItemForOwner :one
SELECT bi.*
FROM brief_item bi
JOIN brief_run br ON br.id = bi.brief_run_id
WHERE bi.id = sqlc.arg('id')::uuid
  AND bi.workspace_id = sqlc.arg('workspace_id')::uuid
  AND br.user_id = sqlc.arg('user_id')::uuid;

-- name: MarkBriefItemRead :exec
INSERT INTO brief_item_read_receipt (
    brief_item_id, workspace_id, user_id, content_version, read_at
) VALUES (
    sqlc.arg('brief_item_id')::uuid,
    sqlc.arg('workspace_id')::uuid,
    sqlc.arg('user_id')::uuid,
    sqlc.arg('content_version')::integer,
    now()
)
ON CONFLICT (brief_item_id, user_id) DO UPDATE SET
    content_version = EXCLUDED.content_version,
    read_at = now();

-- name: MarkBriefItemUnread :exec
DELETE FROM brief_item_read_receipt
WHERE brief_item_id = sqlc.arg('brief_item_id')::uuid
  AND user_id = sqlc.arg('user_id')::uuid;

-- name: DeleteBriefDataByWorkbench :exec
WITH stale_receipts AS (
    DELETE FROM brief_item_read_receipt
    WHERE brief_item_id IN (
        SELECT id FROM brief_item WHERE workbench_id = $1
    )
), stale_feedback AS (
    DELETE FROM brief_feedback
    WHERE brief_item_id IN (
        SELECT id FROM brief_item WHERE workbench_id = $1
    )
), stale_items AS (
    DELETE FROM brief_item WHERE workbench_id = $1
), stale_snapshots AS (
    DELETE FROM brief_project_snapshot
    WHERE brief_run_id IN (
        SELECT id FROM brief_run WHERE workbench_id = $1
    )
)
DELETE FROM brief_run WHERE brief_run.workbench_id = $1;

-- name: DeleteBriefDataByProject :exec
WITH affected_runs AS (
    SELECT brief_run_id
    FROM brief_project_snapshot
    WHERE brief_project_snapshot.project_id = $1
), stale_receipts AS (
    DELETE FROM brief_item_read_receipt
    WHERE brief_item_id IN (
        SELECT id FROM brief_item
        WHERE brief_item.brief_run_id IN (SELECT brief_run_id FROM affected_runs)
    )
), stale_feedback AS (
    DELETE FROM brief_feedback
    WHERE brief_item_id IN (
        SELECT id FROM brief_item
        WHERE brief_item.brief_run_id IN (SELECT brief_run_id FROM affected_runs)
    )
), stale_items AS (
    DELETE FROM brief_item
    WHERE brief_item.brief_run_id IN (SELECT brief_run_id FROM affected_runs)
), stale_snapshots AS (
    DELETE FROM brief_project_snapshot
    WHERE brief_project_snapshot.brief_run_id IN (SELECT brief_run_id FROM affected_runs)
)
DELETE FROM brief_run
WHERE brief_run.id IN (SELECT brief_run_id FROM affected_runs);

-- name: ListSupplyBriefWorkbenchCandidates :many
SELECT w.*, COALESCE(NULLIF(u.timezone, ''), 'Asia/Shanghai')::text AS timezone
FROM workbench w
JOIN "user" u ON u.id = w.user_id
WHERE NOT EXISTS (
    SELECT 1
    FROM brief_run br
    WHERE br.workbench_id = w.id
      AND br.brief_date = (
          now() AT TIME ZONE COALESCE(NULLIF(u.timezone, ''), 'Asia/Shanghai')
      )::date
)
ORDER BY w.updated_at DESC
LIMIT sqlc.arg('row_limit')::integer;

-- name: GetProjectMemoryDoc :one
SELECT * FROM doc
WHERE project_id = $1
ORDER BY created_at ASC
LIMIT 1;

-- name: ListSupplyBriefDecisions :many
SELECT * FROM project_decision
WHERE workspace_id = sqlc.arg('workspace_id')::uuid
  AND project_id = ANY(sqlc.arg('project_ids')::uuid[])
  AND status = 'accepted'
  AND COALESCE(decided_at, updated_at) >= sqlc.arg('since')::timestamptz
ORDER BY COALESCE(decided_at, updated_at) DESC;

-- name: ListSupplyBriefIssues :many
SELECT i.*,
       COALESCE(assignee_member.name, assignee_agent.name, '')::text AS assignee_name,
       (i.assignee_type = 'member' AND i.assignee_id = sqlc.arg('user_id')::uuid) AS assigned_to_me,
       EXISTS (
           SELECT 1 FROM issue_unread iu
           WHERE iu.workspace_id = i.workspace_id
             AND iu.user_id = sqlc.arg('user_id')::uuid
             AND iu.issue_id = i.id
       ) AS unread,
       COALESCE((
           SELECT s.reason FROM issue_subscriber s
           WHERE s.issue_id = i.id
             AND s.user_type = 'member'
             AND s.user_id = sqlc.arg('user_id')::uuid
             AND s.unsubscribed_at IS NULL
           ORDER BY s.created_at DESC
           LIMIT 1
       ), CASE
           WHEN i.project_id IS NOT NULL
             AND EXISTS (
                 SELECT 1 FROM project_subscriber ps
                 WHERE ps.project_id = i.project_id
                   AND ps.workspace_id = i.workspace_id
                   AND ps.user_id = sqlc.arg('user_id')::uuid
             )
             AND NOT EXISTS (
                 SELECT 1 FROM issue_subscriber s
                 WHERE s.issue_id = i.id
                   AND s.user_type = 'member'
                   AND s.user_id = sqlc.arg('user_id')::uuid
                   AND s.unsubscribed_at IS NOT NULL
             )
           THEN 'project'
       END, '')::text AS subscription_reason,
       (
           EXISTS (
               SELECT 1 FROM issue_subscriber s
               WHERE s.issue_id = i.id
                 AND s.user_type = 'member'
                 AND s.user_id = sqlc.arg('user_id')::uuid
                 AND s.unsubscribed_at IS NULL
           ) OR (
               i.project_id IS NOT NULL
               AND EXISTS (
                   SELECT 1 FROM project_subscriber ps
                   WHERE ps.project_id = i.project_id
                     AND ps.workspace_id = i.workspace_id
                     AND ps.user_id = sqlc.arg('user_id')::uuid
               )
               AND NOT EXISTS (
                   SELECT 1 FROM issue_subscriber s
                   WHERE s.issue_id = i.id
                     AND s.user_type = 'member'
                     AND s.user_id = sqlc.arg('user_id')::uuid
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
  AND i.project_id = ANY(sqlc.arg('project_ids')::uuid[])
ORDER BY i.updated_at DESC
LIMIT sqlc.arg('row_limit')::integer;
