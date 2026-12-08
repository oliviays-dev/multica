-- Project decisions (ADR-style) and the project timeline. P1 of the
-- project-memory module; see docs/design/project-memory-module.md.

-- name: GetProjectDecision :one
SELECT * FROM project_decision
WHERE id = $1 AND project_id = $2 AND workspace_id = $3;

-- name: NextProjectDecisionNumber :one
SELECT COALESCE(MAX(number), 0) + 1 FROM project_decision
WHERE project_id = $1;

-- name: ListProjectDecisions :many
SELECT * FROM project_decision
WHERE project_id = $1 AND workspace_id = $2
  AND (@status::text = '' OR status = @status::text)
ORDER BY number DESC;

-- name: CreateProjectDecision :one
INSERT INTO project_decision (
    workspace_id, project_id, number, title, context, options, decision,
    consequences, status, evidence_refs, consensus_scope,
    drafted_by_type, drafted_by_id,
    decided_by_type, decided_by_id, decided_at,
    -- The drafter is the row's first editor in the audit pair.
    updated_by_type, updated_by_id
) VALUES (
    $1, $2, $3, $4, $5, $6, $7,
    $8,
    -- A human author who already knows the outcome may file it directly as
    -- accepted; an agent draft always lands as proposed.
    COALESCE(sqlc.narg('status')::text, 'proposed'),
    $9, sqlc.narg('consensus_scope')::text,
    $10, $11,
    sqlc.narg('decided_by_type')::text, sqlc.narg('decided_by_id')::uuid,
    sqlc.narg('decided_at')::timestamptz,
    $10, $11
)
RETURNING *;

-- name: UpdateProjectDecisionDraft :one
-- Only content edits; the state machine has its own queries. Editing an
-- accepted decision is allowed but keeps its state and decision metadata.
UPDATE project_decision SET
    title = COALESCE(sqlc.narg('title')::text, title),
    context = COALESCE(sqlc.narg('context')::text, context),
    options = COALESCE(sqlc.narg('options')::jsonb, options),
    decision = COALESCE(sqlc.narg('decision')::text, decision),
    consequences = COALESCE(sqlc.narg('consequences')::text, consequences),
    evidence_refs = COALESCE(sqlc.narg('evidence_refs')::jsonb, evidence_refs),
    consensus_scope = COALESCE(sqlc.narg('consensus_scope')::text, consensus_scope),
    -- Every edit — human or agent — restamps the last-editor audit pair.
    updated_by_type = sqlc.narg('updated_by_type')::text,
    updated_by_id = sqlc.narg('updated_by_id')::uuid,
    updated_at = now()
WHERE id = $1 AND project_id = $2 AND workspace_id = $3
RETURNING *;

-- name: AcceptProjectDecision :one
-- Idempotent on state: accepted stays accepted (updated decided_* refreshed).
UPDATE project_decision SET
    status = 'accepted',
    decided_by_type = sqlc.narg('decided_by_type')::text,
    decided_by_id = sqlc.narg('decided_by_id')::uuid,
    decided_at = now(),
    updated_by_type = sqlc.narg('decided_by_type')::text,
    updated_by_id = sqlc.narg('decided_by_id')::uuid,
    updated_at = now()
WHERE id = $1 AND project_id = $2 AND workspace_id = $3
  AND status IN ('proposed', 'accepted')
RETURNING *;

-- name: RejectProjectDecision :one
UPDATE project_decision SET
    status = 'rejected',
    reject_reason = COALESCE(sqlc.narg('reject_reason')::text, reject_reason),
    decided_by_type = sqlc.narg('decided_by_type')::text,
    decided_by_id = sqlc.narg('decided_by_id')::uuid,
    decided_at = now(),
    updated_by_type = sqlc.narg('decided_by_type')::text,
    updated_by_id = sqlc.narg('decided_by_id')::uuid,
    updated_at = now()
WHERE id = $1 AND project_id = $2 AND workspace_id = $3
  AND status = 'proposed'
RETURNING *;

-- name: SupersedeProjectDecision :one
-- Marks the old decision superseded and points it at its successor in one
-- statement, so the chain can never dangle.
WITH successor AS (
    UPDATE project_decision SET updated_at = now()
    WHERE project_decision.id = sqlc.narg('successor_id')::uuid
        AND project_decision.project_id = $2 AND project_decision.workspace_id = $3
        AND project_decision.status = 'accepted'
    RETURNING project_decision.id AS successor_id
)
UPDATE project_decision SET
    status = 'superseded',
    superseded_by = (SELECT successor_id FROM successor),
    supersede_reason = sqlc.narg('supersede_reason')::text,
    superseded_at = now(),
    updated_by_type = sqlc.narg('decided_by_type')::text,
    updated_by_id = sqlc.narg('decided_by_id')::uuid,
    updated_at = now()
WHERE project_decision.id = $1 AND project_decision.project_id = $2 AND project_decision.workspace_id = $3
    AND project_decision.status = 'accepted'
    AND (SELECT successor_id FROM successor) IS NOT NULL
RETURNING *;

-- name: DeleteProjectDecisionDraft :one
-- Only a proposal can be deleted outright; accepted history uses supersede.
DELETE FROM project_decision
WHERE id = $1 AND project_id = $2 AND workspace_id = $3 AND status = 'proposed'
RETURNING id;

