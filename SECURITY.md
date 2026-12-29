# Security Policy

## Reporting a Vulnerability

If you discover a security issue in Gantry, please **do not** open a public issue containing exploit details or credentials.

- **Contact:** `[security contact email to be configured by repository maintainer]`
- **Private advisory:** If hosted on GitHub, use **Security Advisories → Report a vulnerability** once enabled on the repository.

Please include a minimal reproduction, affected platform (macOS or Windows), and the component involved (Tauri host, `workbench-daemon`, IPC socket, worktree manager, adapter, or router).

---

## Security Architecture & Invariants

Gantry enforces four core boundaries:

1. **OS Keyring Secret Isolation (`key_ref` only)**
   - Raw API keys are stored exclusively in **macOS Keychain** or **Windows Credential Manager** via the `keyring` crate.
   - Config files, SQLite tables (`provider_profiles`, `usage_records`), IPC JSON-RPC payloads, logs, and tests reference opaque handles only (e.g., `KEY_REF_1`).
   - Tauri host commands in `apps/desktop/src-tauri/src/main.rs` write credentials directly from the desktop host to the OS keyring so raw secret values do not travel over the daemon IPC socket.

2. **Worktree-Only Writes**
   - Agent subprocesses execute strictly with `cwd` set to their assigned task worktree.
   - Gantry never writes to the user's main repository checkout and never passes `--force` to `git worktree remove` automatically.

3. **Local IPC Access Control *(Needs Verification on Target OSes)***
   - **macOS:** Unix domain socket scoped to a user-owned private directory with `0600` permissions.
   - **Windows:** Local named pipe restricted via ACL/SDDL to the current Windows user SID.
   - Final OS-specific socket paths and ACL implementations are tracked in [`docs/architecture.md`](docs/architecture.md#5-needs-verification).

4. **Redacted Diagnostics**
   - Subprocess `stderr` tails captured by adapters are treated as untrusted text, never parsed as JSON-RPC protocol frames, and must be scrubbed of any secret environment values before logging or emitting `run.event`.

---

## Out of Scope / Known Pre-Release Gaps

Gantry is in early development and has not undergone a third-party security audit. Before production use on sensitive repositories, the following must be verified on real macOS and Windows hardware:

- Process-group (macOS) and Job Object (Windows) teardown so a crashed daemon cannot leave orphaned agent subprocesses running.
- Windows named-pipe SID ACL enforcement and macOS stale-socket takeover handling.
- End-to-end credential scrubbing across Tier 2 headless CLIs and Tier 3 PTY output buffers.
