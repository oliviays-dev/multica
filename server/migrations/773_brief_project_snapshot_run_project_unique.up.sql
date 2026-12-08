CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_brief_project_snapshot_run_project
ON brief_project_snapshot(brief_run_id, project_id);
