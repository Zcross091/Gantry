use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use uuid::Uuid;
use workbench_core::{
    RpcNotification, RpcRequest, RpcResponse, RunState, ERR_INVALID_PARAMS, ERR_INVALID_TRANSITION,
    ERR_METHOD_NOT_FOUND, ERR_NOT_FOUND, PROTOCOL_VERSION,
};
use workbench_store::repo;
use workbench_store::rusqlite::Connection;
use workbench_store::{EngineKind, Project, Task};

/// JSON-RPC "internal error" code, returned when a request handler panics.
pub const ERR_INTERNAL: i32 = -32603;

/// Type alias for the subscription registry to reduce type complexity.
pub type SubscriptionRegistry = Arc<Mutex<HashMap<String, (i64, Option<String>)>>>;

/// Number of events fetched per SQL page during replay and live delivery.
const REPLAY_PAGE_SIZE: i64 = 100;

/// Builds the `event` notification for one stored event, or `None` if the
/// subscription's run_id filter excludes it.
fn event_notification(
    subscription_id: &str,
    event: &workbench_store::models::Event,
    run_id_filter: Option<&str>,
    replay: bool,
) -> Option<String> {
    if let Some(filter) = run_id_filter {
        if event.run_id.as_deref() != Some(filter) {
            return None;
        }
    }
    let mut params = json!({
        "subscription_id": subscription_id,
        "event": {
            "seq": event.seq,
            "run_id": event.run_id,
            "event_method": event.event_method,
            "kind": event.kind,
            "summary": event.summary,
            "payload_json": event.payload_json,
            "created_at": event.created_at,
        },
    });
    if replay {
        params["replay"] = json!(true);
    }
    RpcNotification::new("event", params).to_ndjson_line().ok()
}

/// Sends every event newer than each subscription's own cursor, advancing each
/// cursor as it goes. Called periodically by the poller thread while it holds the
/// connection lock, so it sees a consistent view of the events table.
pub fn deliver_live_events(
    conn: &Connection,
    subscriptions: &SubscriptionRegistry,
    notif_tx: &std::sync::mpsc::Sender<String>,
) {
    let mut subs = subscriptions
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    for (subscription_id, (cursor, run_id_filter)) in subs.iter_mut() {
        loop {
            let page = match repo::events_after_seq(conn, *cursor, REPLAY_PAGE_SIZE) {
                Ok(events) => events,
                Err(e) => {
                    eprintln!("live delivery failed for {subscription_id}: {e}");
                    break;
                }
            };
            let page_len = page.len() as i64;
            for event in &page {
                *cursor = (*cursor).max(event.seq);
                if let Some(line) =
                    event_notification(subscription_id, event, run_id_filter.as_deref(), false)
                {
                    let _ = notif_tx.send(line);
                }
            }
            if page_len < REPLAY_PAGE_SIZE {
                break;
            }
        }
    }
}

/// Runs [`dispatch`] and converts a panic into a JSON-RPC internal error.
///
/// Without this, a panic inside a request worker kills the thread before it sends
/// a reply, so the client waits forever for that request id.
#[allow(clippy::too_many_arguments)] // same parameters as `dispatch`
pub fn dispatch_guarded(
    conn: &mut Connection,
    req: &RpcRequest,
    daemon_pid: u32,
    started_at: &str,
    now_iso: &str,
    subscriptions: &SubscriptionRegistry,
    notif_tx: &std::sync::mpsc::Sender<String>,
    shutdown_requested: &AtomicBool,
) -> RpcResponse {
    let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        dispatch(
            conn,
            req,
            daemon_pid,
            started_at,
            now_iso,
            subscriptions,
            notif_tx,
            shutdown_requested,
        )
    }));
    match outcome {
        Ok(resp) => resp,
        Err(_) => {
            eprintln!("request handler panicked: method={}", req.method);
            RpcResponse::err(
                req.id.clone(),
                ERR_INTERNAL,
                "internal error while handling request",
            )
        }
    }
}

