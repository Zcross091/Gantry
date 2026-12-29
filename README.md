<p align="center">
  <img src="assets/banner.jpg" alt="Gantry — Parallel AI coding agents in isolated git worktrees" width="100%" />
</p>

# Gantry

A macOS and Windows desktop app that runs multiple AI coding agents in parallel across many projects and engines (**Godot**, **Unreal**, and **Android Studio**). Every task runs inside its own isolated git worktree under a dedicated background daemon (`workbench-daemon`), routes model calls across your own paid and free API keys with rate-limit failover, and alerts you whenever an agent needs input or approval.

---

## Live Orchestration Flow

<p align="center">
  <img src="assets/gantry-flow.gif" alt="Animated walkthrough of Gantry running parallel tasks across Godot, Android, and Unreal worktrees with live state transitions and key_ref failover" width="100%" />
</p>

*Parallel runs advance through Gantry's 7-state machine (`queued`, `running`, `waiting_input`, `needs_approval`, `done`, `failed`, `cancelled`). Every state change emits a monotonic `seq` event persisted in SQLite so a closed or reloaded window replays cleanly without dropping runs.*

---

## Architecture Overview

<p align="center">
  <img src="assets/architecture.jpg" alt="Isometric technical diagram of Gantry's central daemon hub, isolated glass workspace bays, and metallic keyring vault" width="100%" />
</p>

- **Thin desktop shell (Tauri 2):** React + TypeScript + Vite with real **xterm.js** terminal panes. Closing the window does not kill running agents.
- **Background owner (`workbench-daemon`):** Independent Rust binary owning active runs, git worktrees, SQLite writes (`rusqlite` WAL mode with embedded migrations), and model routing.
- **Local IPC:** Newline-delimited JSON-RPC 2.0 (NDJSON) over a Unix domain socket (macOS) or named pipe (Windows).
- **Secret boundary:** Credentials live strictly in the OS keyring (`keyring` crate — macOS Keychain / Windows Credential Manager). Config files, SQLite rows, IPC payloads, and logs reference opaque handles only (e.g., `KEY_REF_1`).
- **Agent integration priority:**
  1. Agent Client Protocol (ACP) over `stdio` (JSON-RPC 2.0 line-delimited)
  2. Agent CLI structured / headless output mode
  3. PTY wrapper (`portable-pty`) as last resort

See [`docs/architecture.md`](docs/architecture.md) for the complete process model, JSON-RPC message catalog, state transition matrix, failure recovery playbooks, and **Needs Verification** checklist.

---

## Repository Layout

| Path | Responsibility |
| --- | --- |
| `apps/desktop/` | Tauri 2 native host shell (`src-tauri/`) with direct OS keyring commands |
| `src/` | React + TypeScript + Vite frontend (including interactive **xterm.js** panes) |
| `crates/core/` | Shared `RunState` machine and NDJSON JSON-RPC 2.0 protocol types |
| `crates/store/` | `rusqlite` persistence layer, embedded `0001_init.sql` migration, atomic transitions |
| `crates/workspace/` | Per-repo locked `git` worktree lifecycle (isolated setup, dirty checks, safe removal) |
| `crates/engines/` | Engine detection and workspace profiles (`Godot`, `Unreal`, `Android Studio`, `Generic`) |
| `crates/router/` | Priority routing rules, soft budget warnings, HTTP 429/timeout failover, `key_ref` lookup |
| `crates/adapters/` | `AgentAdapter` trait, ACP NDJSON frame helper, and deterministic `FakeAdapter` |
| `crates/github/` | Local git remote inspection and safe branch naming helpers |
| `crates/daemon/` | `workbench-daemon` binary entry point, startup crash reconciliation, RPC dispatcher |
| `tests/fixtures/` | Recorded NDJSON agent fixtures for deterministic offline tests |
| `docs/` | Architecture specification, Phase 0 summary, and spike decision records |
| `assets/` | Banner, architecture illustration, and animated orchestration GIF |
| `.github/workflows/` | Cross-platform CI matrix (Linux, macOS, Windows) |

---

## Getting Started

### Interactive Web App (Frontend + Simulated Daemon)

```bash
npm install
npm run lint
npm run build
```

The browser workspace runs Gantry's parallel runs board, project/worktree conflict checks, live **xterm.js** terminal panes, approvals inbox, `key_ref`-only model router, and all Phase 0 specs using local browser storage.

### Rust Workspace & Tauri 2 Desktop Shell

On a machine with Rust stable installed (and platform Tauri 2 prerequisites):

```bash
cargo test --workspace
```

See [`apps/desktop/README.md`](apps/desktop/README.md) for Tauri 2 packaging notes.

---

## Current Verification Status

- **Verified:** Frontend production build and `tsc --noEmit`; SQLite schema (`0001_init.sql`) validated with Python `sqlite3 3.40.1` (10 tables, 15 indexes, foreign keys, `CHECK` constraints); deterministic NDJSON fixture trace; live git worktree lifecycle spike on Linux (`git 2.34.1`, see [`docs/spikes/git-worktree-lifecycle.md`](docs/spikes/git-worktree-lifecycle.md)).
- **Not yet verified on target hardware:** Rust workspace `cargo test` compilation, Tauri 2 native builds, Windows named-pipe ACLs / ConPTY resize behavior, macOS Unix socket permissions and detached launch, live ACP agent binaries/flags, and Godot `.godot` cache sharing benchmarks. All open items are tracked in [`docs/architecture.md`](docs/architecture.md#5-needs-verification) and [`docs/phase0-summary.md`](docs/phase0-summary.md).

---

## Documentation

- [Architecture Specification](docs/architecture.md)
- [Phase 0 Summary](docs/phase0-summary.md)
- [Security Policy](SECURITY.md)
- [Contributing Guide](CONTRIBUTING.md)
- [License (MIT)](LICENSE)
