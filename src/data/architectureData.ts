import architectureMarkdown from '../../docs/architecture.md?raw';

export { architectureMarkdown };

export type SectionId =
  | 'overview'
  | 'process-model'
  | 'protocol'
  | 'state-machine'
  | 'failure-modes'
  | 'data-model'
  | 'adapters'
  | 'spikes'
  | 'verification'
  | 'markdown';

export interface NavItem {
  id: SectionId;
  label: string;
  shortLabel: string;
  summary: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    summary: 'Fixed decisions, invariants, and Phase 0 scope.',
  },
  {
    id: 'process-model',
    label: 'Process Model',
    shortLabel: 'Processes',
    summary: 'UI, daemon, agents, worktrees, keyring, and IPC boundaries.',
  },
  {
    id: 'protocol',
    label: 'Protocol Catalog',
    shortLabel: 'Protocol',
    summary: 'Newline-delimited JSON-RPC 2.0 requests, events, and errors.',
  },
  {
    id: 'state-machine',
    label: 'State Machine',
    shortLabel: 'States',
    summary: 'Interactive 7-state run simulator and transition matrix.',
  },
  {
    id: 'failure-modes',
    label: 'Failure Modes',
    shortLabel: 'Recovery',
    summary: 'Crash, window close, network loss, and agent exit playbooks.',
  },
  {
    id: 'data-model',
    label: 'Data Model (Step 2)',
    shortLabel: 'Data Model',
    summary: 'SQLite 0001_init.sql schema, indexes, and Rust structs.',
  },
  {
    id: 'adapters',
    label: 'Adapters (Step 3)',
    shortLabel: 'Adapters',
    summary: 'AgentAdapter trait, FakeAdapter, and NDJSON replay.',
  },
  {
    id: 'spikes',
    label: 'Spikes & Summary (Step 4)',
    shortLabel: 'Spikes',
    summary: 'PTY, ACP, git worktree, Godot plan, and top 3 risks.',
  },
  {
    id: 'verification',
    label: 'Needs Verification',
    shortLabel: 'Open Items',
    summary: 'Unverified platform and third-party items tracked under Rule 1.',
  },
  {
    id: 'markdown',
    label: 'docs/architecture.md',
    shortLabel: 'Markdown',
    summary: 'Canonical Step 1 document with copy and download.',
  },
];

export interface FixedDecision {
  area: string;
  decision: string;
  detail: string;
}

export const FIXED_DECISIONS: FixedDecision[] = [
  {
    area: 'Desktop shell',
    decision: 'Tauri 2',
    detail: 'Rust host backend with React, TypeScript, Vite, and xterm.js panes.',
  },
  {
    area: 'Background owner',
    decision: 'workbench-daemon',
    detail: 'Independent Rust binary owning runs, worktrees, SQLite writes, and router failover.',
  },
  {
    area: 'Local IPC',
    decision: 'NDJSON JSON-RPC 2.0',
    detail: 'Unix domain socket on macOS; named pipe on Windows. One UTF-8 JSON object per line.',
  },
  {
    area: 'Terminals',
    decision: 'portable-pty',
    detail: 'Raw byte stream forwarded over terminal.output chunks only as fallback or live shell view.',
  },
  {
    area: 'Secrets',
    decision: 'keyring crate',
    detail: 'macOS Keychain and Windows Credential Manager; opaque key_ref handles everywhere else.',
  },
  {
    area: 'Persistence',
    decision: 'SQLite via rusqlite',
    detail: 'WAL mode with embedded migrations (schema drafted in Step 2 after review).',
  },
  {
    area: 'Agent priority',
    decision: 'ACP → Structured CLI → PTY',
    detail: 'Prefer JSON-RPC 2.0 over stdio via ACP, fall back to headless output, then PTY wrapper.',
  },
  {
    area: 'Workspace isolation',
    decision: 'Single-writer worktrees',
    detail: 'Each task writes strictly inside its own git worktree; main checkout stays untouched.',
  },
];

export const REPO_LAYOUT = [
  { path: 'apps/desktop', role: 'Tauri 2 shell, React UI, xterm.js terminal panes' },
  { path: 'crates/daemon', role: 'workbench-daemon binary, IPC server, supervisor' },
  { path: 'crates/core', role: 'Shared domain types, run state machine, protocol DTOs' },
  { path: 'crates/workspace', role: 'Git worktree lifecycle and isolation checks' },
  { path: 'crates/adapters', role: 'AgentAdapter trait, ACP, headless CLI, PTY, fake replay' },
  { path: 'crates/router', role: 'Model routing rules, budgets, failover, key_ref lookup' },
  { path: 'crates/github', role: 'Repository and PR integration helpers' },
  { path: 'crates/engines', role: 'Godot, Unreal, and Android Studio workspace adapters' },
  { path: 'crates/store', role: 'SQLite access layer (rusqlite) and embedded migrations' },
  { path: 'docs/', role: 'Architecture spec and Phase 0 spike decision records' },
  { path: 'tests/fixtures/', role: 'Recorded agent output fixtures for deterministic tests' },
  { path: '.github/workflows/', role: 'Cross-platform CI build and test workflows' },
];

