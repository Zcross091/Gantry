# Gantry Documentation Index

Gantry (formerly working name "Workbench") is a macOS and Windows desktop app that runs parallel AI coding agents across isolated git worktrees and engine-aware projects (Godot, Unreal, Android Studio).

- [Architecture Specification](architecture.md) — Process model, NDJSON JSON-RPC 2.0 protocol, run state machine, failure modes, and Needs Verification list.
- [Phase 0 Summary](phase0-summary.md) — Decided items, unverified items, and top three risks.
- Spikes:
  - [4a — PTY via `portable-pty`](spikes/pty-portable-pty.md)
  - [4b — ACP driven from Rust](spikes/acp-rust.md)
  - [4c — Git worktree lifecycle (verified live on Linux `git 2.34.1`)](spikes/git-worktree-lifecycle.md)
  - [4d — Engine worktree cost (Godot measurement plan)](spikes/engine-worktree-godot.md)
