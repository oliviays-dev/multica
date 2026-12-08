CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_brief_run_workbench_date
ON brief_run(workbench_id, brief_date);