/// Dispatches a single JSON-RPC 2.0 request line against the daemon SQLite store.
/// Note: Local OS socket listener binding (Unix domain socket 0600 on macOS,
/// SID-restricted named pipe on Windows) is isolated in `main.rs` pending
/// target-platform verification listed in docs/architecture.md Section 5.
// Each parameter is a separate shared daemon resource, so the count is deliberate.
#[allow(clippy::too_many_arguments)]
pub fn dispatch(
    conn: &mut Connection,
    req: &RpcRequest,
    daemon_pid: u32,
    started_at: &str,
    now_iso: &str,
    subscriptions: &SubscriptionRegistry,
    notif_tx: &std::sync::mpsc::Sender<String>,
    shutdown_requested: &AtomicBool,
) -> RpcResponse {
    let id = req.id.clone();

    match req.method.as_str() {
        #[cfg(test)]
        "daemon.test_panic" => panic!("deliberate panic for dispatch_guarded test"),
        "daemon.ping" => RpcResponse::ok(
            id,
            json!({
                "protocol_version": PROTOCOL_VERSION,
                "daemon_version": env!("CARGO_PKG_VERSION"),
                "pid": daemon_pid,
                "started_at": started_at,
            }),
        ),
        "daemon.status" => {
            // A failed count is reported as an error. Returning zeros here would
            // make a database fault look like an idle daemon.
            let counts = (|| -> workbench_store::rusqlite::Result<(i64, i64)> {
                let active = conn.query_row(
                    "SELECT COUNT(*) FROM runs WHERE state IN ('running','waiting_input','needs_approval')",
                    [],
                    |r| r.get(0),
                )?;
                let queued = conn.query_row(
                    "SELECT COUNT(*) FROM runs WHERE state = 'queued'",
                    [],
                    |r| r.get(0),
                )?;
                Ok((active, queued))
            })();
            match counts {
                Ok((active_runs, queued_runs)) => RpcResponse::ok(
                    id,
                    json!({
                        "active_runs": active_runs,
                        "queued_runs": queued_runs,
                    }),
                ),
                Err(e) => RpcResponse::err(id, -32603, format!("status query failed: {e}")),
            }
        }
        "event.replay" => {
            let after_seq = req
                .params
                .get("after_seq")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            if after_seq < 0 {
                return RpcResponse::err(id, ERR_INVALID_PARAMS, "after_seq must be non-negative");
            }
            let limit = req
                .params
                .get("limit")
                .and_then(Value::as_i64)
                .unwrap_or(50)
                .clamp(1, 500);
            match repo::events_after_seq(conn, after_seq, limit) {
                Ok(events) => {
                    let next_seq = events.last().map(|e| e.seq).unwrap_or(after_seq);
                    RpcResponse::ok(id, json!({ "events": events, "next_seq": next_seq }))
                }
                Err(e) => RpcResponse::err(id, -32603, e.to_string()),
            }
        }
        "event.subscribe" => {
            let after_seq = req
                .params
                .get("after_seq")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            if after_seq < 0 {
                return RpcResponse::err(id, ERR_INVALID_PARAMS, "after_seq must be non-negative");
            }
            let run_id_filter = req
                .params
                .get("run_id")
                .and_then(Value::as_str)
                .map(|s| s.to_string());

            // Generate a unique subscription ID
            let subscription_id = Uuid::new_v4().to_string();

            // Get the latest sequence number from the events table
            let latest_seq: i64 = conn
                .query_row("SELECT COALESCE(MAX(seq), 0) FROM events", [], |r| r.get(0))
                .unwrap_or(0);

            // Replay every event after after_seq, in pages, so a client that is far
            // behind is caught up in one call. The connection lock is held for the
            // whole dispatch, so no event can be appended between this replay and the
            // subscription being registered below.
            let mut cursor = after_seq;
            loop {
                let page = match repo::events_after_seq(conn, cursor, REPLAY_PAGE_SIZE) {
                    Ok(events) => events,
                    Err(e) => {
                        eprintln!(
                            "Failed to replay events for subscription {}: {}",
                            subscription_id, e
                        );
                        break;
                    }
                };
                let page_len = page.len() as i64;
                for event in &page {
                    cursor = cursor.max(event.seq);
                    if let Some(line) =
                        event_notification(&subscription_id, event, run_id_filter.as_deref(), true)
                    {
                        let _ = notif_tx.send(line);
                    }
                }
                if page_len < REPLAY_PAGE_SIZE {
                    break;
                }
            }

            // Register the subscription at the replay cursor. Live delivery in
            // deliver_live_events continues from this same cursor.
            {
                let mut subs = subscriptions
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                subs.insert(subscription_id.clone(), (cursor, run_id_filter));
            }

            RpcResponse::ok(
                id,
                json!({ "subscription_id": subscription_id, "latest_seq": latest_seq }),
            )
        }
        "event.unsubscribe" => {
            let Some(sub_id) = req.params.get("subscription_id").and_then(Value::as_str) else {
                return RpcResponse::err(id, ERR_INVALID_PARAMS, "missing subscription_id");
            };
            let mut subs = subscriptions
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let existed = subs.remove(sub_id).is_some();
            if !existed {
                return RpcResponse::err(
                    id,
                    ERR_NOT_FOUND,
                    format!("unknown subscription: {sub_id}"),
                );
            }
            RpcResponse::ok(
                id,
                json!({ "subscription_id": sub_id, "unsubscribed": true }),
            )
        }
        "run.cancel" => {
            let Some(run_id) = req.params.get("run_id").and_then(Value::as_str) else {
                return RpcResponse::err(id, ERR_INVALID_PARAMS, "missing run_id");
            };
            let reason = req
                .params
                .get("reason")
                .and_then(Value::as_str)
                .unwrap_or("user_requested");
            match repo::transition_run_atomic(
                conn,
                run_id,
                RunState::Cancelled,
                reason,
                "run.cancel",
                now_iso,
            ) {
                Ok(seq) => RpcResponse::ok(
                    id,
                    json!({ "run_id": run_id, "state": "cancelled", "seq": seq }),
                ),
                Err(repo::StoreError::NotFound(_)) => {
                    RpcResponse::err(id, ERR_NOT_FOUND, format!("run not found: {run_id}"))
                }
                Err(repo::StoreError::InvalidTransition(e)) => {
                    RpcResponse::err(id, ERR_INVALID_TRANSITION, e.to_string())
                }
                Err(e) => RpcResponse::err(id, -32603, e.to_string()),
            }
        }
        "notification.ack" => {
            let Some(notif_id) = req.params.get("notification_id").and_then(Value::as_str) else {
                return RpcResponse::err(id, ERR_INVALID_PARAMS, "missing notification_id");
            };
            match repo::acknowledge_notification(conn, notif_id, now_iso) {
                Ok(_) => RpcResponse::ok(id, json!({ "ok": true })),
                Err(e) => RpcResponse::err(id, -32603, e.to_string()),
            }
        }
        "notification.list" => match repo::list_unread_notifications(conn) {
            Ok(notifications) => RpcResponse::ok(id, json!({ "notifications": notifications })),
            Err(e) => RpcResponse::err(id, -32603, e.to_string()),
        },
        "daemon.shutdown" => {
            // Intentional stop: cancel all active runs so a restart does not
            // reconcile them as crash-orphaned (mirrors the SIGINT/SIGTERM path).
            match repo::cancel_active_runs_on_shutdown(conn, now_iso) {
                Ok(cancelled) => {
                    // Announce the stop before flagging it, so the notification is
                    // queued ahead of the writer's drain window.
                    let notification = RpcNotification::new(
                        "daemon.shutting_down",
                        json!({ "cancelled_runs": cancelled.len() }),
                    );
                    if let Ok(line) = notification.to_ndjson_line() {
                        let _ = notif_tx.send(line);
                    }
                    // Main loop stops the reader, poller and writer once this is set.
                    shutdown_requested.store(true, Ordering::SeqCst);
                    RpcResponse::ok(
                        id,
                        json!({ "cancelled_runs": cancelled, "shutting_down": true }),
                    )
                }
                Err(e) => RpcResponse::err(id, -32603, e.to_string()),
            }
        }
        "project.register" => respond(id, project_register(conn, &req.params, now_iso)),
        "project.list" => respond(id, project_list(conn)),
        "task.create" => respond(id, task_create(conn, &req.params, now_iso)),
        "task.list" => respond(id, task_list(conn, &req.params)),
        "run.get" => respond(id, run_get(conn, &req.params)),
        "run.list" => respond(id, run_list(conn, &req.params)),
        other => RpcResponse::err(
            id,
            ERR_METHOD_NOT_FOUND,
            format!("method not implemented yet: {other}"),
        ),
    }
}

