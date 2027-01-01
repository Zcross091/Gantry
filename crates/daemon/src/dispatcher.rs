use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use uuid::Uuid;
use workbench_core::{
    RpcNotification, RpcRequest, RpcResponse, RunState, ERR_INVALID_PARAMS, ERR_INVALID_TRANSITION,
    ERR_METHOD_NOT_FOUND, ERR_NOT_FOUND, PROTOCOL_VERSION,
};
use workbench_store::repo;
use workbench_store::rusqlite::Connection;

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
            let active_runs: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM runs WHERE state IN ('running','waiting_input','needs_approval')",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let queued_runs: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM runs WHERE state = 'queued'",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            RpcResponse::ok(
                id,
                json!({
                    "active_runs": active_runs,
                    "queued_runs": queued_runs,
                }),
            )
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
        other => RpcResponse::err(
            id,
            ERR_METHOD_NOT_FOUND,
            format!("method not implemented yet: {other}"),
        ),
    }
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
}
