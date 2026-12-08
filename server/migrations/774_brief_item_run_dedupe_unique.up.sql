CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_brief_item_run_dedupe
ON brief_item(brief_run_id, dedupe_key);