export type ProcessNodeId =
  | 'ui'
  | 'daemon'
  | 'agents'
  | 'worktree'
  | 'router'
  | 'store'
  | 'keyring';

export interface ProcessNode {
  id: ProcessNodeId;
  name: string;
  runtime: string;
  role: string;
  transport: string;
  writeScope: string;
  crashImpact: string;
  responsibilities: string[];
  trustBoundary: string;
}

export const PROCESS_NODES: ProcessNode[] = [
  {
    id: 'ui',
    name: 'Tauri 2 Shell & React UI',
    runtime: 'User window process',
    role: 'Thin, restartable presentation client',
    transport: 'NDJSON JSON-RPC 2.0 over local socket (macOS Unix socket / Windows named pipe)',
    writeScope: 'UI preferences only. No direct SQLite writes and no secret storage.',
    crashImpact: 'Closing or crashing the window leaves workbench-daemon and all active runs alive.',
    responsibilities: [
      'Ping daemon on launch; spawn detached workbench-daemon if unreachable.',
      'Subscribe with after_seq to catch up on missed events after reload.',
      'Render run states, diffs, approval prompts, notifications, and xterm.js panes.',
      'Forward user replies, approval decisions, and terminal resize/input frames.',
    ],
    trustBoundary: 'Untrusted for state mutation validity — daemon enforces all state transitions.',
  },
  {
    id: 'daemon',
    name: 'workbench-daemon',
    runtime: 'Independent Rust binary',
    role: 'Single writer and execution supervisor',
    transport: 'Listens on local OS socket; spawns agent subprocesses; queries SQLite & OS keyring.',
    writeScope: 'Workbench app data directory, managed worktree root, redacted diagnostic logs.',
    crashImpact: 'Active runs are reconciled to failed on next boot; committed SQLite WAL state and worktrees remain intact.',
    responsibilities: [
      'Validate and persist every run state transition atomically in SQLite.',
      'Assign monotonic seq numbers to persisted events and replay to subscribers.',
      'Coordinate concurrency slots and worktree setup/teardown lifecycle.',
      'Route model calls across provider profiles with rate-limit failover.',
    ],
    trustBoundary: 'Primary local control plane; sole owner of the SQLite database file.',
  },
  {
    id: 'agents',
    name: 'Agent Subprocesses',
    runtime: 'Child process (1 per active run)',
    role: 'Executes coding tasks inside its worktree',
    transport: 'Tier 1: ACP JSON-RPC 2.0 stdio · Tier 2: headless CLI stdout · Tier 3: portable-pty',
    writeScope: 'Strictly confined to its assigned task worktree (cwd set to worktree root).',
    crashImpact: 'Only the affected run transitions to failed; daemon, UI, and sibling runs remain healthy.',
    responsibilities: [
      'Emit structured progress, tool calls, input prompts, and approval requests.',
      'Honor session/cancel (ACP) or graceful terminate on user cancellation.',
      'Keep stderr free for diagnostic capture without polluting protocol frames.',
    ],
    trustBoundary: 'Isolated per task; never given raw credentials in config files or persisted logs.',
  },
  {
    id: 'worktree',
    name: 'Isolated Git Worktree',
    runtime: 'Managed filesystem directory',
    role: 'Per-task checkout and branch boundary',
    transport: 'Managed via crates/workspace git commands from workbench-daemon.',
    writeScope: 'Dedicated worktree directory per task; user main checkout is never written to.',
    crashImpact: 'Dirty or conflicting worktrees are preserved on disk and block auto-removal.',
    responsibilities: [
      'Create an isolated branch and working directory before a run enters running.',
      'Run configured setup commands before handing control to the agent.',
      'Detect uncommitted changes before any removal or cleanup action.',
    ],
    trustBoundary: 'Filesystem isolation barrier protecting the user main repository checkout.',
  },
  {
    id: 'router',
    name: 'Model Router',
    runtime: 'Module inside workbench-daemon',
    role: 'Provider selection, budgets, and failover',
    transport: 'Outbound HTTPS to model providers using transient in-memory keys from keyring.',
    writeScope: 'Writes UsageRecord rows (counts, profile, key_ref) to SQLite — never secret values.',
    crashImpact: 'Provider rate limits or outages trigger bounded backoff and failover without crashing the daemon.',
    responsibilities: [
      'Match tasks/runs against ordered routing rules across paid and free tiers.',
      'Resolve key_ref transiently into memory strictly for outbound dispatch.',
      'Emit router.failover on rate limit or outage and router.budget_warning near soft caps.',
    ],
    trustBoundary: 'Scrubs auth headers and secret strings from logs, errors, and IPC events.',
  },
  {
    id: 'store',
    name: 'SQLite Store (rusqlite)',
    runtime: 'Embedded database inside daemon',
    role: 'Durable system of record (WAL mode)',
    transport: 'Direct in-process rusqlite connection with embedded migrations.',
    writeScope: 'Single local database file; metadata and key_ref handles only.',
    crashImpact: 'WAL mode keeps every committed transition and event intact across daemon crashes.',
    responsibilities: [
      'Persist projects, workspaces, tasks, runs, events, rules, usage, and notifications.',
      'Guarantee atomic run-state update + event append inside a single transaction.',
      'Avoid storing raw high-volume PTY byte streams (ring-buffered in memory instead).',
    ],
    trustBoundary: 'Contains zero API keys, tokens, or raw provider authorization headers.',
  },
  {
    id: 'keyring',
    name: 'OS Keyring',
    runtime: 'macOS Keychain / Windows Credential Manager',
    role: 'Canonical secret vault for API keys',
    transport: 'Rust keyring crate lookup keyed by opaque key_ref.',
    writeScope: 'Modified only by explicit user add, rotate, or delete credential actions.',
    crashImpact: 'Independent of Workbench app data; survives daemon crashes and DB rebuilds.',
    responsibilities: [
      'Store raw API keys securely using OS-native encrypted credential storage.',
      'Answer presence checks (router.test_key_ref) without returning secret values.',
    ],
    trustBoundary: 'Hard secret boundary; exact UI-vs-daemon write owner listed in Needs Verification.',
  },
];

