-- Project timeline: the same activity stream, addressable per project. The
-- project_id is derived from the issue on write (CreateActivity), so issue
-- activities double-write without touching their call sites; project-level
-- events (decision accepted, milestone delivered) pass project_id directly.
ALTER TABLE activity_log ADD COLUMN project_id UUID;
CREATE INDEX idx_activity_log_project ON activity_log(project_id, created_at DESC);
