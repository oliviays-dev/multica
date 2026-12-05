-- Project-scoped docs. The distilled project overview (MemoryAgent, P2) is a
-- special doc with project_id set; soft reference, project deletion clears it
-- in application code.
ALTER TABLE doc ADD COLUMN project_id UUID;
CREATE INDEX idx_doc_project ON doc(project_id);