export type MessageKind = 'request' | 'event';

export interface ProtocolMessage {
  method: string;
  kind: MessageKind;
  domain: 'daemon' | 'project' | 'task' | 'run' | 'terminal' | 'event' | 'router' | 'notification';
  direction: 'UI → Daemon' | 'Daemon → UI';
  summary: string;
  paramsSchema: string;
  resultSchema?: string;
  persisted?: boolean;
  exampleEnvelope: string;
}

export const PROTOCOL_MESSAGES: ProtocolMessage[] = [
  {
    method: 'daemon.ping',
    kind: 'request',
    domain: 'daemon',
    direction: 'UI → Daemon',
    summary: 'Liveness check and protocol compatibility handshake on UI startup or reconnect.',
    paramsSchema: '{}',
    resultSchema: '{ protocol_version, daemon_version, pid, started_at }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":1,"method":"daemon.ping","params":{}}',
  },
  {
    method: 'daemon.status',
    kind: 'request',
    domain: 'daemon',
    direction: 'UI → Daemon',
    summary: 'Snapshot of daemon uptime and active or queued run counts.',
    paramsSchema: '{}',
    resultSchema: '{ uptime_ms, active_runs, queued_runs, db_path_redacted }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":2,"method":"daemon.status","params":{}}',
  },
  {
    method: 'project.register',
    kind: 'request',
    domain: 'project',
    direction: 'UI → Daemon',
    summary: 'Register a git repository root and detect engine type (Godot, Unreal, Android Studio).',
    paramsSchema: '{ root_path, display_name }',
    resultSchema: '{ project_id, default_branch, engine_kind }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":3,"method":"project.register","params":{"root_path":"/path/to/repo","display_name":"Game Client"}}',
  },
  {
    method: 'project.list',
    kind: 'request',
    domain: 'project',
    direction: 'UI → Daemon',
    summary: 'Return all registered projects.',
    paramsSchema: '{}',
    resultSchema: '{ projects: [...] }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":4,"method":"project.list","params":{}}',
  },
  {
    method: 'task.create',
    kind: 'request',
    domain: 'task',
    direction: 'UI → Daemon',
    summary: 'Define a new coding task and allocate branch/workspace metadata.',
    paramsSchema: '{ project_id, title, prompt, base_branch, engine_profile }',
    resultSchema: '{ task_id, workspace_id, branch_name }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":5,"method":"task.create","params":{"project_id":"proj_01","title":"Fix camera jitter","prompt":"Stabilize delta clamping","base_branch":"main","engine_profile":"godot"}}',
  },
  {
    method: 'task.list',
    kind: 'request',
    domain: 'task',
    direction: 'UI → Daemon',
    summary: 'List tasks, optionally filtered by project.',
    paramsSchema: '{ project_id? }',
    resultSchema: '{ tasks: [...] }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":6,"method":"task.list","params":{"project_id":"proj_01"}}',
  },
  {
    method: 'run.start',
    kind: 'request',
    domain: 'run',
    direction: 'UI → Daemon',
    summary: 'Enqueue a run for a task in its own isolated git worktree.',
    paramsSchema: '{ task_id, adapter_id, routing_rule_id? }',
    resultSchema: '{ run_id, state: "queued", worktree_path }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":7,"method":"run.start","params":{"task_id":"task_01JXYZ","adapter_id":"acp-generic","routing_rule_id":"rule_default"}}',
  },
  {
    method: 'run.get',
    kind: 'request',
    domain: 'run',
    direction: 'UI → Daemon',
    summary: 'Fetch full run snapshot including current state, sequence number, and worktree path.',
    paramsSchema: '{ run_id }',
    resultSchema: '{ run, current_state, last_seq, worktree_path }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":8,"method":"run.get","params":{"run_id":"run_01JXYZ"}}',
  },
  {
    method: 'run.list',
    kind: 'request',
    domain: 'run',
    direction: 'UI → Daemon',
    summary: 'List runs filtered by project or state set.',
    paramsSchema: '{ project_id?, states? }',
    resultSchema: '{ runs: [...] }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":9,"method":"run.list","params":{"states":["running","waiting_input","needs_approval"]}}',
  },
  {
    method: 'run.send_input',
    kind: 'request',
    domain: 'run',
    direction: 'UI → Daemon',
    summary: 'Forward user text response while run is in waiting_input, transitioning back to running.',
    paramsSchema: '{ run_id, text }',
    resultSchema: '{ accepted: true, state: "running" }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":10,"method":"run.send_input","params":{"run_id":"run_01JXYZ","text":"Use fixed timestep 60Hz"}}',
  },
  {
    method: 'run.respond_approval',
    kind: 'request',
    domain: 'run',
    direction: 'UI → Daemon',
    summary: 'Send explicit allow or deny decision for a pending approval_id when needs_approval.',
    paramsSchema: '{ run_id, approval_id, decision: "allow" | "deny", note? }',
    resultSchema: '{ accepted: true, state: "running" }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":11,"method":"run.respond_approval","params":{"run_id":"run_01JXYZ","approval_id":"appr_04","decision":"allow"}}',
  },
  {
    method: 'run.cancel',
    kind: 'request',
    domain: 'run',
    direction: 'UI → Daemon',
    summary: 'Cancel any non-terminal run (sends session/cancel for ACP, then graceful terminate).',
    paramsSchema: '{ run_id, reason? }',
    resultSchema: '{ run_id, state: "cancelled" }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":12,"method":"run.cancel","params":{"run_id":"run_01JXYZ","reason":"user_requested"}}',
  },
  {
    method: 'terminal.attach',
    kind: 'request',
    domain: 'terminal',
    direction: 'UI → Daemon',
    summary: 'Attach an xterm.js pane to a run PTY stream and receive optional ring-buffer replay.',
    paramsSchema: '{ run_id, cols, rows }',
    resultSchema: '{ session_id, replay_chunk_b64? }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":13,"method":"terminal.attach","params":{"run_id":"run_01JXYZ","cols":120,"rows":32}}',
  },
  {
    method: 'terminal.write',
    kind: 'request',
    domain: 'terminal',
    direction: 'UI → Daemon',
    summary: 'Send base64-encoded raw keystrokes to an attached PTY.',
    paramsSchema: '{ session_id, data_b64 }',
    resultSchema: '{ bytes_written }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":14,"method":"terminal.write","params":{"session_id":"pty_01","data_b64":"bHMK"}}',
  },
  {
    method: 'terminal.resize',
    kind: 'request',
    domain: 'terminal',
    direction: 'UI → Daemon',
    summary: 'Update PTY rows and columns when the terminal pane resizes.',
    paramsSchema: '{ session_id, cols, rows }',
    resultSchema: '{ ok: true }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":15,"method":"terminal.resize","params":{"session_id":"pty_01","cols":140,"rows":40}}',
  },
  {
    method: 'terminal.detach',
    kind: 'request',
    domain: 'terminal',
    direction: 'UI → Daemon',
    summary: 'Detach UI terminal stream without stopping the underlying run.',
    paramsSchema: '{ session_id }',
    resultSchema: '{ ok: true }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":16,"method":"terminal.detach","params":{"session_id":"pty_01"}}',
  },
  {
    method: 'event.subscribe',
    kind: 'request',
    domain: 'event',
    direction: 'UI → Daemon',
    summary: 'Subscribe to persisted events strictly after after_seq, then stream live notifications.',
    paramsSchema: '{ after_seq, run_id? }',
    resultSchema: '{ subscription_id, latest_seq }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":17,"method":"event.subscribe","params":{"after_seq":100}}',
  },
  {
    method: 'event.replay',
    kind: 'request',
    domain: 'event',
    direction: 'UI → Daemon',
    summary: 'Fetch a bounded slice of historical persisted events in ascending seq order.',
    paramsSchema: '{ after_seq, limit, run_id? }',
    resultSchema: '{ events: [...], next_seq }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":18,"method":"event.replay","params":{"after_seq":0,"limit":50}}',
  },
  {
    method: 'router.list_profiles',
    kind: 'request',
    domain: 'router',
    direction: 'UI → Daemon',
    summary: 'List provider profile metadata referencing key_ref handles only (never secrets).',
    paramsSchema: '{}',
    resultSchema: '{ profiles: [{ id, provider, tier, key_ref, enabled }] }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":19,"method":"router.list_profiles","params":{}}',
  },
  {
    method: 'router.test_key_ref',
    kind: 'request',
    domain: 'router',
    direction: 'UI → Daemon',
    summary: 'Verify a key_ref exists in the OS keyring without returning the credential.',
    paramsSchema: '{ key_ref }',
    resultSchema: '{ key_ref, present: boolean }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":20,"method":"router.test_key_ref","params":{"key_ref":"KEY_REF_1"}}',
  },
  {
    method: 'notification.list',
    kind: 'request',
    domain: 'notification',
    direction: 'UI → Daemon',
    summary: 'List unread or recent notifications across runs.',
    paramsSchema: '{ unread_only? }',
    resultSchema: '{ notifications: [...] }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":21,"method":"notification.list","params":{"unread_only":true}}',
  },
  {
    method: 'notification.ack',
    kind: 'request',
    domain: 'notification',
    direction: 'UI → Daemon',
    summary: 'Acknowledge a notification and mark it read in SQLite.',
    paramsSchema: '{ notification_id }',
    resultSchema: '{ ok: true }',
    exampleEnvelope: '{"jsonrpc":"2.0","id":22,"method":"notification.ack","params":{"notification_id":"notif_09"}}',
  },
  {
    method: 'run.state_changed',
    kind: 'event',
    domain: 'run',
    direction: 'Daemon → UI',
    summary: 'Emitted atomically whenever a run executes a valid state transition.',
    paramsSchema: '{ seq, ts, run_id, from_state, to_state, reason, trigger }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"run.state_changed","params":{"seq":101,"ts":"2026-12-28T22:50:00Z","run_id":"run_01JXYZ","from_state":"queued","to_state":"running","reason":"worktree_ready","trigger":"daemon.worker_started"}}',
  },
  {
    method: 'run.event',
    kind: 'event',
    domain: 'run',
    direction: 'Daemon → UI',
    summary: 'Structured progress update, assistant delta, tool call, or scrubbed diagnostic.',
    paramsSchema: '{ seq, ts, run_id, kind, summary, payload }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"run.event","params":{"seq":102,"ts":"2026-12-28T22:50:05Z","run_id":"run_01JXYZ","kind":"tool_call","summary":"Reading camera controller","payload":{"path":"scripts/camera.gd"}}}',
  },
  {
    method: 'approval.requested',
    kind: 'event',
    domain: 'run',
    direction: 'Daemon → UI',
    summary: 'Agent paused awaiting explicit allow/deny decision for a gated action.',
    paramsSchema: '{ seq, ts, run_id, approval_id, action_kind, description, target_path? }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"approval.requested","params":{"seq":103,"ts":"2026-12-28T22:50:09Z","run_id":"run_01JXYZ","approval_id":"appr_04","action_kind":"shell_exec","description":"Run unit test command"}}',
  },
  {
    method: 'terminal.output',
    kind: 'event',
    domain: 'terminal',
    direction: 'Daemon → UI',
    summary: 'Ephemeral base64 PTY output chunk forwarded to attached xterm.js panes.',
    paramsSchema: '{ session_id, run_id, data_b64 }',
    persisted: false,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"terminal.output","params":{"session_id":"pty_01","run_id":"run_01JXYZ","data_b64":"b2sK"}}',
  },
  {
    method: 'terminal.exit',
    kind: 'event',
    domain: 'terminal',
    direction: 'Daemon → UI',
    summary: 'Attached PTY child process terminated.',
    paramsSchema: '{ seq, ts, session_id, run_id, exit_code?, signal? }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"terminal.exit","params":{"seq":108,"ts":"2026-12-28T22:51:20Z","session_id":"pty_01","run_id":"run_01JXYZ","exit_code":0}}',
  },
  {
    method: 'notification.created',
    kind: 'event',
    domain: 'notification',
    direction: 'Daemon → UI',
    summary: 'Alerts the user when a run needs input, approval, finishes, or fails.',
    paramsSchema: '{ seq, ts, notification_id, run_id, severity, title, body }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"notification.created","params":{"seq":104,"ts":"2026-12-28T22:50:09Z","notification_id":"notif_09","run_id":"run_01JXYZ","severity":"attention","title":"Approval needed","body":"Run requests permission to execute tests."}}',
  },
  {
    method: 'router.failover',
    kind: 'event',
    domain: 'router',
    direction: 'Daemon → UI',
    summary: 'Router switched profiles/keys after rate limit or transient provider error.',
    paramsSchema: '{ seq, ts, run_id, from_profile_id, to_profile_id, from_key_ref, to_key_ref, cause }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"router.failover","params":{"seq":105,"ts":"2026-12-28T22:50:14Z","run_id":"run_01JXYZ","from_profile_id":"prof_paid_primary","to_profile_id":"prof_free_backup","from_key_ref":"KEY_REF_1","to_key_ref":"KEY_REF_2","cause":"http_429_rate_limit"}}',
  },
  {
    method: 'router.budget_warning',
    kind: 'event',
    domain: 'router',
    direction: 'Daemon → UI',
    summary: 'Usage crossed a configured soft budget threshold for a profile window.',
    paramsSchema: '{ seq, ts, profile_id, key_ref, threshold_pct, window }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"router.budget_warning","params":{"seq":106,"ts":"2026-12-28T22:50:40Z","profile_id":"prof_paid_primary","key_ref":"KEY_REF_1","threshold_pct":80,"window":"daily"}}',
  },
  {
    method: 'daemon.shutting_down',
    kind: 'event',
    domain: 'daemon',
    direction: 'Daemon → UI',
    summary: 'Graceful daemon shutdown started; UI should prepare to reconnect.',
    paramsSchema: '{ seq, ts, reason }',
    persisted: true,
    exampleEnvelope: '{"jsonrpc":"2.0","method":"daemon.shutting_down","params":{"seq":109,"ts":"2026-12-28T22:55:00Z","reason":"sigterm"}}',
  },
];

