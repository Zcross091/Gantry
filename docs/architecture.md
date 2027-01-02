# Workbench — Architecture Specification

**Status:** Phase 0, Step 1 (Draft for review — stopped prior to Step 2)  
**Target Platforms:** macOS and Windows  
**Scope:** Process model, UI-to-daemon protocol, run state machine, and failure modes.

---

## 0. Fixed Decisions & Guardrails

The following architectural decisions are fixed for Workbench unless explicitly changed:

| Area | Decision |
| --- | --- |
| Desktop shell | Tauri 2 (Rust backend, web frontend) |
| Frontend | React + TypeScript + Vite, with xterm.js for terminal panes |
| Background owner | Separate Rust binary `workbench-daemon` |
| Local IPC framing | Newline-delimited JSON-RPC 2.0 (NDJSON) over Unix domain socket (macOS) or named pipe (Windows) |
| Terminal emulation | `portable-pty` crate |
| Secret storage | `keyring` crate (macOS Keychain, Windows Credential Manager) |
| Persistence | SQLite via `rusqlite` with embedded migrations (Step 2) |
| Agent integration priority | (1) Agent Client Protocol (ACP) over `stdio`, (2) agent CLI structured/headless output mode, (3) PTY wrapper as last resort |
| Repository layout | `apps/desktop`, `crates/{daemon,core,workspace,adapters,router,github,engines,store}`, `docs/`, `tests/fixtures/`, `.github/workflows/` |

**Non-negotiable invariants:**

