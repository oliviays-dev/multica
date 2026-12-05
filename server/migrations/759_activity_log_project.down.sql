DROP INDEX IF EXISTS idx_activity_log_project;
ALTER TABLE activity_log DROP COLUMN IF EXISTS project_id;
