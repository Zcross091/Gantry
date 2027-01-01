mod dispatcher;

use dispatcher::SubscriptionRegistry;
use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;
use std::time::Duration;
use workbench_core::{RpcNotification, RpcRequest, RpcResponse, ERR_PARSE};
use workbench_store::{models::Event, open_and_migrate, open_in_memory, repo};

/// Entry point for `workbench-daemon` (Gantry background orchestrator).
/// Runs startup crash reconciliation immediately after opening SQLite, then serves
/// newline-delimited JSON-RPC 2.0 frames over stdio for deterministic local testing.
///
/// Each RPC request is dispatched on its own thread (via a channel) so a slow or
/// long-running call (e.g. `event.replay` over a large window, or a future network
/// RPC method) no longer blocks the stdin read loop or other in-flight requests.
/// Responses are written back to stdout under a single writer lock, one JSON line
/// per request, preserving JSON-RPC ordering with respect to each request's reply.
///
/// Platform-specific local socket transport (macOS Unix domain socket with 0600 mode
/// and Windows SID-restricted named pipe) will attach to `dispatcher::dispatch` once
/// verified on target macOS and Windows hosts (see docs/architecture.md Section 5).
fn main() -> io::Result<()> {
    let db_arg = std::env::args().nth(1);
    let conn = match db_arg.as_deref() {
        Some(path) => open_and_migrate(path).expect("open and migrate sqlite db"),
        None => open_in_memory().expect("open in-memory sqlite db"),
    };
    let conn = Arc::new(Mutex::new(conn));

    // Set up graceful shutdown handler for SIGINT/Ctrl+C and SIGTERM (via ctrlc termination feature)
    let shutdown_requested = Arc::new(AtomicBool::new(false));
    let shutdown_for_handler = shutdown_requested.clone();
    let conn_for_handler = conn.clone();

    ctrlc::set_handler(move || {
        shutdown_for_handler.store(true, Ordering::SeqCst);
        let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
        if let Ok(mut locked_conn) = conn_for_handler.lock() {
            if let Ok(cancelled) = repo::cancel_active_runs_on_shutdown(&mut locked_conn, &now_iso)
            {
                eprintln!(
                    "graceful shutdown: cancelled {} active run(s)",
                    cancelled.len()
                );
            }
        }
    })
    .expect("Failed to set Ctrl+C handler");

    // Startup reconciliation of crash-orphaned runs
    let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    // A failure here means the database is not in a state the daemon understands, so
    // refuse to start rather than serve requests against it.
    let reconciled = repo::reconcile_orphaned_runs(&mut conn.lock().unwrap(), &now_iso)
        .map_err(|e| io::Error::other(format!("startup reconciliation failed: {e}")))?;
    if !reconciled.is_empty() {
        eprintln!("reconciled {} orphaned run(s) to failed", reconciled.len());
    }

    let pid = std::process::id();
    let started_at = now_iso.clone();

    // Shared subscription registry: maps subscription_id -> (cursor, run_id_filter)
    // cursor is the last event seq delivered to this subscriber (advanced on replay and live)
    let subscriptions: SubscriptionRegistry = Arc::new(Mutex::new(HashMap::new()));

    // Channel for the event poller to send notifications to the writer thread
    let (notif_tx, notif_rx) = std::sync::mpsc::channel::<String>();

    // Out-of-band channel: reader thread spawns a worker per request; each worker
    // holds the connection lock while dispatching and encodes the response.
    let (tx, rx) = std::sync::mpsc::channel::<String>();

    // Event poller thread: polls the events table for new events and sends notifications
    // to all active subscribers.
    {
        let conn_poller = conn.clone();
        let subscriptions_poller = subscriptions.clone();
        let notif_tx_poller = notif_tx.clone();
        let shutdown_poller = shutdown_requested.clone();

        thread::spawn(move || {
            let mut last_known_seq: i64 = 0;
            // Initialize last_known_seq to current max seq
            if let Ok(locked_conn) = conn_poller.lock() {
                if let Ok(seq) =
                    locked_conn
                        .query_row("SELECT COALESCE(MAX(seq), 0) FROM events", [], |r| r.get(0))
                {
                    last_known_seq = seq;
                }
            }

            while !shutdown_poller.load(Ordering::SeqCst) {
                thread::sleep(Duration::from_millis(100));

                // Check for new events
                let new_events: Vec<Event> = {
                    if let Ok(locked_conn) = conn_poller.lock() {
                        repo::events_after_seq(&locked_conn, last_known_seq, 100)
                            .unwrap_or_default()
                    } else {
                        continue;
                    }
                };

                if new_events.is_empty() {
                    continue;
                }

                // Update last_known_seq to the highest seq we've seen
                if let Some(last_event) = new_events.last() {
                    last_known_seq = last_event.seq;
                }

                // Get current subscriptions
                let current_subscriptions = {
                    let subs_lock = subscriptions_poller.lock().unwrap();
                    subs_lock.clone()
                };

                // Send notifications to each subscriber
                for event in &new_events {
                    for (sub_id, (cursor, run_id_filter)) in &current_subscriptions {
                        // Check if this event should be sent to this subscriber
                        if event.seq <= *cursor {
                            continue;
                        }
                        if let Some(filter) = run_id_filter {
                            if event.run_id.as_deref() != Some(filter) {
                                continue;
                            }
                        }

                        // Create notification payload
                        let notification = RpcNotification::new(
                            "event",
                            serde_json::json!({
                                "subscription_id": sub_id,
                                "event": {
                                    "seq": event.seq,
                                    "run_id": event.run_id,
                                    "event_method": event.event_method,
                                    "kind": event.kind,
                                    "summary": event.summary,
                                    "payload_json": event.payload_json,
                                    "created_at": event.created_at,
                                }
                            }),
                        );

                        // Try to send notification
                        if let Ok(line) = notification.to_ndjson_line() {
                            let _ = notif_tx_poller.send(line);
                        }
                    }
                }
            }
        });
    }

    // Reader thread: reads stdin line-by-line, spawns one worker thread per frame.
    {
        let tx_clone = tx.clone();
        let shutdown_for_reader = shutdown_requested.clone();
        let subscriptions_reader = subscriptions.clone();
        let notif_tx_reader = notif_tx.clone();

        thread::spawn(move || {
            let stdin = io::stdin();
            for line in stdin.lock().lines() {
                if shutdown_for_reader.load(Ordering::SeqCst) {
                    break;
                }
                let Ok(raw) = line else { break };
                if raw.trim().is_empty() {
                    continue;
                }
                let conn_thread = conn.clone();
                let tx_item = tx_clone.clone();
                let started_at = started_at.clone();
                let subscriptions_worker = subscriptions_reader.clone();
                let notif_tx_worker = notif_tx_reader.clone();

                thread::spawn(move || {
                    let resp = match serde_json::from_str::<RpcRequest>(&raw) {
                        Ok(req) => {
                            let mut locked_conn = conn_thread.lock().expect("connection poisoned");
                            // Recompute wall-clock time per request so audit events
                            // reflect when the call actually ran, not process start.
                            let now_iso =
                                chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
                            dispatcher::dispatch(
                                &mut locked_conn,
                                &req,
                                pid,
                                &started_at,
                                &now_iso,
                                &subscriptions_worker,
                                &notif_tx_worker,
                            )
                        }
                        Err(err) => RpcResponse::err(
                            serde_json::Value::Null,
                            ERR_PARSE,
                            format!("parse error: {err}"),
                        ),
                    };
                    let encoded = match serde_json::to_string(&resp) {
                        Ok(encoded) => encoded,
                        Err(err) => {
                            eprintln!("failed to encode response: {err}");
                            return;
                        }
                    };
                    if tx_item.send(encoded).is_err() {
                        // Main writer has exited; stop.
                    }
                });
            }
            // Drop the shared clone so the writer knows all workers are done.
            drop(tx_clone);
        });
    }

    // Writer loop: serialize responses AND notifications to stdout one JSON line at a time.
    let stdout = io::stdout();
    let mut out = stdout.lock();

    // We need to merge rx (responses) and notif_rx (notifications) into a single stream
    // Use a crossbeam select or just poll both channels
    loop {
        // Try to receive from response channel first
        let response_result = rx.try_recv();
        let notification_result = notif_rx.try_recv();

        match (response_result, notification_result) {
            (Ok(encoded), Ok(notif)) => {
                // Both available, write response first then notification
                writeln!(out, "{encoded}")?;
                out.flush()?;
                write!(out, "{notif}")?;
                out.flush()?;
            }
            (Ok(encoded), Err(_)) => {
                writeln!(out, "{encoded}")?;
                out.flush()?;
            }
            (Err(_), Ok(notif)) => {
                write!(out, "{notif}")?;
                out.flush()?;
            }
            (
                Err(std::sync::mpsc::TryRecvError::Empty),
                Err(std::sync::mpsc::TryRecvError::Empty),
            ) => {
                // Both empty, check if we should exit
                if shutdown_requested.load(Ordering::SeqCst) {
                    // Wait a bit for any final messages
                    thread::sleep(Duration::from_millis(50));
                    // Try one more time
                    if rx.try_recv().is_err() && notif_rx.try_recv().is_err() {
                        break;
                    }
                } else {
                    thread::sleep(Duration::from_millis(10));
                }
            }
            (
                Err(std::sync::mpsc::TryRecvError::Disconnected),
                Err(std::sync::mpsc::TryRecvError::Disconnected),
            ) => {
                // Both channels disconnected, we're done
                break;
            }
            (Err(std::sync::mpsc::TryRecvError::Disconnected), Err(_)) => {
                // Response channel disconnected, only notifications remain
                // Continue loop to drain notifications
            }
            (Err(_), Err(std::sync::mpsc::TryRecvError::Disconnected)) => {
                // Notification channel disconnected, only responses remain
                // Continue loop to drain responses
            }
        }
    }

    Ok(())
}
