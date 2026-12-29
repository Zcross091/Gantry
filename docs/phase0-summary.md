# Workbench — Phase 0 Summary

**Date:** 2026-12-28  
**Phase Status:** Steps 1–4 complete in design/prototype scope. **Stopped before Phase 1.**

## What Is Decided

1. **Process boundary & ownership:** Separate `workbench-daemon` Rust binary owns active runs, git worktrees, SQLite writes, and the model router. The Tauri 2 UI (React + TypeScript + Vite + xterm.js) is a thin, restartable client.
2. **Local IPC protocol:** Newline-delimited JSON-RPC 2.0 (`\n`-delimited UTF-8) over Unix domain socket (macOS) or named pipe (Windows). Persisted events carry strictly monotonic `seq` integers for gap-free replay after window close or reload.
3. **Run state machine:** 7 states (`queued`, `running`, `waiting_input`, `needs_approval`, `done`, `failed`, `cancelled`), 3 terminal states, 14 allowed transitions, explicit `-32001 ERR_INVALID_TRANSITION` rejection on invalid/self/terminal transitions, and matching SQLite `CHECK` constraint.
4. **Data model & secrets boundary:** `rusqlite` with WAL mode and embedded migrations (`0001_init.sql` covering `Project`, `Workspace`, `Task`, `Run`, `Event`, `ProviderProfile`, `RoutingRule`, `UsageRecord`, `Notification`). Validated live with Python `sqlite3 3.40.1` (10 tables including `schema_migrations`, 15 indexes, FK and CHECK constraints verified). API keys are referenced exclusively via `key_ref`.
5. **Adapter interface:** `AgentAdapter` trait (`capabilities`, `start`, `send`, `stop`, `events`) with 11 `AdapterEventKind` variants and a deterministic `FakeAdapter` replaying `tests/fixtures/fake_agent_run.ndjson`. Fixture JSON and state-machine trace validated via Python (`queued -> running -> waiting_input -> running -> needs_approval -> running -> done`).
6. **Git worktree lifecycle:** Verified live with `git 2.34.1` on Linux — worktree add (`32.6 ms`), setup hook isolation, dirty detection (`?? .wb-setup-marker` while main checkout stays clean), unsafe remove rejection (`exit 128`), and clean `--force` + `prune` + branch deletion.

## What Is Not Decided / Not Verified

1. **Rust compilation & `cargo test`:** `rustc` and `cargo` are not installed in this Linux container, so `crates/core`, `crates/store`, and `crates/adapters` have not been compiled or executed with `cargo test` yet.
2. **Windows & macOS IPC details:** Windows named-pipe ACLs/async crate choice (`tokio::net::windows::named_pipe` vs. `interprocess`), macOS Unix socket path, stale socket cleanup, and detached Tauri daemon launch.
3. **Keyring write owner:** Whether raw API keys are written directly by the Tauri Rust host (keeping secrets off the IPC socket) or through a dedicated daemon command.
4. **Live `portable-pty` behavior:** macOS POSIX PTY and Windows ConPTY read/write/resize and process-tree cleanup remain untested.
5. **Concrete ACP agent & headless CLI integrations:** No ACP-compatible agent binary is installed here; specific agent versions, auth flows, CLI flags, and permission payload shapes remain unverified.
6. **Engine cache sharing costs:** Godot is not installed here; `.godot/`, Unreal, and Android Studio cache sharing strategies stay defaulted to `isolated` until the Spike 4d measurement plan runs on real projects.

## Top Three Risks

1. **Orphaned or destructive subprocesses across platforms (High):** If `workbench-daemon` crashes on macOS or Windows without reliable process-group / Job Object teardown, an orphaned agent subprocess could keep editing a worktree unsupervised or lock files on Windows preventing cleanup.
2. **Parallel engine worktree disk & import blowup (High):** Without verified copy-on-write cloning (APFS/ReFS) or safe cache seeding, spinning up 3–5 parallel Godot, Unreal, or Android Studio tasks can consume tens of gigabytes and minutes of repeated asset/shader imports per task.
3. **Third-party agent protocol & CLI drift (Medium-High):** Coding agent CLIs evolve quickly and differ in ACP support, auth requirements, permission request payloads, and headless output flags. Relying on unverified flags or brittle PTY scraping would cause frequent breakage; mitigated by ACP-first priority, fixture-backed adapter tests, and strict `Needs Verification` tracking.

---

**Next step gate:** Ready for your review before starting **Phase 1**.
