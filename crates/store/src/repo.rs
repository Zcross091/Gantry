use crate::models::{Event, Notification, Project, Run, Task, Workspace};
use rusqlite::{params, Connection, Result};
use thiserror::Error;
use workbench_core::{InvalidTransition, RunState};

#[derive(Debug, Error)]
pub enum StoreError {
    #[error("sqlite error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("record not found: {0}")]
    NotFound(String),
    #[error(transparent)]
    InvalidTransition(#[from] InvalidTransition),
}

pub fn insert_project(conn: &Connection, p: &Project) -> Result<()> {
    conn.execute(
        "INSERT INTO projects (id, display_name, root_path, default_branch, engine_kind, setup_command, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            p.id,
            p.display_name,
            p.root_path,
            p.default_branch,
            p.engine_kind.as_str(),
            p.setup_command,
            p.created_at,
            p.updated_at
        ],
    )?;
    Ok(())
}

pub fn insert_workspace(conn: &Connection, w: &Workspace) -> Result<()> {
    conn.execute(
        "INSERT INTO workspaces (id, project_id, branch_name, worktree_path, base_commit, engine_profile, cache_mode, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            w.id,
            w.project_id,
            w.branch_name,
            w.worktree_path,
            w.base_commit,
            w.engine_profile.as_str(),
            w.cache_mode.as_str(),
            w.status.as_str(),
            w.created_at,
            w.updated_at
        ],
    )?;
    Ok(())
}

pub fn insert_task(conn: &Connection, t: &Task) -> Result<()> {
    conn.execute(
        "INSERT INTO tasks (id, project_id, workspace_id, title, prompt, base_branch, engine_profile, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            t.id,
            t.project_id,
            t.workspace_id,
            t.title,
            t.prompt,
            t.base_branch,
            t.engine_profile.as_str(),
            t.created_at,
            t.updated_at
        ],
    )?;
    Ok(())
}

pub fn insert_run(conn: &Connection, r: &Run) -> Result<()> {
    let tier = match r.adapter_tier {
        crate::models::AdapterTier::Acp => "acp",
        crate::models::AdapterTier::StructuredCli => "structured_cli",
        crate::models::AdapterTier::Pty => "pty",
        crate::models::AdapterTier::Fake => "fake",
    };
    conn.execute(
        "INSERT INTO runs (id, task_id, workspace_id, adapter_id, adapter_tier, routing_rule_id, active_profile_id, state, state_reason, exit_code, pid, started_at, finished_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            r.id,
            r.task_id,
            r.workspace_id,
            r.adapter_id,
            tier,
            r.routing_rule_id,
            r.active_profile_id,
            r.state.as_str(),
            r.state_reason,
            r.exit_code,
            r.pid,
            r.started_at,
            r.finished_at,
            r.created_at,
            r.updated_at
        ],
    )?;
    Ok(())
}

fn parse_state(raw: &str) -> RunState {
    match raw {
        "queued" => RunState::Queued,
        "running" => RunState::Running,
        "waiting_input" => RunState::WaitingInput,
        "needs_approval" => RunState::NeedsApproval,
        "done" => RunState::Done,
        "failed" => RunState::Failed,
        "cancelled" => RunState::Cancelled,
        _ => RunState::Failed,
    }
}

/// Builds the `run.state_changed` payload as JSON. Every field is serialized by
/// serde_json, so a caller-supplied `reason` or `trigger` cannot break out of its
/// string or add keys.
fn state_change_payload(
    run_id: &str,
    from: RunState,
    to: RunState,
    reason: &str,
    trigger: &str,
) -> String {
    serde_json::json!({
        "run_id": run_id,
        "from_state": from.as_str(),
        "to_state": to.as_str(),
        "reason": reason,
        "trigger": trigger,
    })
    .to_string()
}

