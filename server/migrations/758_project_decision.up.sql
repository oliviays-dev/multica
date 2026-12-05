-- Project decisions: ADR-style records of what a project decided and why.
-- P1 of the project-memory module (docs/design/project-memory-module.md).
-- No foreign keys (repo rule): project deletion sweeps decisions in
-- application code.
CREATE TABLE project_decision (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    project_id UUID NOT NULL,
    -- Per-project increasing number, displayed as DEC-001.
    number INT NOT NULL,
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    context TEXT NOT NULL,
    options JSONB NOT NULL DEFAULT '[]',
    decision TEXT NOT NULL,
    consequences TEXT,
    status TEXT NOT NULL DEFAULT 'proposed'
        CHECK (status IN ('proposed', 'accepted', 'rejected', 'superseded')),
    superseded_by UUID REFERENCES project_decision(id),
    -- Polymorphic pointers to the evidence that triggered the decision
    -- (issue / task run / chat thread / doc section), same shape as
    -- project_resource: type + JSONB ref, zero schema change for new types.
    evidence_refs JSONB NOT NULL DEFAULT '[]',
    -- Drafting and deciding are separate: agents draft (proposed), people
    -- confirm. accepted/rejected carry who decided and when.
    drafted_by_type TEXT NOT NULL CHECK (drafted_by_type IN ('member', 'agent')),
    drafted_by_id UUID NOT NULL,
    decided_by_type TEXT CHECK (decided_by_type IN ('member', 'agent')),
    decided_by_id UUID,
    decided_at TIMESTAMPTZ,
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, number)
);

CREATE INDEX idx_project_decision_project ON project_decision(project_id, number DESC);
CREATE INDEX idx_project_decision_status ON project_decision(project_id, status);
