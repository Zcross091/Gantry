use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use uuid::Uuid;
use workbench_core::{
    RpcNotification, RpcRequest, RpcResponse, RunState, ERR_INVALID_PARAMS, ERR_INVALID_TRANSITION,
    ERR_METHOD_NOT_FOUND, ERR_NOT_FOUND, PROTOCOL_VERSION,
};
use workbench_store::repo;
use workbench_store::rusqlite::Connection;

/// Dispatches a single JSON-RPC 2.0 request line against the daemon SQLite store.
/// Note: Local OS socket listener binding (Unix domain socket 0600 on macOS,
/// SID-restricted named pipe on Windows) is isolated in `main.rs` pending
/// target-platform verification listed in docs/architecture.md Section 5.
pub fn dispatch(
    conn: &mut Connection,
    req: &RpcRequest,
    daemon_pid: u32,
    started_at: &str,
    now_iso: &str,
    subscriptions: &Arc<Mutex<HashMap<String, (std::sync::mpsc::Sender<RpcNotification>, i64, Option<String>)>>>,
    notif_tx: &std::sync::mpsc::Sender<String>,
) -> RpcResponse {
    let id = req.id.clone();

    match req.method.as_str() {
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
                .query_row("SELECT COUNT(*) FROM runs WHERE state = 'queued'", [], |r| r.get(0))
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

            // Create a channel for this subscription to receive notifications
            let (notif_sender, _notif_receiver) = std::sync::mpsc::channel::<RpcNotification>();

            // Register the subscription
            {
                let mut subs = subscriptions.lock().unwrap();
                subs.insert(subscription_id.clone(), (notif_sender, after_seq, run_id_filter));
            }

            // Immediately replay any events that occurred after after_seq
            let replay_events = match repo::events_after_seq(conn, after_seq, 100) {
                Ok(events) => events,
                Err(e) => {
                    eprintln!("Failed to replay events for subscription {}: {}", subscription_id, e);
                    vec![]
                }
            };

            // Send replay events as notifications
            for event in &replay_events {
                let notification = RpcNotification::new(
                    "event",
                    json!({
                        "subscription_id": &subscription_id,
                        "event": {
                            "seq": event.seq,
                            "run_id": event.run_id,
                            "event_method": event.event_method,
                            "kind": event.kind,
                            "summary": event.summary,
                            "payload_json": event.payload_json,
                            "created_at": event.created_at,
                        },
                        "replay": true,
                    }),
                );

                if let Ok(line) = notification.to_ndjson_line() {
                    let _ = notif_tx.send(line);
                }
            }

            RpcResponse::ok(id, json!({ "subscription_id": subscription_id, "latest_seq": latest_seq }))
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
                Ok(seq) => RpcResponse::ok(id, json!({ "run_id": run_id, "state": "cancelled", "seq": seq })),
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
                Ok(cancelled) => RpcResponse::ok(
                    id,
                    json!({ "cancelled_runs": cancelled, "shutting_down": true }),
                ),
                Err(e) => RpcResponse::err(id, -32603, e.to_string()),
            }
        }
        other => RpcResponse::err(id, ERR_METHOD_NOT_FOUND, format!("method not implemented yet: {other}")),
    }
}