export interface ErrorCodeEntry {
  code: number;
  name: string;
  meaning: string;
}

export const ERROR_CODES: ErrorCodeEntry[] = [
  { code: -32700, name: 'Parse Error', meaning: 'Malformed UTF-8 JSON line received on socket.' },
  { code: -32600, name: 'Invalid Request', meaning: 'Envelope violates JSON-RPC 2.0 structure.' },
  { code: -32601, name: 'Method Not Found', meaning: 'Unknown RPC method name.' },
  { code: -32602, name: 'Invalid Params', meaning: 'Missing or invalid method parameter fields.' },
  { code: -32603, name: 'Internal Error', meaning: 'Unexpected daemon error (redacted before returning).' },
  { code: -32001, name: 'ERR_INVALID_TRANSITION', meaning: 'Requested state change disallowed by run state machine.' },
  { code: -32002, name: 'ERR_NOT_FOUND', meaning: 'Project, task, run, session, or notification does not exist.' },
  { code: -32003, name: 'ERR_WORKTREE_CONFLICT', meaning: 'Worktree has uncommitted changes or path collision.' },
  { code: -32004, name: 'ERR_KEY_REF_MISSING', meaning: 'Referenced key_ref has no entry in the OS keyring.' },
  { code: -32005, name: 'ERR_PROTOCOL_MISMATCH', meaning: 'Client and daemon protocol versions are incompatible.' },
  { code: -32006, name: 'ERR_DAEMON_BUSY', meaning: 'Concurrency limit or SQLite write lock temporarily busy; retryable.' },
];

