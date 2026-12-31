-- Foreign key indexes for runs table (0002_add_fk_indexes.sql)
-- Added for query performance on FK columns referenced in daemon queries.
-- Workbench SQLite migration 0002: Add FK indexes on runs table
-- Driver assumption: rusqlite with embedded migrations and WAL mode.

-- Add foreign key indexes on runs table for routing_rule_id and active_profile_id
-- These improve JOIN performance and FK constraint checking

CREATE INDEX IF NOT EXISTS idx_runs_routing_rule_id
    ON runs (routing_rule_id);

CREATE INDEX IF NOT EXISTS idx_runs_active_profile_id
    ON runs (active_profile_id);
