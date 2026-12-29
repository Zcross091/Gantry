import initSql from '../../crates/store/migrations/0001_init.sql?raw';
import modelsRs from '../../crates/store/src/models.rs?raw';
import adaptersLibRs from '../../crates/adapters/src/lib.rs?raw';
import fakeAdapterRs from '../../crates/adapters/src/fake.rs?raw';
import fakeFixtureNdjson from '../../tests/fixtures/fake_agent_run.ndjson?raw';
import spikePtyMd from '../../docs/spikes/pty-portable-pty.md?raw';
import spikeAcpMd from '../../docs/spikes/acp-rust.md?raw';
import spikeWorktreeMd from '../../docs/spikes/git-worktree-lifecycle.md?raw';
import spikeGodotMd from '../../docs/spikes/engine-worktree-godot.md?raw';
import phase0SummaryMd from '../../docs/phase0-summary.md?raw';

export {
  initSql,
  modelsRs,
  adaptersLibRs,
  fakeAdapterRs,
  fakeFixtureNdjson,
  spikePtyMd,
  spikeAcpMd,
  spikeWorktreeMd,
  spikeGodotMd,
  phase0SummaryMd,
};

export interface DataEntity {
  table: string;
  rustStruct: string;
  purpose: string;
  keyFields: string[];
  indexes: string[];
}

export const DATA_ENTITIES: DataEntity[] = [
  {
    table: 'projects',
    rustStruct: 'Project',
    purpose: 'Registered git repositories and detected engine kind.',
    keyFields: ['id', 'display_name', 'root_path (UNIQUE)', 'default_branch', 'engine_kind', 'setup_command?'],
    indexes: ['PRIMARY KEY (id)', 'UNIQUE (root_path)'],
  },
  {
    table: 'workspaces',
    rustStruct: 'Workspace',
    purpose: 'Isolated per-task git worktree directory and cache mode.',
    keyFields: ['id', 'project_id (FK)', 'branch_name', 'worktree_path (UNIQUE)', 'engine_profile', 'cache_mode', 'status'],
    indexes: ['idx_workspaces_project_status', 'UNIQUE (project_id, branch_name)'],
  },
  {
    table: 'tasks',
    rustStruct: 'Task',
    purpose: 'User-defined coding task prompt tied to a project.',
    keyFields: ['id', 'project_id (FK)', 'workspace_id? (FK)', 'title', 'prompt', 'base_branch', 'engine_profile'],
    indexes: ['idx_tasks_project_created'],
  },
  {
    table: 'runs',
    rustStruct: 'Run',
    purpose: 'Single execution attempt enforcing the 7-state CHECK constraint.',
    keyFields: ['id', 'task_id (FK)', 'workspace_id (FK)', 'adapter_id', 'adapter_tier', 'state', 'exit_code?', 'pid?'],
    indexes: ['idx_runs_state_updated', 'idx_runs_task_created', 'idx_runs_workspace'],
  },
  {
    table: 'events',
    rustStruct: 'Event',
    purpose: 'Append-only persisted event log with monotonic seq for reconnect replay.',
    keyFields: ['seq (AUTOINCREMENT)', 'run_id? (FK)', 'event_method', 'kind', 'summary', 'payload_json'],
    indexes: ['idx_events_run_seq', 'idx_events_method_seq'],
  },
  {
    table: 'provider_profiles',
    rustStruct: 'ProviderProfile',
    purpose: 'Paid/free model profile metadata referencing OS keyring handle via key_ref ONLY.',
    keyFields: ['id', 'provider', 'tier', 'model_id', 'key_ref', 'enabled', 'soft_budget_usd?', 'budget_window?'],
    indexes: ['idx_provider_profiles_enabled_tier', 'idx_provider_profiles_key_ref'],
  },
  {
    table: 'routing_rules',
    rustStruct: 'RoutingRule',
    purpose: 'Priority-ordered failover rules between primary and fallback profiles.',
    keyFields: ['id', 'name (UNIQUE)', 'priority', 'primary_profile_id (FK)', 'fallback_profile_id? (FK)', 'failover_on_429'],
    indexes: ['idx_routing_rules_enabled_priority'],
  },
  {
    table: 'usage_records',
    rustStruct: 'UsageRecord',
    purpose: 'Token and cost accounting per model dispatch (key_ref only; no raw keys).',
    keyFields: ['id', 'run_id (FK)', 'profile_id? (FK)', 'key_ref', 'input_tokens', 'output_tokens', 'was_failover'],
    indexes: ['idx_usage_profile_recorded', 'idx_usage_key_ref_recorded', 'idx_usage_run'],
  },
  {
    table: 'notifications',
    rustStruct: 'Notification',
    purpose: 'User attention alerts for input prompts, approvals, failures, and completion.',
    keyFields: ['id', 'run_id? (FK)', 'severity', 'kind', 'title', 'body', 'acknowledged_at?'],
    indexes: ['idx_notifications_unacked_created (partial)', 'idx_notifications_run'],
  },
];