export type RunState =
  | 'queued'
  | 'running'
  | 'waiting_input'
  | 'needs_approval'
  | 'done'
  | 'failed'
  | 'cancelled';

export const RUN_STATES: {
  id: RunState;
  label: string;
  terminal: boolean;
  tone: 'cobalt' | 'nominal' | 'caution' | 'danger' | 'neutral';
  description: string;
}[] = [
  {
    id: 'queued',
    label: 'queued',
    terminal: false,
    tone: 'neutral',
    description: 'Accepted by daemon; awaiting worktree setup and concurrency slot.',
  },
  {
    id: 'running',
    label: 'running',
    terminal: false,
    tone: 'cobalt',
    description: 'Worktree ready and agent subprocess actively executing.',
  },
  {
    id: 'waiting_input',
    label: 'waiting_input',
    terminal: false,
    tone: 'caution',
    description: 'Paused awaiting free-form user reply via run.send_input.',
  },
  {
    id: 'needs_approval',
    label: 'needs_approval',
    terminal: false,
    tone: 'caution',
    description: 'Paused awaiting allow/deny decision for a pending approval_id.',
  },
  {
    id: 'done',
    label: 'done',
    terminal: true,
    tone: 'nominal',
    description: 'Terminal success. Retry requires creating a new run.',
  },
  {
    id: 'failed',
    label: 'failed',
    terminal: true,
    tone: 'danger',
    description: 'Terminal error or reconciled crash. Worktree preserved for inspection.',
  },
  {
    id: 'cancelled',
    label: 'cancelled',
    terminal: true,
    tone: 'neutral',
    description: 'Terminal user cancellation after graceful or forced stop.',
  },
];

