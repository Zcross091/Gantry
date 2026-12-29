# Spike 4a: PTY Spawn and Read/Write (`portable-pty`)

- **Status:** Blocked on target platforms — test plan ready (cannot execute macOS or Windows in this Linux container)
- **Date:** 2026-12-28
- **Environment available:** Linux x86_64 (`4.19.0-gvisor`), no `rustc`/`cargo`, no macOS, no Windows

## Goal

Confirm that Rust's `portable-pty` crate can reliably spawn an interactive shell/agent subprocess, read streaming output without deadlocking, write keystrokes, resize the terminal cleanly (`cols`/`rows`), and terminate the child cleanly on both **macOS** and **Windows** (ConPTY).

## What We Tried

- Checked the local environment (`uname -a`, `which rustc cargo`). Neither macOS, Windows, nor a Rust toolchain is available in this container.
- No fake PTY test results were fabricated.

## What Worked

- Confirming the architecture contract in Step 1: PTY output stays **ephemeral / ring-buffered** (`terminal.output` with base64 chunks) rather than written byte-for-byte into SQLite, keeping the database lean regardless of terminal noise.
- Defining the Tier 3 `AdapterMode::Pty` fallback inside `crates/adapters/src/lib.rs`.

## What Failed / Could Not Be Verified

- Could **not** compile or execute `portable-pty` on macOS (POSIX PTY) or Windows (ConPTY).
- Could **not** verify ConPTY shutdown/EOF ordering, multi-byte UTF-8 boundary splitting across read chunks, or `resize()` latency under xterm.js rapid window dragging.
- Could **not** verify whether killing a `portable-pty` master cleanly terminates nested child processes on Windows without an explicit Job Object.

## Recommendation

1. Keep `portable-pty` strictly as **Priority 3 (last resort)** behind ACP and structured/headless CLI modes.
2. Before Phase 1 terminal work, run a small standalone Rust harness on **both** a real macOS machine and a real Windows machine verifying:
   - Spawn `zsh`/`bash` (macOS) and `cmd.exe`/`powershell.exe` (Windows) with `cwd = worktree_path`.
   - Non-blocking reader thread sending `Vec<u8>` chunks to an `mpsc` channel while writer handles `terminal.write` and `resize` concurrently (preventing classic master-fd deadlock).
   - UTF-8-safe forwarding via base64 inside `terminal.output`.
   - Clean exit detection + process-tree teardown (macOS process group / Windows Job Object).
3. Record exact `portable-pty` crate version and any Windows ConPTY quirks once tested on real hardware.
