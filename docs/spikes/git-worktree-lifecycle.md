# Spike 4c: Git Worktree Lifecycle

- **Status:** Verified live on Linux with `git 2.34.1` (Windows/macOS path edge cases still to re-run)
- **Date:** 2026-12-28
- **Environment tested:** Linux x86_64 (`4.19.0-gvisor`), `git version 2.34.1`, isolated temp directory under `/tmp/wb_wt_spike_*` (deleted after run)

## Goal

Verify the full per-task git worktree lifecycle against a freshly created sample repository:

1. Create a task worktree on a new branch.
2. Run a setup command strictly inside the worktree.
3. Detect uncommitted/untracked changes in the worktree while confirming the main checkout stays clean.
4. Refuse unsafe removal when dirty, then remove cleanly after explicit `--force` + `prune` + branch deletion.

## What We Tried

Executed a live Python harness calling `git` subprocesses against a newly initialized repo (`main` branch, `README.md`, executable `setup.sh` creating `.wb-setup-marker`).

| Step | Command | Exit | Elapsed | Result |
| --- | --- | ---: | ---: | --- |
| Init repo | `git init -b main` | 0 | 55.5 ms | Initialized sample repo |
| Initial commit | `git commit -m init` | 0 | 24.2 ms | Root commit `6e03efe` |
| Create worktree | `git worktree add -b wb/task-01 <wt> main` | 0 | 32.6 ms | Branch `wb/task-01` checked out in `<wt>` |
| Inspect list | `git worktree list --porcelain` | 0 | 4.4 ms | Both main and `<wt>` reported cleanly |
| Setup hook | `sh ./setup.sh` (cwd = `<wt>`) | 0 | 3.3 ms | Created `.wb-setup-marker` inside `<wt>` |
| Dirty check (wt) | `git status --porcelain` (cwd = `<wt>`) | 0 | 7.8 ms | Output: `?? .wb-setup-marker` |
| Clean check (main) | `git status --porcelain` (cwd = `<repo>`) | 0 | 5.6 ms | Empty output (main untouched) |
| Unsafe remove | `git worktree remove <wt>` | 128 | 14.5 ms | Refused: `contains modified or untracked files, use --force to delete it` |
| Force remove | `git worktree remove --force <wt>` | 0 | 6.4 ms | Removed `<wt>` directory |
| Prune metadata | `git worktree prune` | 0 | 4.3 ms | Cleared stale worktree admin metadata |
| Delete branch | `git branch -D wb/task-01` | 0 | 7.0 ms | Deleted `wb/task-01` |
| Final main check | `git status --porcelain` (cwd = `<repo>`) | 0 | 5.6 ms | Empty output (main still clean) |

## What Worked

- Every lifecycle step succeeded as expected with sub-40 ms worktree creation on this tiny repo.
- Git natively guards against accidental deletion of uncommitted or untracked work (`exit 128` without `--force`), which maps directly to Workbench's `-32003 ERR_WORKTREE_CONFLICT` protocol error.
- Running `setup.sh` with `cwd = <wt>` left the main checkout completely clean.

## What Failed / Could Not Be Verified

- Windows-specific concerns were **not** tested: long path limits (`MAX_PATH`), locked file handles preventing removal while an editor/engine/indexer holds a file open, and CRLF line-ending dirtiness.
- Real large repositories (hundreds of MB / Git LFS / submodules) were **not** benchmarked.
- Concurrent `git worktree add` calls racing against the shared `.git` lock were **not** tested.

## Recommendation

1. Implement `crates/workspace` around standard `git` CLI invocations (simple, boring, matches user's git config/credential helpers) and parse `--porcelain` output rather than human-formatted strings.
2. Serialize `git worktree add` / `remove` / `prune` calls **per repository** inside `workbench-daemon` to avoid `.git/config.lock` or index contention when launching parallel tasks.
3. Never pass `--force` automatically; map exit code 128 on dirty worktrees to `ERR_WORKTREE_CONFLICT` and require explicit user confirmation before discarding changes.
4. Re-run this exact test matrix on Windows (with open file handle contention) and on a multi-hundred-MB repo before Phase 1 ships.
