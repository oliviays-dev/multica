-- A Workbench is a personal page definition. It belongs to one member in one
-- workspace; project selection is user view state and project permissions are
-- enforced at query time. No foreign keys (repo rule): workspace teardown and
-- workbench deletion clean these rows in application code.
CREATE TABLE workbench (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    user_id UUID NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    icon TEXT,
    source TEXT NOT NULL DEFAULT 'manual'
        CHECK (source IN ('manual', 'import', 'template')),
    template_id UUID,
    template_version TEXT,
    definition JSONB NOT NULL DEFAULT '{}',
    active_scope JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