export interface StateTransition {
  from: RunState;
  to: RunState;
  trigger: string;
  guard: string;
}

export const ALLOWED_TRANSITIONS: StateTransition[] = [
  {
    from: 'queued',
    to: 'running',
    trigger: 'daemon.worker_started',
    guard: 'Worktree created, setup hook succeeded, and child process spawned.',
  },
  {
    from: 'queued',
    to: 'failed',
    trigger: 'daemon.setup_failed',
    guard: 'Worktree creation, setup command, or binary spawn failed before start.',
  },
  {
    from: 'queued',
    to: 'cancelled',
    trigger: 'run.cancel',
    guard: 'Removed from queue; cleans up empty temporary worktree if untouched.',
  },
  {
    from: 'running',
    to: 'waiting_input',
    trigger: 'adapter.input_requested',
    guard: 'Agent requested user input; emits notification.created.',
  },
  {
    from: 'running',
    to: 'needs_approval',
    trigger: 'adapter.approval_requested',
    guard: 'Valid approval_id recorded; emits approval.requested and notification.created.',
  },
  {
    from: 'running',
    to: 'done',
    trigger: 'adapter.completed',
    guard: 'Agent reported terminal success stop reason; emits notification.created.',
  },
  {
    from: 'running',
    to: 'failed',
    trigger: 'adapter.failed',
    guard: 'Unrecoverable error, unexpected exit code, or daemon crash reconciliation.',
  },
  {
    from: 'running',
    to: 'cancelled',
    trigger: 'run.cancel',
    guard: 'Sends cancel signal (session/cancel for ACP), terminates after grace window.',
  },
  {
    from: 'waiting_input',
    to: 'running',
    trigger: 'run.send_input',
    guard: 'Non-empty user reply forwarded to adapter; clears pending prompt.',
  },
  {
    from: 'waiting_input',
    to: 'failed',
    trigger: 'adapter.exited',
    guard: 'Child process died or timed out while awaiting user input.',
  },
  {
    from: 'waiting_input',
    to: 'cancelled',
    trigger: 'run.cancel',
    guard: 'Terminates waiting agent session and marks cancelled.',
  },
  {
    from: 'needs_approval',
    to: 'running',
    trigger: 'run.respond_approval',
    guard: 'Matching approval_id receives explicit allow or deny decision.',
  },
  {
    from: 'needs_approval',
    to: 'failed',
    trigger: 'adapter.exited',
    guard: 'Child process died or timed out while awaiting approval.',
  },
  {
    from: 'needs_approval',
    to: 'cancelled',
    trigger: 'run.cancel',
    guard: 'Implicitly denies pending approval, terminates session, marks cancelled.',
  },
];