-- name: ListProjectTimeline :many
-- Keyset pagination over the project timeline, newest first. Served by
-- idx_activity_log_project (migration 759); the cursor is the last row's
-- (created_at, id) pair from the previous page.
SELECT * FROM activity_log
WHERE project_id = $1
  AND (
    sqlc.narg('cursor_created_at')::timestamptz IS NULL
    OR (activity_log.created_at, activity_log.id) < (
        sqlc.narg('cursor_created_at')::timestamptz,
        COALESCE(sqlc.narg('cursor_id')::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    )
  )
ORDER BY created_at DESC, id DESC
LIMIT $2;

-- name: CountProjectDecisions :one
SELECT
    COUNT(*) FILTER (WHERE status = 'proposed') AS proposed,
    COUNT(*) FILTER (WHERE status = 'accepted') AS accepted,
    COUNT(*) FILTER (WHERE status = 'rejected') AS rejected,
    COUNT(*) FILTER (WHERE status = 'superseded') AS superseded,
    COUNT(*) AS total
FROM project_decision
WHERE project_id = $1 AND workspace_id = $2;

-- name: GetProjectMemoryState :one
SELECT * FROM project_memory_state
WHERE project_id = $1;

-- name: ListProjectMemoryDistillCandidates :many
-- Scheduled fallback candidates: archived projects never distill, a project
-- must have accumulated new timeline events since its cursor, and a pass that
-- is already running is left alone. The event threshold batches cost without
-- waiting for the GUI button.
SELECT
    p.id AS project_id,
    p.workspace_id,
    COALESCE(s.cursor_created_at, TIMESTAMPTZ 'epoch') AS cursor_created_at,
    COALESCE(s.state, 'idle') AS state,
    COUNT(a.id)::int AS event_count
FROM project p
JOIN activity_log a ON a.project_id = p.id
LEFT JOIN project_memory_state s ON s.project_id = p.id
WHERE p.archived_at IS NULL
  AND a.created_at > COALESCE(s.cursor_created_at, TIMESTAMPTZ 'epoch')
  AND COALESCE(s.state, 'idle') <> 'distilling'
GROUP BY p.id, p.workspace_id, s.cursor_created_at, s.state
HAVING COUNT(a.id) >= sqlc.arg('min_events')::int
ORDER BY MAX(a.created_at) ASC
LIMIT $1;

-- name: UpsertProjectMemoryState :one
INSERT INTO project_memory_state (
    project_id, workspace_id, cursor_created_at, state, last_distilled_at, last_events_count
) VALUES (
    $1, $2, sqlc.narg('cursor_created_at')::timestamptz, COALESCE(sqlc.narg('state')::text, 'idle'),
    sqlc.narg('last_distilled_at')::timestamptz, COALESCE(sqlc.narg('last_events_count')::int, 0)
)
ON CONFLICT (project_id) DO UPDATE SET
    cursor_created_at = COALESCE(sqlc.narg('cursor_created_at')::timestamptz, project_memory_state.cursor_created_at),
    state = COALESCE(sqlc.narg('state')::text, project_memory_state.state),
    last_distilled_at = COALESCE(sqlc.narg('last_distilled_at')::timestamptz, project_memory_state.last_distilled_at),
    last_events_count = COALESCE(sqlc.narg('last_events_count')::int, project_memory_state.last_events_count),
    updated_at = now()
RETURNING *;

-- name: GetProjectOverviewDoc :one
SELECT * FROM doc
WHERE project_id = $1
ORDER BY created_at ASC
LIMIT 1;

-- name: CreateProjectOverviewDoc :one
INSERT INTO doc (
    workspace_id, project_id, title, content, revision, version_count,
    created_by_type, created_by_id, updated_by_type, updated_by_id
) VALUES (
    $1, $2, $3, $4, 1, 1,
    $5, $6, $5, $6
)
RETURNING *;

-- name: UpdateProjectOverviewDocContent :one
-- Human corrections and agent distillations share this write path; both stamp
-- the actor into updated_by_* and snapshot the result so the audit pair and
-- version history always name the last writer.
WITH updated AS (
    UPDATE doc SET
        content = $3,
        revision = doc.revision + 1,
        version_count = doc.version_count + 1,
        updated_by_type = $4,
        updated_by_id = $5,
        updated_at = now()
    WHERE id = $1 AND project_id = $2
    RETURNING *
), snapshot AS (
    INSERT INTO doc_version (
        doc_id, workspace_id, number, title, content,
        author_type, author_id, action
    )
    SELECT id, workspace_id, version_count, title, content, $4, $5, 'edit'
    FROM updated
    RETURNING doc_id
)
SELECT updated.* FROM updated;

-- name: ListProjectEventsSince :many
-- Distillation input: project events after the cursor, oldest first.
SELECT * FROM activity_log
WHERE project_id = $1
  AND (sqlc.narg('cursor_created_at')::timestamptz IS NULL OR created_at > sqlc.narg('cursor_created_at')::timestamptz)
ORDER BY created_at ASC, id ASC
LIMIT $2;

-- name: DeleteDocsByProject :exec
-- Project delete sweep: the project memory doc is a soft reference
-- (doc.project_id, no FK), so it is removed in the delete transaction.
DELETE FROM doc WHERE project_id = $1 AND workspace_id = $2;

-- name: CreateProjectOverviewDocVersion :one
-- Snapshot the skeleton as version 1 so the starting state is restorable too
-- (doc_version is the audit trail the M1 UI reads).
INSERT INTO doc_version (
    doc_id, workspace_id, number, title, content,
    author_type, author_id, action
) VALUES (
    $1, $2, 1, $3, $4, $5, $6, 'create'
)
RETURNING *;
