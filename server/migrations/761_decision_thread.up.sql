-- Decision thread (docs/design/decision-thread.md): the supersede chain
-- becomes a first-class, explainable lineage.
ALTER TABLE project_decision
    -- Consensus scope: the boundary this consensus governs
    -- ("selection direction only; does not constrain tech choice or schedule").
    ADD COLUMN consensus_scope TEXT,
    -- Voided-node-only: why the decision was overturned. Required on
    -- supersede; NULL for rows written before this migration.
    ADD COLUMN supersede_reason TEXT,
    -- Voided-node-only: the explicit moment of voiding. Previously this
    -- reused updated_at, which drifted on later edits.
    ADD COLUMN superseded_at TIMESTAMPTZ;
