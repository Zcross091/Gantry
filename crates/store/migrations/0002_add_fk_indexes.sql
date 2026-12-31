-- Foreign key indexes for runs table (0002_add_fk_indexes.sql)
-- Added for query performance on FK columns referenced in daemon queries.

CREATE INDEX IF NOT EXISTS idx_runs_routing_rule_id
    ON runs (routing_rule_id);

CREATE INDEX IF NOT EXISTS idx_runs_active_profile_id
    ON runs (active_profile_id);