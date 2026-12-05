-- Per-project MemoryAgent bookkeeping: where distillation stopped and whether
-- a human has taken over the overview card (manual_override pauses auto runs).
CREATE TABLE project_memory_state (
    project_id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL,
    cursor_created_at TIMESTAMPTZ,
    state TEXT NOT NULL DEFAULT 'idle'
        CHECK (state IN ('idle', 'manual_override', 'distilling')),
    last_distilled_at TIMESTAMPTZ,
    last_events_count INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
