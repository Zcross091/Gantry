-- Workbench SQLite initial schema (0001_init.sql)
-- Driver assumption: rusqlite with embedded migrations and WAL mode.
-- Security invariant: API keys are NEVER stored in SQLite. Only opaque key_ref
-- handles (e.g., KEY_REF_1) pointing into the OS keyring are permitted.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version     TEXT PRIMARY KEY,
    applied_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Registered git repositories
CREATE TABLE IF NOT EXISTS projects (
    id              TEXT PRIMARY KEY,
    display_name    TEXT NOT NULL,
    root_path       TEXT NOT NULL UNIQUE,
    default_branch  TEXT NOT NULL,
    engine_kind     TEXT NOT NULL CHECK (engine_kind IN ('generic', 'godot', 'unreal', 'android_studio')),
    setup_command   TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

-- Isolated per-task git worktrees (main checkout is never written to)
CREATE TABLE IF NOT EXISTS workspaces (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    branch_name     TEXT NOT NULL,
    worktree_path   TEXT NOT NULL UNIQUE,
    base_commit     TEXT,
    engine_profile  TEXT NOT NULL CHECK (engine_profile IN ('generic', 'godot', 'unreal', 'android_studio')),
    cache_mode      TEXT NOT NULL DEFAULT 'isolated' CHECK (cache_mode IN ('isolated', 'shared_readonly', 'shared_symlink')),
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'dirty', 'removed', 'error')),
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    UNIQUE (project_id, branch_name)
);

-- User-defined coding tasks scoped to a project and workspace
CREATE TABLE IF NOT EXISTS tasks (
    id              TEXT PRIMARY KEY,
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    workspace_id    TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
    title           TEXT NOT NULL,
    prompt          TEXT NOT NULL,
    base_branch     TEXT NOT NULL,
    engine_profile  TEXT NOT NULL CHECK (engine_profile IN ('generic', 'godot', 'unreal', 'android_studio')),
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

-- Model provider profile metadata (references OS keyring handle via key_ref ONLY)
CREATE TABLE IF NOT EXISTS provider_profiles (
    id              TEXT PRIMARY KEY,
    display_name    TEXT NOT NULL,
    provider        TEXT NOT NULL,
    tier            TEXT NOT NULL CHECK (tier IN ('paid', 'free')),
    model_id        TEXT NOT NULL,
    key_ref         TEXT NOT NULL CHECK (key_ref LIKE 'KEY_REF_%'),
    enabled         INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    soft_budget_usd REAL CHECK (soft_budget_usd IS NULL OR soft_budget_usd >= 0),
    budget_window   TEXT CHECK (budget_window IS NULL OR budget_window IN ('daily', 'monthly')),
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

-- Ordered routing & failover rules across provider profiles
CREATE TABLE IF NOT EXISTS routing_rules (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL UNIQUE,
    priority            INTEGER NOT NULL DEFAULT 100,
    primary_profile_id  TEXT NOT NULL REFERENCES provider_profiles(id) ON DELETE RESTRICT,
    fallback_profile_id TEXT REFERENCES provider_profiles(id) ON DELETE SET NULL,
    failover_on_429     INTEGER NOT NULL DEFAULT 1 CHECK (failover_on_429 IN (0, 1)),
    failover_on_timeout INTEGER NOT NULL DEFAULT 1 CHECK (failover_on_timeout IN (0, 1)),
    enabled             INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

-- Individual execution attempts for a task (strictly follows Step 1 state machine)
CREATE TABLE IF NOT EXISTS runs (
    id                  TEXT PRIMARY KEY,
    task_id             TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    workspace_id        TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    adapter_id          TEXT NOT NULL,
    adapter_tier        TEXT NOT NULL CHECK (adapter_tier IN ('acp', 'structured_cli', 'pty', 'fake')),
    routing_rule_id     TEXT REFERENCES routing_rules(id) ON DELETE SET NULL,
    active_profile_id   TEXT REFERENCES provider_profiles(id) ON DELETE SET NULL,
    state               TEXT NOT NULL CHECK (
        state IN (
            'queued',
            'running',
            'waiting_input',
            'needs_approval',
            'done',
            'failed',
            'cancelled'
        )
    ),
    state_reason        TEXT,
    exit_code           INTEGER,
    pid                 INTEGER,
    started_at          TEXT,
    finished_at         TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

-- Append-only persisted event log with strictly monotonic seq for reconnect replay.
-- High-volume raw PTY output bytes are intentionally NOT stored here.
CREATE TABLE IF NOT EXISTS events (
    seq             INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id          TEXT REFERENCES runs(id) ON DELETE CASCADE,
    event_method    TEXT NOT NULL,
    kind            TEXT NOT NULL,
    summary         TEXT NOT NULL,
    payload_json    TEXT NOT NULL,
    created_at      TEXT NOT NULL
);

-- Token/cost accounting per model request (key_ref only; never raw headers or keys)
CREATE TABLE IF NOT EXISTS usage_records (
    id              TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    profile_id      TEXT REFERENCES provider_profiles(id) ON DELETE SET NULL,
    key_ref         TEXT NOT NULL,
    provider        TEXT NOT NULL,
    model_id        TEXT NOT NULL,
    input_tokens    INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens   INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    estimated_usd   REAL CHECK (estimated_usd IS NULL OR estimated_usd >= 0),
    http_status     INTEGER,
    was_failover    INTEGER NOT NULL DEFAULT 0 CHECK (was_failover IN (0, 1)),
    recorded_at     TEXT NOT NULL
);

-- User attention alerts (waiting_input, needs_approval, failed, done, budget warning)
CREATE TABLE IF NOT EXISTS notifications (
    id              TEXT PRIMARY KEY,
    run_id          TEXT REFERENCES runs(id) ON DELETE CASCADE,
    severity        TEXT NOT NULL CHECK (severity IN ('info', 'attention', 'warning', 'error')),
    kind            TEXT NOT NULL,
    title           TEXT NOT NULL,
    body            TEXT NOT NULL,
    acknowledged_at TEXT,
    created_at      TEXT NOT NULL
);

-- Indexes for core daemon queries, UI filtering, reconnect replay, and budgets
CREATE INDEX IF NOT EXISTS idx_workspaces_project_status
    ON workspaces (project_id, status);

CREATE INDEX IF NOT EXISTS idx_tasks_project_created
    ON tasks (project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_runs_state_updated
    ON runs (state, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_runs_task_created
    ON runs (task_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_runs_workspace
    ON runs (workspace_id);

CREATE INDEX IF NOT EXISTS idx_events_run_seq
    ON events (run_id, seq ASC);

CREATE INDEX IF NOT EXISTS idx_events_method_seq
    ON events (event_method, seq DESC);

CREATE INDEX IF NOT EXISTS idx_provider_profiles_enabled_tier
    ON provider_profiles (enabled, tier);

CREATE INDEX IF NOT EXISTS idx_provider_profiles_key_ref
    ON provider_profiles (key_ref);

CREATE INDEX IF NOT EXISTS idx_routing_rules_enabled_priority
    ON routing_rules (enabled, priority ASC);

CREATE INDEX IF NOT EXISTS idx_usage_profile_recorded
    ON usage_records (profile_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_key_ref_recorded
    ON usage_records (key_ref, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_run
    ON usage_records (run_id);

CREATE INDEX IF NOT EXISTS idx_notifications_unacked_created
    ON notifications (acknowledged_at, created_at DESC)
    WHERE acknowledged_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_run
    ON notifications (run_id);