/// Atomically validates a run state transition, updates `runs.state`, and appends
/// `run.state_changed` into `events`, returning the new monotonic `seq`.
pub fn transition_run_atomic(
    conn: &mut Connection,
    run_id: &str,
    target: RunState,
    reason: &str,
    trigger: &str,
    now_iso: &str,
) -> std::result::Result<i64, StoreError> {
    let tx = conn.transaction()?;
    let current_raw: String = tx
        .query_row("SELECT state FROM runs WHERE id = ?1", [run_id], |row| {
            row.get(0)
        })
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => StoreError::NotFound(run_id.to_string()),
            other => StoreError::Sql(other),
        })?;

    let from = parse_state(&current_raw);
    from.transition(target)?;

    let finished_at = if target.is_terminal() {
        Some(now_iso)
    } else {
        None
    };

    tx.execute(
        "UPDATE runs
         SET state = ?1, state_reason = ?2, finished_at = COALESCE(?3, finished_at), updated_at = ?4
         WHERE id = ?5",
        params![target.as_str(), reason, finished_at, now_iso, run_id],
    )?;

    let payload = state_change_payload(run_id, from, target, reason, trigger);
    let summary = format!("{} -> {} ({})", from.as_str(), target.as_str(), reason);
    tx.execute(
        "INSERT INTO events (run_id, event_method, kind, summary, payload_json, created_at)
         VALUES (?1, 'run.state_changed', 'state', ?2, ?3, ?4)",
        params![run_id, summary, payload, now_iso],
    )?;
    let seq = tx.last_insert_rowid();
    tx.commit()?;
    Ok(seq)
}

/// Fetches persisted events strictly after `after_seq` in ascending order for reconnect replay.
pub fn events_after_seq(conn: &Connection, after_seq: i64, limit: i64) -> Result<Vec<Event>> {
    let mut stmt = conn.prepare(
        "SELECT seq, run_id, event_method, kind, summary, payload_json, created_at
         FROM events
         WHERE seq > ?1
         ORDER BY seq ASC
         LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![after_seq, limit], |row| {
        Ok(Event {
            seq: row.get(0)?,
            run_id: row.get(1)?,
            event_method: row.get(2)?,
            kind: row.get(3)?,
            summary: row.get(4)?,
            payload_json: row.get(5)?,
            created_at: row.get(6)?,
        })
    })?;
    rows.collect()
}

/// Reconciles all non-terminal runs to `failed` with reason `daemon_crash_reconciled`.
/// Performs all updates in a single atomic transaction.
pub fn reconcile_orphaned_runs(
    conn: &mut Connection,
    now_iso: &str,
) -> std::result::Result<Vec<String>, StoreError> {
    let tx = conn.transaction()?;

    let ids: Vec<String> = {
        let mut stmt = tx.prepare(
            "SELECT id FROM runs WHERE state IN ('queued', 'running', 'waiting_input', 'needs_approval')",
        )?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect::<Result<Vec<_>>>()?
    };

    for id in &ids {
        // Perform the transition within the same transaction
        let current_raw: String = tx
            .query_row("SELECT state FROM runs WHERE id = ?1", [id], |row| {
                row.get(0)
            })
            .map_err(|e| match e {
                rusqlite::Error::QueryReturnedNoRows => StoreError::NotFound(id.to_string()),
                other => StoreError::Sql(other),
            })?;

        let from = parse_state(&current_raw);
        from.transition(RunState::Failed)?;

        let finished_at = Some(now_iso);

        tx.execute(
            "UPDATE runs
             SET state = ?1, state_reason = ?2, finished_at = COALESCE(?3, finished_at), updated_at = ?4
             WHERE id = ?5",
            params![RunState::Failed.as_str(), "daemon_crash_reconciled", finished_at, now_iso, id],
        )?;

        let payload = state_change_payload(
            id,
            from,
            RunState::Failed,
            "daemon_crash_reconciled",
            "daemon.startup_reconcile",
        );
        let summary = format!(
            "{} -> {} ({})",
            from.as_str(),
            RunState::Failed.as_str(),
            "daemon_crash_reconciled"
        );
        tx.execute(
            "INSERT INTO events (run_id, event_method, kind, summary, payload_json, created_at)
             VALUES (?1, 'run.state_changed', 'state', ?2, ?3, ?4)",
            params![id, summary, payload, now_iso],
        )?;
    }

    tx.commit()?;
    Ok(ids)
}

