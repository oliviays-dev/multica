ALTER TABLE project_decision
    DROP COLUMN IF EXISTS consensus_scope,
    DROP COLUMN IF EXISTS supersede_reason,
    DROP COLUMN IF EXISTS superseded_at;
