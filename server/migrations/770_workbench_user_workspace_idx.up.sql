CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_workbench_user_workspace
ON workbench(user_id, workspace_id, updated_at DESC);