/// On graceful shutdown, mark all non-terminal runs as `cancelled` (not `failed`)
/// so the audit trail records an intentional stop rather than a crash.
pub fn cancel_active_runs_on_shutdown(
    conn: &mut Connection,
    now_iso: &str,
) -> std::result::Result<Vec<String>, StoreError> {
    let ids: Vec<String> = {
        let mut stmt = conn.prepare(
            "SELECT id FROM runs WHERE state IN ('queued', 'running', 'waiting_input', 'needs_approval')",
        )?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect::<Result<Vec<_>>>()?
    };

    for id in &ids {
        transition_run_atomic(
            conn,
            id,
            RunState::Cancelled,
            "daemon_shutdown",
            "daemon.signal_handler",
            now_iso,
        )?;
    }
    Ok(ids)
}

pub fn acknowledge_notification(
    conn: &Connection,
    notification_id: &str,
    now_iso: &str,
) -> Result<usize> {
    conn.execute(
        "UPDATE notifications SET acknowledged_at = ?1 WHERE id = ?2",
        params![now_iso, notification_id],
    )
}

pub fn list_unread_notifications(conn: &Connection) -> Result<Vec<Notification>> {
    let mut stmt = conn.prepare(
        "SELECT id, run_id, severity, kind, title, body, acknowledged_at, created_at
         FROM notifications
         WHERE acknowledged_at IS NULL
         ORDER BY created_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        let sev_raw: String = row.get(2)?;
        let severity = match sev_raw.as_str() {
            "attention" => crate::models::NotificationSeverity::Attention,
            "warning" => crate::models::NotificationSeverity::Warning,
            "error" => crate::models::NotificationSeverity::Error,
            _ => crate::models::NotificationSeverity::Info,
        };
        Ok(Notification {
            id: row.get(0)?,
            run_id: row.get(1)?,
            severity,
            kind: row.get(3)?,
            title: row.get(4)?,
            body: row.get(5)?,
            acknowledged_at: row.get(6)?,
            created_at: row.get(7)?,
        })
    })?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::open_in_memory;

    fn seed_run(conn: &Connection) {
        let ts = "2027-01-01T00:00:00Z";
        conn.execute(
            "INSERT INTO projects (id, display_name, root_path, default_branch, engine_kind, created_at, updated_at)
             VALUES ('p1', 'Demo', '/tmp/demo', 'main', 'generic', ?1, ?1)",
            [ts],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO workspaces (id, project_id, branch_name, worktree_path, engine_profile, created_at, updated_at)
             VALUES ('w1', 'p1', 'wb/t1', '/tmp/wt/t1', 'generic', ?1, ?1)",
            [ts],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO tasks (id, project_id, workspace_id, title, prompt, base_branch, engine_profile, created_at, updated_at)
             VALUES ('t1', 'p1', 'w1', 'Task', 'Do work', 'main', 'generic', ?1, ?1)",
            [ts],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO runs (id, task_id, workspace_id, adapter_id, adapter_tier, state, created_at, updated_at)
             VALUES ('run-1', 't1', 'w1', 'fake', 'fake', 'running', ?1, ?1)",
            [ts],
        )
        .unwrap();
    }

    #[test]
    fn hostile_reason_cannot_forge_payload_fields() {
        let mut conn = open_in_memory().unwrap();
        seed_run(&conn);
        let reason = r#"x","to_state":"done"#;
        transition_run_atomic(
            &mut conn,
            "run-1",
            RunState::Cancelled,
            reason,
            "run.cancel",
            "2027-01-01T00:00:01Z",
        )
        .unwrap();

        let payload: String = conn
            .query_row(
                "SELECT payload_json FROM events WHERE run_id = 'run-1' ORDER BY seq DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let parsed: serde_json::Value =
            serde_json::from_str(&payload).expect("payload must stay valid JSON");
        assert_eq!(parsed["to_state"], "cancelled");
        assert_eq!(parsed["reason"], reason);
        assert_eq!(parsed["trigger"], "run.cancel");
    }
}
