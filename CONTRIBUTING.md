# Contributing to Gantry

Thanks for helping build Gantry. This project favors simple, boring, well-tested code across Rust and TypeScript.

---

## Core Engineering Rules

1. **Do not invent APIs, CLI flags, or endpoint URLs.** If an external flag, crate behavior, or OS API has not been verified against real tooling, list it under **Needs Verification** in `docs/architecture.md` instead of guessing.
2. **Never commit, log, print, or store real API keys.** Use placeholder handles such as `KEY_REF_1` and `KEY_REF_2` in docs, fixtures, SQL, and tests.
3. **Respect worktree isolation.** Every task modifies only its own git worktree. Never mutate the user's main checkout automatically.
4. **Keep code simple and boring.** Avoid new abstractions until a second concrete caller exists.
5. **Test deterministically offline.** Include unit tests with every module and use recorded fixtures in `tests/fixtures/` so tests never require live agent accounts or paid API keys.
6. **Document spikes honestly.** When testing platform behavior (PTY, ACP, git worktrees, engine caches), add or update a decision record in `docs/spikes/<name>.md` covering: goal, what you tried, what worked, what failed / could not be verified, and recommendation.

---

## Development Setup

### Frontend & Interactive App

```bash
bun install
bun run lint     # tsc --noEmit
bun run build    # Vite production bundle into dist/
```

### Rust Workspace (requires Rust stable)

```bash
cargo test --workspace
```

### Adding a New Agent Adapter

1. Follow the integration priority: **(1) ACP over `stdio`**, **(2) structured/headless CLI**, **(3) `portable-pty` wrapper**.
2. Implement the `AgentAdapter` trait in `crates/adapters/src/lib.rs`.
3. Capture a sanitized transcript (all tokens/keys stripped) under `tests/fixtures/`.
4. Add a replay test driving the fixture through `workbench_core::RunState`.

### Database Changes

- Add a new numbered SQL migration under `crates/store/migrations/` (do not rewrite applied migrations once released).
- Keep all credential references strictly as `key_ref`.
- Mirror enum/CHECK constraints with `workbench_core::RunState`.

---

## Pull Request Checklist

- [ ] No secrets, tokens, or real API keys anywhere in diffs, logs, or fixtures
- [ ] All unverified platform/CLI assumptions flagged under **Needs Verification**
- [ ] Unit tests added for new Rust or TypeScript behavior
- [ ] `bun run lint` and `bun run build` pass cleanly
- [ ] `cargo test --workspace` passes on Linux, macOS, and Windows (when Rust changes are included)
- [ ] Summary lists files changed, tests executed, and anything that could not be verified
