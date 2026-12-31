mod dispatcher;

use std::io::{self, BufRead, Write};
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
    let mut conn = match db_arg.as_deref() {
        Some(path) => open_and_migrate(path).expect("open and migrate sqlite db"),
        None => open_in_memory().expect("open in-memory sqlite db"),
    };

    let started_at = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let reconciled = repo::reconcile_orphaned_runs(&mut conn, &started_at).unwrap_or_default();
    if !reconciled.is_empty() {
        eprintln!("reconciled {} orphaned run(s) to failed", reconciled.len());
    }

    let pid = std::process::id();
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line in stdin.lock().lines() {
        let raw = line?;
        if raw.trim().is_empty() {
            continue;
        }
        let resp = match serde_json::from_str::<RpcRequest>(&raw) {
            Ok(req) => {
                // `now_iso` is recomputed per request so state transitions and audit
                // events carry the real wall-clock time, not the process start time.
                let now_iso = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
                dispatcher::dispatch(&mut conn, &req, pid, &started_at, &now_iso)
            }
            Err(err) => RpcResponse::err(
                serde_json::Value::Null,
                ERR_PARSE,
                format!("parse error: {err}"),
            ),
        };
        let encoded = serde_json::to_string(&resp)?;
        writeln!(out, "{encoded}")?;
        out.flush()?;
    }

    Ok(())
}
