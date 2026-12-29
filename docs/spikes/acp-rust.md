# Spike 4b: Agent Client Protocol (ACP) Driven from Rust

- **Status:** Partially researched — live agent test blocked (no ACP agent binary or Rust toolchain in this container)
- **Date:** 2026-12-28
- **Environment available:** Linux x86_64, no `rustc`/`cargo`, no installed ACP coding agent binary

## Goal

Determine whether an ACP-compatible coding agent can be launched as a subprocess from Rust and driven end-to-end via JSON-RPC 2.0 over `stdio` (initialize, session creation, prompt turn, streaming updates, permission prompt, cancellation).

## What We Tried

- Verified the ACP specification transport & lifecycle contract (newline-delimited JSON-RPC 2.0 over `stdin`/`stdout`, free-form diagnostics on `stderr`).
- Checked whether a Rust toolchain or ACP-compatible agent CLI was installed in this container. Neither is installed, so no specific agent binary or version could be executed live.

## What Worked

- Confirming alignment between Workbench's UI-to-daemon protocol (NDJSON JSON-RPC 2.0) and ACP's subprocess transport (line-delimited JSON-RPC 2.0 over `stdio`).
- Mapping the standard ACP lifecycle directly to `AgentAdapter` and the Step 1 run state machine:
  - `initialize` (capability negotiation) + optional `authenticate`
  - `session/new` (or `session/load` where supported) -> `Started` (`queued -> running`)
  - `session/prompt` + streamed `session/update` notifications -> `Progress`, `OutputDelta`, `ToolCallStarted`, `ToolCallFinished`
  - Client-directed permission requests -> `ApprovalRequested` (`running -> needs_approval`)
  - `session/cancel` -> `Cancelled` (`-> cancelled`)
  - Final response stop reason -> `Completed` (`running -> done`)

## What Failed / Could Not Be Verified

- Could **not** launch or test a real ACP-compatible agent binary from Rust; therefore **no specific agent name or version is claimed as tested**.
- Exact authentication flow, `_meta` extensions, error shapes, and permission-request schemas for concrete real-world agents remain unverified.
- Exact `stdout` buffering behavior and max line length handling across real agents remain untested.

## Recommendation

1. Keep ACP as **Priority 1** in the adapter hierarchy, backed by a deterministic `FakeAdapter` fixture test (`crates/adapters/tests/fake_adapter_replay.rs`) during early development.
2. When testing on a developer machine with Rust and a real ACP agent installed:
   - Pin the exact agent binary name, version, and launch command in this spike file.
   - Capture one real sanitized `stdio` transcript into `tests/fixtures/` (with all keys/tokens scrubbed and replaced with placeholders).
   - Verify non-protocol noise never leaks onto `stdout` and `stderr` is drained concurrently to avoid pipe deadlocks.
   - Confirm permission prompt response format matches `AdapterInput::ApprovalDecision`.
3. Do not write agent-specific CLI flags into `crates/adapters` until verified against the installed binary.