export interface FailureScenario {
  id: 'daemon-crash' | 'window-closed' | 'network-loss' | 'agent-killed';
  title: string;
  shortLabel: string;
  impactScope: string;
  userSees: string;
  persistedOnDisk: string;
  automaticRecovery: string[];
  manualFollowUp: string;
  reconciledState: string;
}

export const FAILURE_SCENARIOS: FailureScenario[] = [
  {
    id: 'daemon-crash',
    title: 'Daemon crash during a run',
    shortLabel: 'Daemon crash',
    impactScope: 'All active runs affected until relaunch',
    userSees:
      'The UI detects the dropped local socket and displays a disconnect notice while holding run cards at the last received sequence number until reconnection succeeds.',
    persistedOnDisk:
      'SQLite WAL mode retains every committed run transition and persisted event prior to the crash. All task worktree files remain untouched on disk.',
    automaticRecovery: [
      'On restart, workbench-daemon opens SQLite and recovers the WAL file.',
      'Scans all non-terminal runs (queued, running, waiting_input, needs_approval).',
      'Transitions orphaned active runs to failed with reason daemon_crash_reconciled.',
      'Emits run.state_changed and notification.created for each reconciled run; never auto-deletes worktrees.',
    ],
    manualFollowUp:
      'Review the preserved worktree diff for each reconciled run, then launch a new run if continuing the task.',
    reconciledState: 'failed (daemon_crash_reconciled)',
  },
  {
    id: 'window-closed',
    title: 'Window closed during a run',
    shortLabel: 'Window closed',
    impactScope: 'Presentation only — zero execution loss',
    userSees:
      'Closing the window dismisses the UI immediately. Runs keep executing in the background, and reopening restores live progress including anything that finished while closed.',
    persistedOnDisk:
      'Uninterrupted: workbench-daemon continues writing transitions, persisted events, usage records, and notifications normally to SQLite.',
    automaticRecovery: [
      'Reopened UI sends daemon.ping to confirm the existing daemon is healthy.',
      'Calls event.subscribe with its last known after_seq to replay missed persisted events in order.',
      'Calls terminal.attach to reconnect xterm.js panes to active PTY ring buffers.',
    ],
    manualFollowUp:
      'Respond only if a run entered waiting_input or needs_approval while the window was closed.',
    reconciledState: 'Unchanged (continues live)',
  },
  {
    id: 'network-loss',
    title: 'Network loss',
    shortLabel: 'Network loss',
    impactScope: 'Outbound model calls only — local tasks continue',
    userSees:
      'The affected run logs a connectivity or rate-limit event in its timeline. Local browsing, diff review, history, and offline commands stay responsive.',
    persistedOnDisk:
      'Local SQLite state, worktree files, notifications, and per-key_ref attempt/backoff counters remain intact.',
    automaticRecovery: [
      'Model router retries idempotent outbound calls with bounded exponential backoff.',
      'Fails over to the next eligible routing rule/key_ref if another provider route succeeds.',
      'Emits router.failover or error events when routes are exhausted; keeps subprocess alive until timeout or user cancel.',
    ],
    manualFollowUp:
      'Retry or start a new run once network connectivity returns if the agent exited and became failed.',
    reconciledState: 'Stays running or transitions to failed on exhaustion',
  },
  {
    id: 'agent-killed',
    title: 'Agent process killed',
    shortLabel: 'Agent killed',
    impactScope: 'Single run only — siblings stay healthy',
    userSees:
      'The affected run switches promptly to failed with the reported exit code or signal and generates an attention notification. All other parallel runs remain unaffected.',
    persistedOnDisk:
      'Every event prior to exit, partial edits inside the task worktree, and recorded usage rows remain preserved.',
    automaticRecovery: [
      'Adapter supervisor catches EOF / child exit and captures the scrubbed stderr tail.',
      'Releases the run concurrency slot immediately so queued runs can proceed.',
      'Transitions the run to failed with reason agent_process_exited and emits terminal.exit.',
      'Preserves the worktree directory so partial edits are never lost.',
    ],
    manualFollowUp:
      'Inspect partial edits inside the worktree, discard cleanly if unwanted, or start a follow-up run.',
    reconciledState: 'failed (agent_process_exited)',
  },
];

