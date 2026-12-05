ALTER TABLE project_decision
    DROP COLUMN IF EXISTS updated_by_type,
    DROP COLUMN IF EXISTS updated_by_id;
