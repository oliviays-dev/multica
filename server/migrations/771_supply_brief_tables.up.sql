-- Persisted daily Brief projections. These are workspace-owned snapshots, not
-- a second source of project or issue truth. Relationships are enforced in
-- application code because the repository does not use foreign keys.
CREATE TABLE brief_run (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    workbench_id UUID NOT NULL,
    user_id UUID NOT NULL,
    brief_date DATE NOT NULL,
    timezone TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'generating'
        CHECK (status IN ('generating', 'ready', 'failed')),
    generated_at TIMESTAMPTZ,
    enhanced_at TIMESTAMPTZ,
    error_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE brief_project_snapshot (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brief_run_id UUID NOT NULL,
    workspace_id UUID NOT NULL,
    project_id UUID NOT NULL,
    title TEXT NOT NULL,
    background TEXT,
    members JSONB NOT NULL DEFAULT '[]',
    goal TEXT,
    achievement TEXT,
    project_status TEXT NOT NULL,
    evidence JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE brief_item (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brief_run_id UUID NOT NULL,
    workspace_id UUID NOT NULL,
    workbench_id UUID NOT NULL,
    project_id UUID,
    issue_id UUID,
    kind TEXT NOT NULL CHECK (kind IN ('progress', 'exception', 'todo')),
    priority TEXT NOT NULL CHECK (priority IN ('P0', 'P1', 'P2')),
    rule_id TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    impact TEXT,
    next_step TEXT,
    evidence JSONB NOT NULL DEFAULT '[]',
    rule_score INTEGER NOT NULL DEFAULT 0,
    dedupe_key TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    content_version INTEGER NOT NULL DEFAULT 1,
    source_updated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE brief_item_read_receipt (
    brief_item_id UUID NOT NULL,
    workspace_id UUID NOT NULL,
    user_id UUID NOT NULL,
    content_version INTEGER NOT NULL,
    read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (brief_item_id, user_id)
);

CREATE TABLE brief_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brief_item_id UUID NOT NULL,
    workspace_id UUID NOT NULL,
    user_id UUID NOT NULL,
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
