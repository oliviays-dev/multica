-- Last-editor audit for decisions: every write (agent or human) stamps who
-- touched the row last, alongside updated_at. Backfilled from drafted_by so
-- pre-existing rows do not show an empty editor.
ALTER TABLE project_decision
    ADD COLUMN updated_by_type TEXT,
    ADD COLUMN updated_by_id UUID;

UPDATE project_decision
SET updated_by_type = drafted_by_type,
    updated_by_id = drafted_by_id
WHERE updated_by_id IS NULL;
