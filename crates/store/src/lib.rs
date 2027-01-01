pub mod models;
pub mod repo;

pub use models::{
    AdapterTier, BudgetWindow, CacheMode, EngineKind, Event, Notification, NotificationSeverity,
    Project, ProviderProfile, ProviderTier, RoutingRule, Run, Task, UsageRecord, Workspace,
    WorkspaceStatus,
};

pub use rusqlite;
use rusqlite::{Connection, Result};

const MIGRATION_0001: &str = include_str!("../migrations/0001_init.sql");
const MIGRATION_0002: &str = include_str!("../migrations/0002_add_fk_indexes.sql");
const MIGRATION_0003: &str = include_str!("../migrations/0003_events_append_only.sql");

/// Opens a SQLite connection configured with WAL mode, foreign keys, and busy timeout,
/// then applies embedded migrations idempotently.
pub fn open_and_migrate(path: &str) -> Result<Connection> {
    let conn = Connection::open(path)?;
    configure_connection(&conn)?;
    run_migrations(&conn)?;
    Ok(conn)
}

/// Opens an in-memory SQLite connection for tests and applies embedded migrations.
pub fn open_in_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    configure_connection(&conn)?;
    run_migrations(&conn)?;
    Ok(conn)
}

fn configure_connection(conn: &Connection) -> Result<()> {
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(())
}

/// Every embedded migration, in the order it must be applied.
///
/// A file in `migrations/` that is not listed here is never applied. The
/// `every_migration_file_is_registered` test fails when that happens.
const MIGRATIONS: &[(&str, &str)] = &[
    ("0001_init", MIGRATION_0001),
    ("0002_add_fk_indexes", MIGRATION_0002),
    ("0003_events_append_only", MIGRATION_0003),
];

/// Runs embedded SQL migrations inside transactions, skipping any already recorded
/// in `schema_migrations`.
pub fn run_migrations(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version    TEXT PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );",
    )?;

    for (version, sql) in MIGRATIONS {
        let already_applied: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
            [version],
            |row| row.get(0),
        )?;
        if already_applied {
            continue;
        }
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(sql)?;
        tx.execute(
            "INSERT INTO schema_migrations (version) VALUES (?1)",
            [version],
        )?;
        tx.commit()?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_are_idempotent() {
        let conn = open_in_memory().expect("open in-memory db");
        run_migrations(&conn).expect("second migration run should succeed");
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .expect("count migrations");
        assert_eq!(count, MIGRATIONS.len() as i64);
    }

    #[test]
    fn enforces_run_state_check_constraint() {
        let conn = open_in_memory().expect("open in-memory db");
        let ts = "2026-12-28T23:00:00Z";
        conn.execute(
            "INSERT INTO projects (id, display_name, root_path, default_branch, engine_kind, created_at, updated_at)
             VALUES ('p1', 'Demo', '/tmp/demo', 'main', 'godot', ?1, ?1)",
            [ts],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO workspaces (id, project_id, branch_name, worktree_path, engine_profile, created_at, updated_at)
             VALUES ('w1', 'p1', 'wb/t1', '/tmp/wt/t1', 'godot', ?1, ?1)",
            [ts],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, project_id, workspace_id, title, prompt, base_branch, engine_profile, created_at, updated_at)
             VALUES ('t1', 'p1', 'w1', 'Fix bug', 'Do work', 'main', 'godot', ?1, ?1)",
            [ts],
        )
        .unwrap();

        let err = conn
            .execute(
                "INSERT INTO runs (id, task_id, workspace_id, adapter_id, adapter_tier, state, created_at, updated_at)
                 VALUES ('r1', 't1', 'w1', 'fake', 'fake', 'unknown_state', ?1, ?1)",
                [ts],
            )
            .expect_err("invalid state should be rejected by CHECK constraint");
        assert!(err.to_string().contains("CHECK constraint"));
    }

    #[test]
    fn enforces_key_ref_check_constraint() {
        let conn = open_in_memory().expect("open in-memory db");
        let ts = "2026-12-28T23:00:00Z";

        // valid opaque handle accepted
        conn.execute(
            "INSERT INTO provider_profiles (id, display_name, provider, tier, model_id, key_ref, created_at, updated_at)
             VALUES ('pp1', 'Default', 'anthropic', 'paid', 'claude-opus-4-8', 'KEY_REF_1', ?1, ?1)",
            [ts],
        )
        .expect("opaque handle should be accepted");

        // raw key rejected by CHECK constraint
        let err = conn
            .execute(
                "INSERT INTO provider_profiles (id, display_name, provider, tier, model_id, key_ref, created_at, updated_at)
                 VALUES ('pp2', 'Bad', 'anthropic', 'paid', 'claude-opus-4-8', 'sk-raw-key', ?1, ?1)",
                [ts],
            )
            .expect_err("raw key_ref should be rejected by CHECK constraint");
        assert!(err.to_string().contains("CHECK constraint"));
    }

    #[test]
    fn every_migration_file_is_registered() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("migrations");
        let mut on_disk: Vec<String> = std::fs::read_dir(&dir)
            .expect("migrations directory exists")
            .map(|entry| entry.expect("readable entry").path())
            .filter(|path| path.extension().and_then(|e| e.to_str()) == Some("sql"))
            .map(|path| path.file_stem().unwrap().to_string_lossy().into_owned())
            .collect();
        on_disk.sort();

        let mut registered: Vec<String> = MIGRATIONS
            .iter()
            .map(|(version, _)| version.to_string())
            .collect();
        registered.sort();

        assert_eq!(
            on_disk, registered,
            "every .sql file in migrations/ must be listed in MIGRATIONS"
        );
    }

    #[test]
    fn events_cannot_be_updated_or_deleted() {
        let conn = open_in_memory().expect("open in-memory db");
        conn.execute(
            "INSERT INTO events (run_id, event_method, kind, summary, payload_json, created_at)
             VALUES (NULL, 'daemon.test', 'info', 'original', '{}', '2027-01-01T00:00:00Z')",
            [],
        )
        .expect("inserting an event still works");

        let update = conn.execute("UPDATE events SET summary = 'rewritten'", []);
        assert!(update.is_err(), "UPDATE on events must be rejected");

        let delete = conn.execute("DELETE FROM events", []);
        assert!(delete.is_err(), "DELETE on events must be rejected");

        let summary: String = conn
            .query_row("SELECT summary FROM events", [], |r| r.get(0))
            .unwrap();
        assert_eq!(summary, "original");
    }
}