export interface VerificationItem {
  id: string;
  area: string;
  targetStep: string;
  question: string;
  whyItMatters: string;
}

export const VERIFICATION_ITEMS: VerificationItem[] = [
  {
    id: 'win-pipe-acl',
    area: 'Windows IPC',
    targetStep: 'Before Step 2 / Phase 1',
    question: 'Windows named pipe ACLs & async Rust binding (tokio::net::windows::named_pipe vs interprocess).',
    whyItMatters: 'Must restrict local pipe access strictly to the current Windows user SID without guessing security descriptor syntax.',
  },
  {
    id: 'macos-socket',
    area: 'macOS IPC',
    targetStep: 'Before Phase 1',
    question: 'Final Unix socket path, stale socket cleanup on crash, and detached daemon launch inside Tauri 2.',
    whyItMatters: 'Ensures owner-only 0600 permissions and clean single-instance takeover after an unexpected exit.',
  },
  {
    id: 'keyring-owner',
    area: 'Secrets boundary',
    targetStep: 'Before Step 2',
    question: 'Confirm whether OS keyring writes happen inside the Tauri Rust host or via dedicated daemon requests.',
    whyItMatters: 'Writing directly from the Tauri host keeps raw secret strings off the local IPC socket altogether.',
  },
  {
    id: 'orphan-procs',
    area: 'Process supervision',
    targetStep: 'Step 4 / Phase 1',
    question: 'macOS process-group and Windows Job Object teardown behavior when workbench-daemon crashes.',
    whyItMatters: 'Prevents runaway orphaned agent subprocesses from mutating a worktree without a supervisor.',
  },
  {
    id: 'acp-binaries',
    area: 'ACP agents',
    targetStep: 'Step 4 (Spike b)',
    question: 'Exact ACP-compatible agent binary names, versions, launch args, auth flow, and approval payload shapes.',
    whyItMatters: 'Rule 1 prohibits inventing CLI flags or unverified protocol payloads before testing real binaries.',
  },
  {
    id: 'cli-flags',
    area: 'Headless CLIs',
    targetStep: 'Phase 1',
    question: 'Exact structured/JSON output flags for any Tier 2 non-ACP coding CLIs.',
    whyItMatters: 'Adapters must only parse verified flags tested against installed versions and recorded fixtures.',
  },
  {
    id: 'pty-windows',
    area: 'Terminal PTY',
    targetStep: 'Step 4 (Spike a)',
    question: 'portable-pty spawn, read/write, and ConPTY resize behavior across Windows and macOS.',
    whyItMatters: 'Confirms Tier 3 fallback reliability and xterm.js resize fidelity on both target OSes.',
  },
  {
    id: 'engine-cache',
    area: 'Engine worktrees',
    targetStep: 'Step 4 (Spike d)',
    question: 'Safe .godot / Unreal / Android Studio cache sharing boundaries, creation time, and disk cost.',
    whyItMatters: 'Parallel engine worktrees can be gigabytes each unless cache sharing is measured and safe.',
  },
];