/// Error half of an RPC outcome: JSON-RPC code and message.
type Failure = (i32, String);

fn invalid(msg: impl Into<String>) -> Failure {
    (ERR_INVALID_PARAMS, msg.into())
}

fn store_failure(err: workbench_store::rusqlite::Error) -> Failure {
    (-32603, err.to_string())
}

fn respond(id: Value, outcome: Result<Value, Failure>) -> RpcResponse {
    match outcome {
        Ok(result) => RpcResponse::ok(id, result),
        Err((code, message)) => RpcResponse::err(id, code, message),
    }
}

fn required_str<'a>(params: &'a Value, key: &str) -> Result<&'a str, String> {
    match params.get(key).and_then(Value::as_str) {
        Some(value) if !value.trim().is_empty() => Ok(value),
        _ => Err(format!("{key} is required and must be a non-empty string")),
    }
}

fn optional_str<'a>(params: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match params.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_str()
            .map(Some)
            .ok_or_else(|| format!("{key} must be a string")),
    }
}

fn optional_engine_kind(params: &Value, key: &str) -> Result<Option<EngineKind>, String> {
    optional_str(params, key)?
        .map(|raw| {
            EngineKind::parse(raw).ok_or_else(|| {
                format!("{key} must be one of generic, godot, unreal, android_studio")
            })
        })
        .transpose()
}

/// Catches only the branch names git would misread as options or split apart.
/// Full `git check-ref-format` validation is a separate change.
fn is_plausible_branch(name: &str) -> bool {
    !name.trim().is_empty() && !name.starts_with('-') && !name.contains(char::is_whitespace)
}