export interface AdapterEventKindInfo {
  kind: string;
  transition: string;
  description: string;
}

export const ADAPTER_EVENT_KINDS: AdapterEventKindInfo[] = [
  { kind: 'started', transition: 'queued → running', description: 'Subprocess or fake session started inside the assigned worktree.' },
  { kind: 'output_delta', transition: 'unchanged', description: 'Streaming text chunk from the agent response.' },
  { kind: 'progress', transition: 'unchanged', description: 'High-level milestone or plan update.' },
  { kind: 'tool_call_started', transition: 'unchanged', description: 'Agent began executing a tool call (file read/write, command).' },
  { kind: 'tool_call_finished', transition: 'unchanged', description: 'Agent finished a tool call with status.' },
  { kind: 'input_requested', transition: 'running → waiting_input', description: 'Paused awaiting free-form user reply via send().' },
  { kind: 'approval_requested', transition: 'running → needs_approval', description: 'Paused awaiting explicit allow/deny decision for approval_id.' },
  { kind: 'completed', transition: 'running → done', description: 'Agent returned terminal success stop reason.' },
  { kind: 'failed', transition: 'non-terminal → failed', description: 'Unrecoverable error or unexpected exit.' },
  { kind: 'cancelled', transition: 'non-terminal → cancelled', description: 'Session stopped after explicit cancel/stop.' },
  { kind: 'diagnostic', transition: 'unchanged', description: 'Scrubbed non-protocol stderr diagnostic text.' },
];

export interface FixtureEvent {
  ts: string;
  kind: string;
  summary: string;
  payload: Record<string, unknown>;
}

export const PARSED_FIXTURE_EVENTS: FixtureEvent[] = fakeFixtureNdjson
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.length > 0 && !line.startsWith('#'))
  .map((line) => JSON.parse(line) as FixtureEvent);

export interface SpikeRecord {
  id: 'pty' | 'acp' | 'worktree' | 'godot';
  code: string;
  title: string;
  status: string;
  tone: 'nominal' | 'caution';
  filePath: string;
  summary: string;
  markdown: string;
}

export const SPIKE_RECORDS: SpikeRecord[] = [
  {
    id: 'worktree',
    code: '4c',
    title: 'Git worktree lifecycle',
    status: 'Verified live (git 2.34.1)',
    tone: 'nominal',
    filePath: 'docs/spikes/git-worktree-lifecycle.md',
    summary: 'Tested add (32.6 ms), isolated setup hook, dirty check, exit-128 refusal on unsafe remove, force remove, prune, and branch cleanup.',
    markdown: spikeWorktreeMd,
  },
  {
    id: 'pty',
    code: '4a',
    title: 'PTY via portable-pty',
    status: 'Plan ready (no macOS/Win)',
    tone: 'caution',
    filePath: 'docs/spikes/pty-portable-pty.md',
    summary: 'No macOS, Windows, or Rust toolchain in this container. Documents the non-blocking reader/writer + ConPTY harness plan.',
    markdown: spikePtyMd,
  },
  {
    id: 'acp',
    code: '4b',
    title: 'ACP driven from Rust',
    status: 'Plan ready (no agent binary)',
    tone: 'caution',
    filePath: 'docs/spikes/acp-rust.md',
    summary: 'Maps verified ACP JSON-RPC 2.0 stdio lifecycle to AgentAdapter. No live agent binary or version is claimed as tested.',
    markdown: spikeAcpMd,
  },
  {
    id: 'godot',
    code: '4d',
    title: 'Godot .godot cache cost',
    status: 'Plan ready (no Godot)',
    tone: 'caution',
    filePath: 'docs/spikes/engine-worktree-godot.md',
    summary: 'Godot is not installed here. Provides a 3-case measurement plan (isolated, APFS/ReFS clone, symlink stress test).',
    markdown: spikeGodotMd,
  },
];

