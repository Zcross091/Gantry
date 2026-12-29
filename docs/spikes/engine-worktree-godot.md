# Spike 4d: Engine Worktree Cost (Godot `.godot` Cache Sharing)

- **Status:** Blocked — measurement plan written (Godot is not installed in this container)
- **Date:** 2026-12-28
- **Environment available:** Linux x86_64, no `godot` or `godot4` binary

## Goal

Measure the real **creation time**, **first headless import time**, and **disk footprint** of parallel Godot worktrees under two modes:

1. **Isolated:** fresh worktree with no `.godot/` cache (Godot re-imports every asset per task).
2. **Shared cache:** fresh worktree sharing or seeding `.godot/` (read-only/copy-on-write clone where supported, or symlink/junction where safe).

## What We Tried

- Checked `which godot godot4`. Neither binary is installed in this Linux container, and no real Godot project with imported textures/meshes/shaders exists here.
- No benchmark numbers were fabricated.

## What Worked

- Designing the `cache_mode` column in `crates/store/migrations/0001_init.sql` (`'isolated'`, `'shared_readonly'`, `'shared_symlink'`) so Step 2 supports future engine strategies without schema churn.

## What Failed / Could Not Be Verified

- Could **not** measure actual `.godot/` import latency, peak RAM, disk usage, or corruption risks when two parallel Godot editor/headless processes touch the same `.godot/` directory simultaneously.
- Could **not** verify Unreal Engine (`Intermediate/`, `Saved/`, `DerivedDataCache/`) or Android Studio (`.gradle/`, `build/`) cache sharing behavior.

## Measurement Plan (Run on a Machine with Godot 4.x Installed)

Use a representative sample Godot 4 project (for example 200–500 MB of textures, audio, `.tscn`, `.gd`, and `.import` files committed cleanly to git):

1. **Baseline disk size:** Record `du -sh <project>` and `du -sh <project>/.godot` (or PowerShell file-size sum on Windows) after one clean import.
2. **Case A — Isolated worktree:**
   - Run `git worktree add -b wb/godot-iso <wt_a> main` and record wall-clock ms.
   - Run Godot headless import inside `<wt_a>` (verify exact import CLI flag against the installed Godot 4.x binary via `godot --help` before running).
   - Measure total wall-clock import time and disk size of `<wt_a>/.godot`.
3. **Case B — Copy-on-write / seed copy (if filesystem supports APFS clonefile on macOS / Dev Drive ReFS on Windows):**
   - Clone `.godot/` from the warm cache directory into `<wt_b>` and record clone time + apparent vs. actual disk allocation.
   - Run the same headless check inside `<wt_b>` and measure incremental re-import time.
4. **Case C — Symlink / junction to shared `.godot/` (concurrency stress test):**
   - Launch **two** headless Godot processes concurrently against two worktrees pointing at the same `.godot/` directory while modifying an asset in one worktree.
   - Inspect exit codes, editor warnings, and whether `.godot/imported/` or UID cache files corrupt or overwrite each other.
5. **Decision thresholds:**
   - Prefer **isolated** by default if import takes `< 5 s` and `.godot` is `< 250 MB`.
   - Prefer **per-worktree copy-on-write clone (APFS/ReFS)** when import exceeds `10 s` or `.godot` exceeds `500 MB`, avoiding concurrent mutation corruption.
   - Only enable **shared symlink** if Case C proves zero corruption across concurrent writes (unlikely for writable cache dirs).

## Recommendation

Default `workspaces.cache_mode` to **`isolated`** in Phase 1 until this plan is executed against a real Godot 4.x project on macOS and Windows. Keep cache seeding behind the `crates/engines` interface so Godot, Unreal, and Android Studio can adopt copy-on-write cloning cleanly once measured.