fn project_register(conn: &Connection, params: &Value, now_iso: &str) -> Result<Value, Failure> {
    let requested = required_str(params, "root_path").map_err(invalid)?;
    let requested_path = Path::new(requested);
    if !requested_path.is_absolute() || !requested_path.is_dir() {
        return Err(invalid("root_path must be an existing absolute directory"));
    }
    let root = requested_path
        .canonicalize()
        .map_err(|err| invalid(format!("root_path cannot be resolved: {err}")))?;
    if !root.join(".git").exists() {
        return Err(invalid("root_path is not a git repository"));
    }
    let root_path = root.to_string_lossy().into_owned();
    if repo::find_project_by_root_path(conn, &root_path)
        .map_err(store_failure)?
        .is_some()
    {
        return Err(invalid(format!(
            "a project is already registered at {root_path}"
        )));
    }

    let display_name = match optional_str(params, "display_name").map_err(invalid)? {
        Some(name) if !name.trim().is_empty() => name.trim().to_string(),
        _ => root
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("project")
            .to_string(),
    };
    let default_branch = optional_str(params, "default_branch")
        .map_err(invalid)?
        .unwrap_or("main");
    if !is_plausible_branch(default_branch) {
        return Err(invalid("default_branch must be a branch name"));
    }
    let project = Project {
        id: format!("proj_{}", Uuid::new_v4().simple()),
        display_name,
        root_path,
        default_branch: default_branch.to_string(),
        engine_kind: optional_engine_kind(params, "engine_kind")
            .map_err(invalid)?
            .unwrap_or(EngineKind::Generic),
        setup_command: optional_str(params, "setup_command")
            .map_err(invalid)?
            .map(str::to_string),
        created_at: now_iso.to_string(),
        updated_at: now_iso.to_string(),
    };
    repo::insert_project(conn, &project).map_err(store_failure)?;
    Ok(json!({ "project": project }))
}

fn project_list(conn: &Connection) -> Result<Value, Failure> {
    let projects = repo::list_projects(conn).map_err(store_failure)?;
    Ok(json!({ "projects": projects }))
}

fn task_create(conn: &Connection, params: &Value, now_iso: &str) -> Result<Value, Failure> {
    let project_id = required_str(params, "project_id").map_err(invalid)?;
    let title = required_str(params, "title").map_err(invalid)?;
    let prompt = required_str(params, "prompt").map_err(invalid)?;
    let project = repo::get_project(conn, project_id)
        .map_err(store_failure)?
        .ok_or_else(|| (ERR_NOT_FOUND, format!("project not found: {project_id}")))?;
    let base_branch = optional_str(params, "base_branch")
        .map_err(invalid)?
        .unwrap_or(project.default_branch.as_str());
    if !is_plausible_branch(base_branch) {
        return Err(invalid("base_branch must be a branch name"));
    }
    let task = Task {
        id: format!("task_{}", Uuid::new_v4().simple()),
        project_id: project.id.clone(),
        workspace_id: None,
        title: title.to_string(),
        prompt: prompt.to_string(),
        base_branch: base_branch.to_string(),
        engine_profile: optional_engine_kind(params, "engine_profile")
            .map_err(invalid)?
            .unwrap_or(project.engine_kind),
        created_at: now_iso.to_string(),
        updated_at: now_iso.to_string(),
    };
    repo::insert_task(conn, &task).map_err(store_failure)?;
    Ok(json!({ "task": task }))
}

fn task_list(conn: &Connection, params: &Value) -> Result<Value, Failure> {
    let project_id = optional_str(params, "project_id").map_err(invalid)?;
    let tasks = repo::list_tasks(conn, project_id).map_err(store_failure)?;
    Ok(json!({ "tasks": tasks }))
}

fn run_get(conn: &Connection, params: &Value) -> Result<Value, Failure> {
    let run_id = required_str(params, "run_id").map_err(invalid)?;
    let run = repo::get_run(conn, run_id)
        .map_err(store_failure)?
        .ok_or_else(|| (ERR_NOT_FOUND, format!("run not found: {run_id}")))?;
    Ok(json!({ "run": run }))
}

