mod dispatcher;

use std::io::{self, BufRead, Write};
use std::sync::{Arc, Mutex};
use std::thread;
use workbench_core::{RpcRequest, RpcResponse, ERR_PARSE};
use workbench_store::{open_and_migrate, open_in_memory, repo};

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
    // Arc<Mutex<Connection>> so worker threads can run one request at a time on
    // the shared SQLite handle without blocking the stdin reader.
    let conn = Arc::new(Mutex::new(conn));

    let started_at = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let now_iso = started_at.clone();
    let reconciled = repo::reconcile_orphaned_runs(&mut conn.lock().unwrap(), &now_iso).unwrap_or_default();
    if !reconciled.is_empty() {
        eprintln!("reconciled {} orphaned run(s) to failed", reconciled.len());
    }

    let pid = std::process::id();

    // Out-of-band channel: reader thread spawns a worker per request; each worker
    // holds the connection lock while dispatching and encodes the response.
    let (tx, rx) = std::sync::mpsc::channel::<String>();

    // Reader thread: reads stdin line-by-line, spawns one worker thread per frame.
    {
        let tx_clone = tx.clone();
        thread::spawn(move || {
            let stdin = io::stdin();
            for line in stdin.lock().lines() {
                let Ok(raw) = line else { break };
                if raw.trim().is_empty() {
                    continue;
                }
                let conn_thread = conn.clone();
                let tx_item = tx_clone.clone();
                let started_at = started_at.clone();
                thread::spawn(move || {
                    let resp = match serde_json::from_str::<RpcRequest>(&raw) {
                        Ok(req) => {
                            let mut locked_conn = conn_thread.lock().expect("connection poisoned");
                            // Recompute wall-clock time per request so audit events
                            // reflect when the call actually ran, not process start.
                            let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
                            dispatcher::dispatch(&mut locked_conn, &req, pid, &started_at, &now_iso)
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
                        return;
                    }
                });
            }
            // Drop the shared clone so the writer knows all workers are done.
            drop(tx_clone);
        });
    }

    // Writer loop: serialize responses to stdout one JSON line at a time.
    let stdout = io::stdout();
    let mut out = stdout.lock();
    for encoded in rx {
        writeln!(out, "{encoded}")?;
        out.flush()?;
    }

    Ok(())
}