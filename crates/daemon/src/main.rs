mod dispatcher;

use std::io::{self, BufRead, Write};
use std::sync::{Arc, atomic::{AtomicBool, Ordering}, Mutex};
use workbench_core::{RpcRequest, RpcResponse, ERR_PARSE};
use workbench_store::{open_and_migrate, open_in_memory, repo};

/// Entry point for `workbench-daemon` (Gantry background orchestrator).
/// Runs startup crash reconciliation immediately after opening SQLite, then serves
/// newline-delimited JSON-RPC 2.0 frames over stdio for deterministic local testing.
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
            if let Ok(cancelled) = repo::cancel_active_runs_on_shutdown(&mut locked_conn, &now_iso) {
                eprintln!("graceful shutdown: cancelled {} active run(s)", cancelled.len());
            }
        }
    }).expect("Failed to set Ctrl+C handler");

    // Startup reconciliation of crash-orphaned runs
    let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let reconciled = repo::reconcile_orphaned_runs(&mut conn.lock().unwrap(), &now_iso).unwrap_or_default();
    if !reconciled.is_empty() {
        eprintln!("reconciled {} orphaned run(s) to failed", reconciled.len());
    }

    let pid = std::process::id();
    let started_at = now_iso.clone();
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    // Main RPC dispatch loop - exits cleanly on signal
    for line in stdin.lock().lines() {
        if shutdown_requested.load(Ordering::SeqCst) {
            eprintln!("daemon shutdown signal received, exiting RPC loop");
            break;
        }
        let raw = line?;
        if raw.trim().is_empty() {
            continue;
        }
        let resp = {
            // Lock connection only for the duration of this request
            let mut locked_conn = conn.lock().expect("connection poisoned");
            let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
            match serde_json::from_str::<RpcRequest>(&raw) {
                Ok(req) => dispatcher::dispatch(&mut locked_conn, &req, pid, &started_at, &now_iso),
                Err(err) => RpcResponse::err(
                    serde_json::Value::Null,
                    ERR_PARSE,
                    format!("parse error: {err}"),
                ),
            }
        };
        let encoded = serde_json::to_string(&resp)?;
        writeln!(out, "{encoded}")?;
        out.flush()?;
    }

    Ok(())
}