fn run_list(conn: &Connection, params: &Value) -> Result<Value, Failure> {
    let task_id = optional_str(params, "task_id").map_err(invalid)?;
    let runs = repo::list_runs(conn, task_id).map_err(store_failure)?;
    Ok(json!({ "runs": runs }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use workbench_core::{RpcRequest, RpcResponse, ERR_INVALID_PARAMS, ERR_NOT_FOUND};
    use workbench_store::open_in_memory;
    use workbench_store::rusqlite::Connection;

    fn make_conn() -> Connection {
        let conn = open_in_memory().expect("open in-memory db");
        workbench_store::run_migrations(&conn).expect("run migrations");
        conn
    }

    fn insert_event(
        conn: &mut Connection,
        seq: i64,
        run_id: Option<&str>,
        method: &str,
        kind: &str,
        summary: &str,
    ) {
        let run_id_json = run_id
            .map(|s| format!("\"{s}\""))
            .unwrap_or("NULL".to_string());
        let payload = json!({}).to_string();
        let created_at = format!("2026-12-31T{:02}:00:00Z", (seq % 24) as u8);
        conn.execute(
            &format!(
                "INSERT INTO events (seq, run_id, event_method, kind, summary, payload_json, created_at)
                 VALUES ({seq}, {run_id_json}, '{method}', '{kind}', '{summary}', '{payload}', '{created_at}')"
            ),
            [],
        ).unwrap();
    }

    fn make_req(method: &str, params: serde_json::Value) -> RpcRequest {
        RpcRequest {
            jsonrpc: "2.0".to_string(),
            id: json!(1),
            method: method.to_string(),
            params,
        }
    }

    fn dispatch_with_subs(
        conn: &mut Connection,
        req: &RpcRequest,
        subs: &std::sync::Arc<
            std::sync::Mutex<std::collections::HashMap<String, (i64, Option<String>)>>,
        >,
    ) -> (RpcResponse, Vec<String>) {
        let (tx, rx) = std::sync::mpsc::channel();
        let shutdown = AtomicBool::new(false);
        let resp = dispatch(
            conn,
            req,
            std::process::id(),
            "2026-12-31T00:00:00Z",
            "2026-12-31T00:00:00Z",
            subs,
            &tx,
            &shutdown,
        );
        let mut notifs = Vec::new();
        while let Ok(line) = rx.try_recv() {
            notifs.push(line);
        }
        (resp, notifs)
    }

    #[test]
    fn subscribe_returns_subscription_id_and_latest_seq() {
        let mut conn = make_conn();
        insert_event(&mut conn, 1, None, "run.started", "info", "run started");
        insert_event(&mut conn, 2, None, "run.completed", "info", "run completed");

        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let req = make_req("event.subscribe", json!({ "after_seq": 0 }));
        let (resp, notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.result.is_some());
        let result = resp.result.unwrap();
        assert!(result.get("subscription_id").is_some());
        assert_eq!(result["latest_seq"], 2);
        // Should replay both events
        assert_eq!(notifs.len(), 2);
    }

    #[test]
    fn subscribe_replays_events_after_after_seq() {
        let mut conn = make_conn();
        insert_event(&mut conn, 1, None, "run.started", "info", "run started");
        insert_event(&mut conn, 2, None, "run.running", "info", "run running");
        insert_event(&mut conn, 3, None, "run.completed", "info", "run completed");

        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let req = make_req("event.subscribe", json!({ "after_seq": 1 }));
        let (resp, notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.result.is_some());
        // Should replay events with seq > 1 (i.e., 2 and 3)
        assert_eq!(notifs.len(), 2);
    }

    #[test]
    fn subscribe_applies_run_id_filter_to_replay() {
        let mut conn = make_conn();
        // Insert full FK chain: project -> workspace -> task -> run
        let ts = "2026-12-31T00:00:00Z";
        conn.execute(
            "INSERT INTO projects (id, display_name, root_path, default_branch, engine_kind, created_at, updated_at)
             VALUES ('p1', 'Test', '/tmp/test', 'main', 'generic', ?1, ?1)",
            [ts],
        ).unwrap();
        conn.execute(
            "INSERT INTO workspaces (id, project_id, branch_name, worktree_path, engine_profile, created_at, updated_at)
             VALUES ('w1', 'p1', 'wb/test', '/tmp/wt/test', 'generic', ?1, ?1)",
            [ts],
        ).unwrap();
        conn.execute(
            "INSERT INTO tasks (id, project_id, workspace_id, title, prompt, base_branch, engine_profile, created_at, updated_at)
             VALUES ('t1', 'p1', 'w1', 'Test Task', 'Do work', 'main', 'generic', ?1, ?1)",
            [ts],
        ).unwrap();
        conn.execute(
            "INSERT INTO runs (id, task_id, workspace_id, adapter_id, adapter_tier, state, created_at, updated_at)
             VALUES ('run-a', 't1', 'w1', 'fake', 'fake', 'done', ?1, ?1)",
            [ts],
        ).unwrap();
        conn.execute(
            "INSERT INTO runs (id, task_id, workspace_id, adapter_id, adapter_tier, state, created_at, updated_at)
             VALUES ('run-b', 't1', 'w1', 'fake', 'fake', 'done', ?1, ?1)",
            [ts],
        ).unwrap();
        insert_event(
            &mut conn,
            1,
            Some("run-a"),
            "run.started",
            "info",
            "run a started",
        );
        insert_event(
            &mut conn,
            2,
            Some("run-b"),
            "run.started",
            "info",
            "run b started",
        );
        insert_event(
            &mut conn,
            3,
            Some("run-a"),
            "run.completed",
            "info",
            "run a completed",
        );

        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let req = make_req(
            "event.subscribe",
            json!({ "after_seq": 0, "run_id": "run-a" }),
        );
        let (resp, notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.result.is_some());
        // Should only replay events for run-a (seq 1 and 3)
        assert_eq!(notifs.len(), 2);
        for line in &notifs {
            let notif: serde_json::Value = serde_json::from_str(line).unwrap();
            assert_eq!(notif["params"]["event"]["run_id"], "run-a");
        }
    }

    #[test]
    fn subscribe_advances_cursor_after_replay() {
        let mut conn = make_conn();
        insert_event(&mut conn, 1, None, "run.started", "info", "run started");
        insert_event(&mut conn, 2, None, "run.running", "info", "run running");
        insert_event(&mut conn, 3, None, "run.completed", "info", "run completed");

        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let req = make_req("event.subscribe", json!({ "after_seq": 0 }));
        let (resp, _notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.result.is_some());
        let sub_id = resp.result.unwrap()["subscription_id"]
            .as_str()
            .unwrap()
            .to_string();

        // Check cursor was advanced to max replayed seq (3)
        let subs_locked = subs.lock().unwrap();
        let (cursor, _filter) = subs_locked.get(&sub_id).unwrap();
        assert_eq!(*cursor, 3);
    }

    #[test]
    fn unsubscribe_removes_subscription_and_returns_ok() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));

        // First subscribe
        let req = make_req("event.subscribe", json!({ "after_seq": 0 }));
        let (resp, _notifs) = dispatch_with_subs(&mut conn, &req, &subs);
        let sub_id = resp.result.unwrap()["subscription_id"]
            .as_str()
            .unwrap()
            .to_string();

        // Then unsubscribe
        let req = make_req("event.unsubscribe", json!({ "subscription_id": sub_id }));
        let (resp, _notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.result.is_some());
        let result = resp.result.unwrap();
        assert_eq!(result["subscription_id"], sub_id);
        assert_eq!(result["unsubscribed"], true);

        // Subscription should be gone
        let subs_locked = subs.lock().unwrap();
        assert!(!subs_locked.contains_key(&sub_id));
    }

    #[test]
    fn unsubscribe_unknown_id_returns_not_found() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));

        let req = make_req(
            "event.unsubscribe",
            json!({ "subscription_id": "unknown-id" }),
        );
        let (resp, _notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.error.is_some());
        let err = resp.error.unwrap();
        assert_eq!(err.code, ERR_NOT_FOUND);
    }

    #[test]
    fn subscribe_negative_after_seq_returns_invalid_params() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));

        let req = make_req("event.subscribe", json!({ "after_seq": -1 }));
        let (resp, _notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.error.is_some());
        let err = resp.error.unwrap();
        assert_eq!(err.code, ERR_INVALID_PARAMS);
    }

    #[test]
    fn unsubscribe_missing_subscription_id_returns_invalid_params() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));

        let req = make_req("event.unsubscribe", json!({}));
        let (resp, _notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.error.is_some());
        let err = resp.error.unwrap();
        assert_eq!(err.code, ERR_INVALID_PARAMS);
    }

    #[test]
    fn daemon_shutdown_sets_flag_and_emits_notification() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let (tx, rx) = std::sync::mpsc::channel();
        let shutdown = AtomicBool::new(false);
        let req = make_req("daemon.shutdown", json!({}));
        let resp = dispatch(
            &mut conn,
            &req,
            std::process::id(),
            "2026-12-31T00:00:00Z",
            "2026-12-31T00:00:00Z",
            &subs,
            &tx,
            &shutdown,
        );

        assert!(resp.result.is_some());
        assert_eq!(resp.result.unwrap()["shutting_down"], true);
        assert!(shutdown.load(Ordering::SeqCst));
        let line = rx.try_recv().expect("shutdown notification queued");
        let notif: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(notif["method"], "daemon.shutting_down");
    }

    #[test]
    fn dispatch_guarded_turns_panic_into_internal_error() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let (tx, _rx) = std::sync::mpsc::channel();
        let shutdown = AtomicBool::new(false);
        let req = make_req("daemon.test_panic", json!({}));
        let resp = dispatch_guarded(
            &mut conn,
            &req,
            std::process::id(),
            "2026-12-31T00:00:00Z",
            "2026-12-31T00:00:00Z",
            &subs,
            &tx,
            &shutdown,
        );
        assert!(resp.result.is_none());
        let err = resp.error.expect("panic must produce an error reply");
        assert_eq!(err.code, ERR_INTERNAL);
        assert_eq!(resp.id, json!(1));

        // The connection stays usable after the panic.
        let ping = make_req("daemon.ping", json!({}));
        let ok = dispatch_guarded(
            &mut conn,
            &ping,
            std::process::id(),
            "2026-12-31T00:00:00Z",
            "2026-12-31T00:00:00Z",
            &subs,
            &tx,
            &shutdown,
        );
        assert!(ok.result.is_some());
    }

    #[test]
    fn subscribe_replays_beyond_one_page() {
        let mut conn = make_conn();
        for seq in 1..=250 {
            insert_event(&mut conn, seq, None, "run.state_changed", "state", "tick");
        }
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let req = make_req("event.subscribe", json!({ "after_seq": 0 }));
        let (resp, notifs) = dispatch_with_subs(&mut conn, &req, &subs);

        assert!(resp.result.is_some());
        assert_eq!(
            notifs.len(),
            250,
            "all events must be replayed, not just the first page"
        );
        let sub_id = resp.result.unwrap()["subscription_id"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(subs.lock().unwrap().get(&sub_id).unwrap().0, 250);
    }

    #[test]
    fn live_delivery_sends_each_event_once_per_subscription() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        let req = make_req("event.subscribe", json!({ "after_seq": 0 }));
        let _ = dispatch_with_subs(&mut conn, &req, &subs);

        for seq in 1..=150 {
            insert_event(&mut conn, seq, None, "run.state_changed", "state", "tick");
        }
        let (tx, rx) = std::sync::mpsc::channel();
        deliver_live_events(&conn, &subs, &tx);
        assert_eq!(rx.try_iter().count(), 150);

        // Nothing new: nothing sent.
        deliver_live_events(&conn, &subs, &tx);
        assert_eq!(rx.try_iter().count(), 0);

        // Only the two new events are sent.
        insert_event(&mut conn, 151, None, "run.state_changed", "state", "tick");
        insert_event(&mut conn, 152, None, "run.state_changed", "state", "tick");
        deliver_live_events(&conn, &subs, &tx);
        assert_eq!(rx.try_iter().count(), 2);
    }

    #[test]
    fn filtered_subscription_still_advances_cursor_past_skipped_events() {
        let mut conn = make_conn();
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        // run_id filter that matches none of the events below (they have no run).
        let req = make_req(
            "event.subscribe",
            json!({ "after_seq": 0, "run_id": "run-missing" }),
        );
        let (resp, _) = dispatch_with_subs(&mut conn, &req, &subs);
        let sub_id = resp.result.unwrap()["subscription_id"]
            .as_str()
            .unwrap()
            .to_string();

        for seq in 1..=5 {
            insert_event(&mut conn, seq, None, "run.state_changed", "state", "tick");
        }
        let (tx, rx) = std::sync::mpsc::channel();
        deliver_live_events(&conn, &subs, &tx);

        assert_eq!(rx.try_iter().count(), 0, "filter excludes every event");
        assert_eq!(subs.lock().unwrap().get(&sub_id).unwrap().0, 5);
    }
    fn fake_repo(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("gantry-{tag}-{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(dir.join(".git")).expect("create fake repo");
        dir.canonicalize().expect("canonicalize fake repo")
    }

    fn rpc(conn: &mut Connection, method: &str, params: serde_json::Value) -> RpcResponse {
        let subs = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new()));
        dispatch_with_subs(conn, &make_req(method, params), &subs).0
    }

    fn result_of(resp: RpcResponse) -> serde_json::Value {
        resp.result.expect("expected a result")
    }

    fn error_code(resp: &RpcResponse) -> Option<i32> {
        resp.error.as_ref().map(|err| err.code)
    }

    #[test]
    fn project_register_stores_canonical_path_and_lists_it() {
        let mut conn = make_conn();
        let repo_dir = fake_repo("register");
        let root = repo_dir.to_string_lossy().into_owned();

        let project = result_of(rpc(
            &mut conn,
            "project.register",
            json!({ "root_path": root }),
        ))["project"]
            .clone();
        assert_eq!(project["root_path"], json!(root));
        assert_eq!(project["default_branch"], json!("main"));
        assert_eq!(project["engine_kind"], json!("generic"));

        let listed = result_of(rpc(&mut conn, "project.list", json!({})));
        assert_eq!(listed["projects"].as_array().unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&repo_dir);
    }

    #[test]
    fn project_register_rejects_relative_non_git_and_duplicate_paths() {
        let mut conn = make_conn();
        let plain = std::env::temp_dir().join(format!("gantry-plain-{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&plain).expect("create plain dir");
        let repo_dir = fake_repo("duplicate");

        let relative = rpc(
            &mut conn,
            "project.register",
            json!({ "root_path": "relative/path" }),
        );
        assert_eq!(error_code(&relative), Some(ERR_INVALID_PARAMS));

        let not_git = rpc(
            &mut conn,
            "project.register",
            json!({ "root_path": plain.to_string_lossy() }),
        );
        assert_eq!(error_code(&not_git), Some(ERR_INVALID_PARAMS));

        let params = json!({ "root_path": repo_dir.to_string_lossy() });
        assert!(rpc(&mut conn, "project.register", params.clone())
            .result
            .is_some());
        let duplicate = rpc(&mut conn, "project.register", params);
        assert_eq!(error_code(&duplicate), Some(ERR_INVALID_PARAMS));

        let _ = std::fs::remove_dir_all(&plain);
        let _ = std::fs::remove_dir_all(&repo_dir);
    }

    #[test]
    fn task_create_inherits_project_defaults_and_rejects_unknown_project() {
        let mut conn = make_conn();
        let repo_dir = fake_repo("task");
        let project = result_of(rpc(
            &mut conn,
            "project.register",
            json!({
                "root_path": repo_dir.to_string_lossy(),
                "default_branch": "trunk",
                "engine_kind": "godot",
            }),
        ))["project"]
            .clone();
        let project_id = project["id"].as_str().unwrap().to_string();

        let task = result_of(rpc(
            &mut conn,
            "task.create",
            json!({ "project_id": project_id, "title": "Fix camera", "prompt": "Clamp delta" }),
        ))["task"]
            .clone();
        assert_eq!(task["base_branch"], json!("trunk"));
        assert_eq!(task["engine_profile"], json!("godot"));

        let unknown = rpc(
            &mut conn,
            "task.create",
            json!({ "project_id": "proj_missing", "title": "x", "prompt": "y" }),
        );
        assert_eq!(error_code(&unknown), Some(ERR_NOT_FOUND));

        let listed = result_of(rpc(
            &mut conn,
            "task.list",
            json!({ "project_id": project_id }),
        ));
        assert_eq!(listed["tasks"].as_array().unwrap().len(), 1);

        let _ = std::fs::remove_dir_all(&repo_dir);
    }

    #[test]
    fn run_get_and_list_return_persisted_runs() {
        use workbench_core::RunState;
        use workbench_store::{AdapterTier, CacheMode, Run, Workspace, WorkspaceStatus};

        let mut conn = make_conn();
        let repo_dir = fake_repo("runs");
        let project_id = result_of(rpc(
            &mut conn,
            "project.register",
            json!({ "root_path": repo_dir.to_string_lossy() }),
        ))["project"]["id"]
            .as_str()
            .unwrap()
            .to_string();
        let task_id = result_of(rpc(
            &mut conn,
            "task.create",
            json!({ "project_id": project_id, "title": "t", "prompt": "p" }),
        ))["task"]["id"]
            .as_str()
            .unwrap()
            .to_string();

        // No RPC creates workspaces or runs yet, so seed the rows directly.
        let now = "2026-12-31T00:00:00Z";
        repo::insert_workspace(
            &conn,
            &Workspace {
                id: "ws_1".into(),
                project_id: project_id.clone(),
                branch_name: "task/1".into(),
                worktree_path: "/tmp/gantry-ws-1".into(),
                base_commit: None,
                engine_profile: EngineKind::Generic,
                cache_mode: CacheMode::Isolated,
                status: WorkspaceStatus::Ready,
                created_at: now.into(),
                updated_at: now.into(),
            },
        )
        .expect("insert workspace");
        repo::insert_run(
            &conn,
            &Run {
                id: "run_1".into(),
                task_id: task_id.clone(),
                workspace_id: "ws_1".into(),
                adapter_id: "fake".into(),
                adapter_tier: AdapterTier::Fake,
                routing_rule_id: None,
                active_profile_id: None,
                state: RunState::Queued,
                state_reason: None,
                exit_code: None,
                pid: None,
                started_at: None,
                finished_at: None,
                created_at: now.into(),
                updated_at: now.into(),
            },
        )
        .expect("insert run");

        let run = result_of(rpc(&mut conn, "run.get", json!({ "run_id": "run_1" })))["run"].clone();
        assert_eq!(run["state"], json!("queued"));
        assert_eq!(run["adapter_tier"], json!("fake"));

        let runs = result_of(rpc(&mut conn, "run.list", json!({ "task_id": task_id })));
        assert_eq!(runs["runs"].as_array().unwrap().len(), 1);

        let missing = rpc(&mut conn, "run.get", json!({ "run_id": "run_nope" }));
        assert_eq!(error_code(&missing), Some(ERR_NOT_FOUND));

        let _ = std::fs::remove_dir_all(&repo_dir);
    }
}
