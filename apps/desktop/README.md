# Gantry Desktop Shell (Tauri 2)

This directory contains the Tauri 2 native host scaffold (`src-tauri/`). The React + TypeScript + Vite frontend lives at the repository root and builds into `dist/`, which Tauri bundles via `frontendDist: "../../../dist"`.

## Local Build Prerequisites

- Rust stable (`rustc` / `cargo`)
- Platform dependencies for Tauri 2 (macOS Xcode Command Line Tools; Windows WebView2 + MSVC Build Tools)
- Tauri CLI (`cargo install tauri-cli` or `@tauri-apps/cli`)

## Secret Storage Boundary

`src-tauri/src/main.rs` exposes `keyring_set_key_ref`, `keyring_has_key_ref`, and `keyring_delete_key_ref` so API keys are written directly to macOS Keychain / Windows Credential Manager under opaque `key_ref` handles without passing secret values over the daemon IPC socket.

## Before Shipping Phase 1

Complete the platform items listed under **Needs Verification** in `docs/architecture.md`:
- Windows named-pipe ACLs / SDDL binding to the current user SID
- macOS Unix domain socket path, `0600` permissions, and stale-socket cleanup
- Process-group / Windows Job Object teardown when `workbench-daemon` exits
- Live `portable-pty`, ACP agent binary, and Godot `.godot` cache sharing tests