export const WORKTREE_BENCH_ROWS = [
  { step: 'Init repo', command: 'git init -b main', exit: 0, ms: '55.5', note: 'Initialized sample repo' },
  { step: 'Initial commit', command: 'git commit -m init', exit: 0, ms: '24.2', note: 'Root commit 6e03efe' },
  { step: 'Create worktree', command: 'git worktree add -b wb/task-01 <wt> main', exit: 0, ms: '32.6', note: 'Isolated branch checkout' },
  { step: 'Setup hook', command: 'sh ./setup.sh (cwd = <wt>)', exit: 0, ms: '3.3', note: 'Created .wb-setup-marker' },
  { step: 'Dirty check (wt)', command: 'git status --porcelain (cwd = <wt>)', exit: 0, ms: '7.8', note: '?? .wb-setup-marker' },
  { step: 'Clean check (main)', command: 'git status --porcelain (cwd = <repo>)', exit: 0, ms: '5.6', note: 'Empty — main untouched' },
  { step: 'Unsafe remove', command: 'git worktree remove <wt>', exit: 128, ms: '14.5', note: 'Refused dirty deletion' },
  { step: 'Force remove', command: 'git worktree remove --force <wt>', exit: 0, ms: '6.4', note: 'Removed cleanly' },
  { step: 'Prune + delete branch', command: 'git worktree prune && git branch -D wb/task-01', exit: 0, ms: '11.3', note: 'Clean final state' },
];

export const PHASE0_DECIDED = [
  'Separate workbench-daemon binary owns active runs, worktrees, SQLite writes, and router failover.',
  'Newline-delimited JSON-RPC 2.0 over local socket (macOS Unix socket / Windows named pipe) with monotonic seq replay.',
  '7-state run state machine with 14 allowed transitions and matching SQLite CHECK constraint.',
  'rusqlite WAL schema (0001_init.sql) with 9 domain tables, 15 indexes, and key_ref-only secret references (verified via Python sqlite3 3.40.1).',
  'AgentAdapter trait (capabilities, start, send, stop, events) + FakeAdapter replaying deterministic NDJSON fixture.',
  'Git worktree lifecycle verified live on Linux with git 2.34.1; main checkout stayed completely clean.',
];

export const PHASE0_UNDECIDED = [
  'cargo test / rustc compilation (Rust toolchain is not installed in this Linux container).',
  'Windows named-pipe ACLs/async binding, macOS Unix socket path, and detached daemon launch in Tauri 2.',
  'OS keyring write owner (Tauri host direct write vs. dedicated daemon request).',
  'portable-pty behavior on real macOS POSIX PTY and Windows ConPTY hardware.',
  'Exact ACP agent binaries, versions, auth flows, CLI flags, and permission payload shapes.',
  'Godot .godot, Unreal, and Android Studio cache sharing measurements (defaulting to isolated).',
];

export const PHASE0_RISKS = [
  {
    level: 'High',
    title: 'Orphaned or destructive subprocesses on daemon crash',
    detail: 'Without verified process-group (macOS) and Job Object (Windows) teardown, a crashed daemon can leave agents mutating worktrees unsupervised or holding Windows file locks.',
  },
  {
    level: 'High',
    title: 'Parallel engine worktree disk & import blowup',
    detail: 'Spinning up 3–5 parallel Godot, Unreal, or Android Studio tasks without measured copy-on-write cloning can consume tens of gigabytes and minutes of repeated imports.',
  },
  {
    level: 'Medium-High',
    title: 'Third-party agent protocol & CLI drift',
    detail: 'Coding agent CLIs change auth, ACP support, permission payloads, and headless flags frequently. Mitigated by ACP-first priority, fixture replay tests, and strict Needs Verification tracking.',
  },
];