1. **Secrets never leave the OS keyring boundary.** Config files, SQLite rows, IPC payloads, error messages, and logs reference credentials solely by opaque handle (for example `KEY_REF_1`). Resolved key values exist only transiently in `workbench-daemon` memory when dispatching an outbound provider request or injecting an approved child environment.
2. **Every task writes only inside its own git worktree.** The user's main checkout is never modified by Workbench or its agent subprocesses.
3. **No unverified external assumptions.** Any OS flag, third-party CLI option, crate API detail, or protocol edge case not yet tested is listed under [Needs Verification](#5-needs-verification).

---

## 1. Process Model & Communication

Workbench splits execution from presentation. The Tauri desktop shell is a thin, restartable client; `workbench-daemon` is the long-lived single writer that owns active runs, worktrees, SQLite state, and the model router.

```text
+--------------------------- User Desktop Machine ---------------------------+
|                                                                            |
|  +-------------------------+       NDJSON JSON-RPC 2.0      +-----------+  |
|  | Tauri 2 Desktop Shell   |<------------------------------>| OS Keyring|  |
|  | React + TS + xterm.js   |  macOS: Unix domain socket     | (macOS /  |  |
|  +------------+------------+  Win:   Named pipe             |  Windows) |  |
|               |                                             +-----+-----+  |
|               | connect / subscribe / send                        ^        |
|               v                                                   |        |
|  +----------------------------------------------------------------+-----+  |
|  |                        workbench-daemon (Rust)                       |  |
|  |                                                                      |  |
|  |  +--------------+  +---------------+  +------------+  +-----------+  |  |
|  |  | IPC Server   |  | Run State     |  | Model      |  | SQLite    |  |  |
|  |  | & Event Bus  |  | Coordinator   |  | Router     |  | (rusqlite |  |  |
|  |  +------+-------+  +-------+-------+  +-----+------+  |  WAL)     |  |  |
|  |         |                  |                |         +-----------+  |  |
|  +---------+------------------+----------------+------------------------+  |
|            |                  |                |                           |
|     attach/stream      spawn/supervise    key_ref lookup (memory only)     |
|            v                  v                v                           |
|  +------------------+  +------------------------------------+              |
|  | Isolated Git     |  | Agent Subprocesses (1 per active   |              |
|  | Worktree         |  | run, cwd = task worktree only)     |              |
|  | (1 per task)     |  |  1. ACP (JSON-RPC 2.0 over stdio)  |              |
|  |                  |  |  2. Structured / headless CLI      |              |
|  | Main checkout    |  |  3. PTY wrapper (portable-pty)     |              |
|  | stays untouched  |  +------------------------------------+              |
|  +------------------+                                                      |
|                                                                            |
+----------------------------------------------------------------------------+
```

### Process Responsibilities & Trust Boundaries

| Boundary | Owner | Responsibilities | Write Scope | Crash Impact |
| --- | --- | --- | --- | --- |
| **Tauri 2 Shell & React UI** | User window process | Renders run list, diffs, approvals, notifications, and xterm.js panes. Connects to daemon over local socket; spawns `workbench-daemon` on launch if none is reachable. | UI preferences only (no direct SQLite writes, no secret storage). | Closing or crashing the UI leaves the daemon and all active runs alive. |
| **`workbench-daemon`** | Independent Rust binary | Single writer for SQLite, IPC server, event sequencing, worktree lifecycle, run state machine, adapter supervision, router failover, and notifications. | Workbench app data directory, managed git worktrees, daemon log file (redacted). | Active agent subprocesses may continue or be orphaned depending on OS process-group handling; recovery reconciles state on next boot (see Section 4). |
| **Agent Subprocess** | Child of `workbench-daemon` | Executes a single coding task via ACP (`stdio`), structured CLI mode, or `portable-pty`. | Strictly confined to its assigned task worktree (`cwd` set to worktree root). | Only that run transitions to `failed`; daemon, other runs, and UI remain healthy. |
| **Git Worktree** | Managed by `crates/workspace` | Provides isolated working tree and branch per task, optionally with engine-aware cache strategy (Godot, Unreal, Android Studio — evaluated in Step 4). | Dedicated worktree path outside or under Workbench's managed worktree root. | Dirty or conflicting worktree blocks automated removal until the user resolves or force-discards it. |
| **Model Router** | Module inside `workbench-daemon` | Selects provider profile by routing rule, resolves `key_ref` from OS keyring in memory, tracks usage/budgets, and fails over on rate limits or transient provider errors. | Usage records in SQLite (no keys or raw auth headers). | Provider outages stall or fail over individual model requests without crashing the daemon. |
| **SQLite Store (`rusqlite`)** | Owned exclusively by `workbench-daemon` | Persists projects, workspaces, tasks, runs, monotonic event log, provider profile metadata (`key_ref` only), routing rules, usage records, and notifications. | Single database file in WAL mode with embedded migrations. | WAL mode protects committed records across unexpected daemon exits. |
| **OS Keyring (`keyring`)** | macOS Keychain / Windows Credential Manager | Stores actual API key secret strings under Workbench-scoped service names keyed by `key_ref`. | Managed solely through explicit user add/rotate/delete actions; UI writes directly or via dedicated daemon-free keyring command (see Needs Verification). | Independent of Workbench app data; survives daemon crashes and DB rebuilds. |

### How Processes Communicate

1. **UI <-> `workbench-daemon`:**
   - **macOS:** Unix domain socket in the user's private runtime/app-support directory with restrictive owner-only permissions (`0600`). Exact path finalized under Needs Verification.
   - **Windows:** Local named pipe restricted to the current user SID (exact ACL/SDDL implementation marked under Needs Verification).
   - **Single-instance lock:** On startup, the UI pings the socket (`daemon.ping`). If unreachable, it spawns `workbench-daemon` detached from the UI window lifetime and retries with short backoff. If two daemons race to start, a lock file / bind failure ensures only one owns SQLite.
   - **Framing:** UTF-8 **newline-delimited JSON-RPC 2.0** (`\n`-terminated, no embedded literal newlines inside a single packet).
2. **`workbench-daemon` <-> Agent Subprocess:**
   - **Tier 1 — ACP:** Line-delimited JSON-RPC 2.0 over `stdin`/`stdout`; `stderr` is captured as diagnostic text and never parsed as protocol frames. Standard ACP lifecycle uses `initialize`, optional `authenticate`, `session/new` (or `session/load`), `session/prompt`, `session/update` notifications, and `session/cancel`.
   - **Tier 2 — Structured/Headless CLI:** Child process `stdout` parsed line-by-line by the adapter; `stderr` captured separately as diagnostics.
   - **Tier 3 — PTY Wrapper (`portable-pty`):** Raw byte stream forwarded to UI `terminal.output` chunks (base64-encoded inside JSON-RPC) and rendered in xterm.js; keystrokes and resize events flow back via `terminal.write` and `terminal.resize`.
3. **Router <-> Model Provider APIs:**
   - Outbound HTTPS requests from `workbench-daemon` using transient credentials fetched via `keyring` from `key_ref`. Keys are never echoed back in IPC responses, events, or logs.

---

## 2. Message Protocol (UI <-> Daemon)

Every message is a single UTF-8 JSON object followed by `\n`, adhering to **JSON-RPC 2.0**:

- **Request (`UI -> Daemon`):** `{ "jsonrpc": "2.0", "id": 1, "method": "<domain.action>", "params": { ... } }`
- **Success Response (`Daemon -> UI`):** `{ "jsonrpc": "2.0", "id": 1, "result": { ... } }`
- **Error Response (`Daemon -> UI`):** `{ "jsonrpc": "2.0", "id": 1, "error": { "code": -32001, "message": "...", "data": { ... } } }`
- **Notification / Event (`Daemon -> UI`, no `id`):** `{ "jsonrpc": "2.0", "method": "<domain.event>", "params": { "seq": 42, "ts": "...", ... } }`

### Ordering, Backpressure & Reconnect Semantics

- Every persisted run/system event receives a strictly monotonic integer `seq` assigned by `workbench-daemon` when written to SQLite.
- On connect (or reconnect after window reload/daemon restart), the UI calls `event.subscribe` passing `after_seq`. The daemon replays missed persisted events in `seq` order and then switches to live streaming without gaps.
- High-volume PTY output (`terminal.output`) is **ephemeral/ring-buffered** per attached session rather than written byte-for-byte into the SQLite event table, preventing DB bloat and IPC stalls.

### Requests (`UI -> Daemon`)

Implemented today: `daemon.*`, `event.*`, `notification.*`, `run.cancel`, `project.register`, `project.list`, `task.create`, `task.list`, `run.get` and `run.list`. Every other method in this table is planned and returns `-32601` until it lands. Creating workspaces and runs (`run.start`) is the next step.


| Method | Purpose | Key Params | Result Highlights |
| --- | --- | --- | --- |
| `daemon.ping` | Liveness and protocol compatibility check | `{}` | `{ protocol_version, daemon_version, pid, started_at }` |
| `daemon.status` | Summary of daemon state and active run counts | `{}` | `{ uptime_ms, active_runs, queued_runs, db_path_redacted }` |
| `project.register` | Register a git repository | `{ root_path, display_name?, default_branch?, engine_kind?, setup_command? }` | `{ project }` |
| `project.list` | List registered projects | `{}` | `{ projects: [...] }` |
| `task.create` | Create a task definition (workspace and branch allocation arrive with `run.start`) | `{ project_id, title, prompt, base_branch?, engine_profile? }` | `{ task }` |
| `task.list` | List tasks, optionally filtered by project | `{ project_id? }` | `{ tasks: [...] }` |
| `run.start` | Enqueue and start a run in an isolated worktree | `{ task_id, adapter_id, routing_rule_id? }` | `{ run_id, state: "queued", worktree_path }` |
| `run.get` | Fetch a run record | `{ run_id }` | `{ run }` |
| `run.list` | List runs, optionally for one task | `{ task_id? }` | `{ runs: [...] }` |
| `run.send_input` | Provide user input when run is `waiting_input` | `{ run_id, text }` | `{ accepted: true, state: "running" }` |
| `run.respond_approval` | Approve or deny a pending action when `needs_approval` | `{ run_id, approval_id, decision: "allow" \| "deny", note? }` | `{ accepted: true, state: "running" }` |
| `run.cancel` | Request cancellation of a non-terminal run | `{ run_id, reason? }` | `{ run_id, state: "cancelled" }` |
| `terminal.attach` | Attach UI xterm.js pane to a run's PTY stream | `{ run_id, cols, rows }` | `{ session_id, replay_chunk_b64? }` |
| `terminal.write` | Send raw keystrokes to an attached PTY | `{ session_id, data_b64 }` | `{ bytes_written }` |
| `terminal.resize` | Notify PTY of terminal dimensions change | `{ session_id, cols, rows }` | `{ ok: true }` |
| `terminal.detach` | Detach terminal stream without killing the run | `{ session_id }` | `{ ok: true }` |
| `event.subscribe` | Subscribe to live events starting after `after_seq` | `{ after_seq, run_id? }` | `{ subscription_id, latest_seq }` |
| `event.unsubscribe` | Cancel an active event subscription | `{ subscription_id }` | `{ unsubscribed: true }` |
| `event.replay` | Fetch a bounded historical slice of events | `{ after_seq, limit, run_id? }` | `{ events: [...], next_seq }` |
| `router.list_profiles` | List configured provider profiles (metadata only) | `{}` | `{ profiles: [{ id, provider, tier, key_ref, enabled }] }` |
| `router.test_key_ref` | Verify a `key_ref` exists in OS keyring without returning the secret | `{ key_ref }` | `{ key_ref, present: boolean }` |
| `notification.list` | List recent notifications (unread or all) | `{ unread_only? }` | `{ notifications: [...] }` |
| `notification.ack` | Mark a notification as acknowledged/read | `{ notification_id }` | `{ ok: true }` |

### Events / Notifications (`Daemon -> UI`, no `id`)

| Method | Trigger | Key Params |
| --- | --- | --- |
| `run.state_changed` | Valid transition in the run state machine | `{ seq, ts, run_id, from_state, to_state, reason, trigger }` |
| `run.event` | Structured agent progress, text delta, tool call, or diagnostic | `{ seq, ts, run_id, kind, summary, payload }` |
| `approval.requested` | Agent requested permission before executing a gated action | `{ seq, ts, run_id, approval_id, action_kind, description, target_path? }` |
| `terminal.output` | Raw PTY output chunk (ephemeral, not persisted in SQLite) | `{ session_id, run_id, data_b64 }` |
| `terminal.exit` | PTY child process exited | `{ seq, ts, session_id, run_id, exit_code?, signal? }` |
| `notification.created` | User attention needed (`waiting_input`, `needs_approval`, `failed`, `done`) | `{ seq, ts, notification_id, run_id, severity, title, body }` |
| `router.failover` | Router switched from one provider profile/`key_ref` to another | `{ seq, ts, run_id, from_profile_id, to_profile_id, from_key_ref, to_key_ref, cause }` |
| `router.budget_warning` | Usage crossed a configured soft budget threshold | `{ seq, ts, profile_id, key_ref, threshold_pct, window }` |
| `daemon.shutting_down` | Graceful daemon shutdown initiated | `{ seq, ts, reason }` |

### Error Codes

Standard JSON-RPC 2.0 errors (`-32700` Parse Error, `-32600` Invalid Request, `-32601` Method Not Found, `-32602` Invalid Params, `-32603` Internal Error) apply unchanged. Workbench reserves:

| Code | Name | Meaning |
| --- | --- | --- |
| `-32001` | `ERR_INVALID_TRANSITION` | Requested state change is not allowed by the run state machine |
| `-32002` | `ERR_NOT_FOUND` | Referenced project, task, run, session, or notification does not exist |
| `-32003` | `ERR_WORKTREE_CONFLICT` | Worktree cannot be created or removed cleanly (e.g. uncommitted changes) |
| `-32004` | `ERR_KEY_REF_MISSING` | Referenced `key_ref` has no secret stored in OS keyring |
| `-32005` | `ERR_PROTOCOL_MISMATCH` | Client and daemon protocol versions are incompatible |
| `-32006` | `ERR_DAEMON_BUSY` | Capacity or SQLite write-lock limit temporarily exceeded; safe to retry |

### Sample NDJSON Envelopes

```json
{"jsonrpc":"2.0","id":1,"method":"run.start","params":{"task_id":"task_01JXYZ","adapter_id":"acp-generic","routing_rule_id":"rule_default"}}
{"jsonrpc":"2.0","id":1,"result":{"run_id":"run_01JXYZ","state":"queued","worktree_path":"<worktree_root>/task_01JXYZ"}}
{"jsonrpc":"2.0","method":"run.state_changed","params":{"seq":101,"ts":"2026-12-28T22:50:00Z","run_id":"run_01JXYZ","from_state":"queued","to_state":"running","reason":"worktree_ready","trigger":"daemon.worker_started"}}
{"jsonrpc":"2.0","method":"router.failover","params":{"seq":102,"ts":"2026-12-28T22:50:14Z","run_id":"run_01JXYZ","from_profile_id":"prof_paid_primary","to_profile_id":"prof_free_backup","from_key_ref":"KEY_REF_1","to_key_ref":"KEY_REF_2","cause":"http_429_rate_limit"}}
```

---

## 3. Run State Machine

Every run lives in exactly one of seven states. Transitions are validated and persisted atomically inside `workbench-daemon` inside a single SQLite transaction that updates the run row and appends `run.state_changed` to the event log.

**Terminal states:** `done`, `failed`, `cancelled`. No outgoing transitions are permitted from any terminal state. To re-run a task after failure or cancellation, the user starts a **new run** linked to the same task (and optionally the same or a fresh worktree).

```text
                           +------------------+
                           |      queued      |
                           +----+--------+----+
                                |        |
                 worktree ready |        | setup error / cancel
                 & slot granted |        +--------------------+
                                v                             v
                       +--------+---------+            +------+------+
          +----------->|     running      |<-------+   |  cancelled  |
          |            +--+------+-----+--+        |   +-------------+
          |               |      |     |           |     (terminal)
  user    |   needs input |      |     | unrecov.  |
  replied |               v      |     | error     |
          |   +-----------+---+  |     v           |
          +---| waiting_input |  |  +--+-----+     |
              +---------------+  |  | failed |     |
                                 |  +--------+     |
                  needs approval |   (terminal)    |
                                 v                 |
                      +----------+-----+           |
                      | needs_approval +-----------+
                      +----------------+  allow / deny
```

*(Note: `cancelled` and `failed` are reachable from all four non-terminal states — `queued`, `running`, `waiting_input`, and `needs_approval` — as enumerated in the matrix below.)*

### Complete Allowed Transition Matrix

| From State | To State | Allowed? | Trigger | Required Guard / Side Effect |
| --- | --- | --- | --- | --- |
| `queued` | `running` | Yes | Worker claims run | Worktree created & setup command succeeded; subprocess started; emits `run.state_changed`. |
| `queued` | `failed` | Yes | Setup / spawn failure | Worktree creation, setup hook, or binary spawn failed before start; records error summary and emits `notification.created`. |
| `queued` | `cancelled` | Yes | `run.cancel` | Removed from run queue; cleans up empty temporary worktree if untouched. |
| `running` | `waiting_input` | Yes | Adapter requests input | Agent emits input prompt event; emits `notification.created`. |
| `running` | `needs_approval` | Yes | Adapter requests permission | Agent emits approval request with `approval_id`; emits `approval.requested` and `notification.created`. |
| `running` | `done` | Yes | Agent completes normally | Turn/session returned terminal success status; records final summary and emits `notification.created`. |
| `running` | `failed` | Yes | Error / crash / timeout | Unrecoverable agent error, non-zero unexpected exit, or daemon crash reconciliation. |
| `running` | `cancelled` | Yes | `run.cancel` | Sends cancel (`session/cancel` for ACP, then graceful SIGTERM / forced terminate after grace window). |
| `waiting_input` | `running` | Yes | `run.send_input` | Input forwarded to adapter; clears pending prompt marker. |
| `waiting_input` | `failed` | Yes | Process died / timeout | Child exited unexpectedly while awaiting input. |
| `waiting_input` | `cancelled` | Yes | `run.cancel` | Terminates waiting agent session and marks cancelled. |
| `needs_approval` | `running` | Yes | `run.respond_approval` | Sends explicit `allow` or `deny` decision for matching `approval_id`; invalid/stale `approval_id` rejected without transition. |
| `needs_approval` | `failed` | Yes | Process died / timeout | Child exited unexpectedly while awaiting approval. |
| `needs_approval` | `cancelled` | Yes | `run.cancel` | Implicitly denies pending request, terminates session, marks cancelled. |
| `done`, `failed`, `cancelled` | Any state | **No** | Any | Rejected with `-32001 ERR_INVALID_TRANSITION`; state and event log remain untouched. |

Self-transitions (for example `running -> running`) are rejected as invalid transitions; intra-state progress is recorded via `run.event` instead.

---

## 4. Failure Modes & Recovery

| Failure Mode | What the User Sees | What Persists on Disk | How the System Recovers | Manual Follow-Up |
| --- | --- | --- | --- | --- |
| **Daemon crash during a run** | UI detects broken local socket and shows a clear banner ("Background daemon disconnected — reconnecting"). Run cards freeze at last known `seq` until daemon restarts. | SQLite WAL file retains every committed run state transition and persisted event up to the crash. Worktree files remain intact on disk. | On relaunch (or UI retry), `workbench-daemon` opens SQLite, recovers WAL, and scans all non-terminal runs (`queued`, `running`, `waiting_input`, `needs_approval`). Queued runs are marked `failed` (or held for explicit user retry) and previously active runs whose subprocesses are gone are transitioned to `failed` with reason `daemon_crash_reconciled`, emitting `run.state_changed` and `notification.created`. Worktrees are **never** auto-deleted after a crash. | Review the preserved worktree diff and start a new run if continuing work. |
| **Window closed during a run** | Closing the desktop window dismisses the UI immediately; optional OS notifications can still fire if enabled. On reopening, the UI immediately shows live progress for runs that continued or finished while closed. | Everything: `workbench-daemon` never exited, so runs, PTY buffers, and SQLite writes continue uninterrupted. | Reopened UI calls `daemon.ping`, then `event.subscribe` with its last known `after_seq` to replay missed events in order and re-attach xterm.js panes via `terminal.attach` for any active PTY session. | None unless a run entered `waiting_input` or `needs_approval` while closed. |
| **Network loss** | Affected run shows a clear connectivity/rate-limit notice in its event timeline. Non-network work (local editing, diff review, viewing history, local commands) continues normally. | Local SQLite state, worktree files, and pending notifications remain intact. Router tracks failed attempts and backoff counts per `key_ref`. | Model router retries idempotent outbound calls with bounded exponential backoff, fails over to the next eligible profile/key rule if a provider is unreachable while another path works, and surfaces `router.budget_warning` or error events when all routes fail. Agent subprocesses stay alive until their own timeout or explicit cancellation. | Re-prompt or retry once connectivity returns if the agent exhausted its retries and transitioned to `failed`. |
| **Agent process killed (OOM, external kill, crash)** | The affected run transitions promptly to `failed` with exit code or signal information (when reported by the OS) and creates a notification. Other parallel runs keep running unaffected. | Event log up to exit, partial worktree changes, and any recorded usage rows remain intact. | Adapter supervisor observes EOF / child exit, captures final `stderr` tail (scrubbed of any env secret values), releases the run's concurrency slot, transitions run `-> failed` with reason `agent_process_exited`, closes any attached PTY session (`terminal.exit`), and preserves the worktree for inspection. | Inspect partial edits in the worktree; discard cleanly or launch a follow-up run. |

---

## 5. Needs Verification

In accordance with Rule 1, the following items are intentionally **not** assumed or fabricated and must be verified before or during their respective implementation steps:

1. **Windows named pipe ACLs & Rust async binding:** Exact security descriptor / SDDL strategy and crate choice (e.g., `tokio::net::windows::named_pipe` vs. `interprocess`) to restrict pipe access strictly to the current Windows user SID.
2. **macOS Unix socket path & daemon launch lifecycle:** Final socket path (e.g., under Application Support vs. temporary user-owned runtime dir), handling stale socket files after crash, and macOS LaunchAgent / detached spawn behavior inside Tauri 2 bundling.
3. **Keyring access owner:** Confirm whether OS keyring writes happen inside the Tauri Rust backend or via dedicated `workbench-daemon` requests (keeping secret values out of JSON-RPC logs and ideally off the IPC socket altogether if written directly by the Tauri host command).
4. **Orphaned agent subprocesses after daemon crash:** Exact behavior of process groups / Job Objects on macOS and Windows so killing or crashing `workbench-daemon` does not leave runaway agents silently mutating a worktree without a supervisor.
5. **Exact ACP agent binaries & CLI flags:** Specific agent versions, binary names, launch arguments, authentication methods, and tool-permission payload shapes to be validated in Phase 0, Step 4 (Spike b).
6. **Non-ACP CLI structured output formats:** Exact headless/JSON output flags for any Tier 2 agent CLIs selected later (do not hardcode flags until verified against installed binaries).
7. **Windows `portable-pty` behavior & ConPTY resize quirks:** To be validated in Phase 0, Step 4 (Spike a).
8. **Engine worktree cache sharing (Godot, Unreal, Android Studio):** Exact disk/time savings and safe symlink/junction boundaries to be measured in Phase 0, Step 4 (Spike d).

---

## Checkpoint

This document completes **Phase 0, Step 1**.  
Work is paused here for your review before starting **Step 2** (`crates/store/migrations/0001_init.sql` and matching Rust structs for `rusqlite`).
