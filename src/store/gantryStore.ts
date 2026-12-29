import type { RunState } from '../data/architectureData';
import { ALLOWED_TRANSITIONS } from '../data/architectureData';

export type EngineKind = 'generic' | 'godot' | 'unreal' | 'android_studio';
export type CacheMode = 'isolated' | 'shared_readonly' | 'shared_symlink';
export type WorkspaceStatus = 'pending' | 'ready' | 'dirty' | 'removed' | 'error';
export type AdapterTier = 'acp' | 'structured_cli' | 'pty' | 'fake';
export type ProviderTier = 'paid' | 'free';
export type BudgetWindow = 'daily' | 'monthly';
export type NotificationSeverity = 'info' | 'attention' | 'warning' | 'error';

export interface Project {
  id: string;
  displayName: string;
  rootPath: string;
  defaultBranch: string;
  engineKind: EngineKind;
  setupCommand: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  projectId: string;
  branchName: string;
  worktreePath: string;
  engineProfile: EngineKind;
  cacheMode: CacheMode;
  status: WorkspaceStatus;
  dirtyFiles: string[];
  setupRan: boolean;
}

export interface Task {
  id: string;
  projectId: string;
  workspaceId: string;
  title: string;
  prompt: string;
  baseBranch: string;
  engineProfile: EngineKind;
  createdAt: string;
}

export interface PendingApproval {
  approvalId: string;
  actionKind: string;
  description: string;
  targetPath?: string;
}

export interface Run {
  id: string;
  taskId: string;
  projectId: string;
  workspaceId: string;
  title: string;
  adapterId: string;
  adapterTier: AdapterTier;
  routingRuleId: string;
  activeProfileId: string;
  state: RunState;
  stateReason: string;
  progressStep: number;
  pendingPrompt?: string;
  pendingApproval?: PendingApproval;
  exitCode?: number;
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
  updatedAt: string;
  terminalBuffer: string[];
}

export interface RunEvent {
  seq: number;
  runId: string | null;
  method: string;
  kind: string;
  summary: string;
  createdAt: string;
}

export interface ProviderProfile {
  id: string;
  displayName: string;
  provider: string;
  tier: ProviderTier;
  modelId: string;
  keyRef: string;
  keyPresent: boolean;
  enabled: boolean;
  softBudgetUsd: number | null;
  budgetWindow: BudgetWindow | null;
  spentUsd: number;
}

export interface RoutingRule {
  id: string;
  name: string;
  priority: number;
  primaryProfileId: string;
  fallbackProfileId: string | null;
  failoverOn429: boolean;
  failoverOnTimeout: boolean;
  enabled: boolean;
}

export interface UsageRecord {
  id: string;
  runId: string;
  profileId: string;
  keyRef: string;
  provider: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  httpStatus: number;
  wasFailover: boolean;
  recordedAt: string;
}

export interface AppNotification {
  id: string;
  runId: string | null;
  severity: NotificationSeverity;
  kind: string;
  title: string;
  body: string;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface GantryState {
  daemonConnected: boolean;
  daemonPid: number;
  lastClientSeq: number;
  nextSeq: number;
  projects: Project[];
  workspaces: Workspace[];
  tasks: Task[];
  runs: Run[];
  events: RunEvent[];
  profiles: ProviderProfile[];
  rules: RoutingRule[];
  usage: UsageRecord[];
  notifications: AppNotification[];
}

export function canTransition(from: RunState, to: RunState): boolean {
  return ALLOWED_TRANSITIONS.some((t) => t.from === from && t.to === to);
}

export function isTerminal(state: RunState): boolean {
  return state === 'done' || state === 'failed' || state === 'cancelled';
}

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function slugifyBranch(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `gantry/${cleaned || 'task'}`;
}

export const STORAGE_KEY = 'gantry.desktop.state.v1';

export function createSeedState(): GantryState {
  const t = '2026-12-28T23:10:00Z';
  return {
    daemonConnected: true,
    daemonPid: 48210,
    lastClientSeq: 109,
    nextSeq: 110,
    projects: [
      {
        id: 'proj_godot',
        displayName: 'Driftline (Godot)',
        rootPath: '~/repos/driftline-godot',
        defaultBranch: 'main',
        engineKind: 'godot',
        setupCommand: 'git lfs pull --include="assets/levels/*"',
        createdAt: t,
      },
      {
        id: 'proj_android',
        displayName: 'PulsePad (Android)',
        rootPath: '~/repos/pulsepad-android',
        defaultBranch: 'main',
        engineKind: 'android_studio',
        setupCommand: './gradlew --version',
        createdAt: t,
      },
      {
        id: 'proj_unreal',
        displayName: 'FoundrySim (Unreal)',
        rootPath: '~/repos/foundrysim-ue5',
        defaultBranch: 'develop',
        engineKind: 'unreal',
        setupCommand: 'echo "Verify project.uproject layout"',
        createdAt: t,
      },
    ],
    workspaces: [
      {
        id: 'wt_01',
        projectId: 'proj_godot',
        branchName: 'gantry/clamp-camera-delta',
        worktreePath: '~/.gantry/worktrees/driftline/wt_01',
        engineProfile: 'godot',
        cacheMode: 'isolated',
        status: 'dirty',
        dirtyFiles: ['M scripts/camera.gd', '?? .gantry-setup-ok'],
        setupRan: true,
      },
      {
        id: 'wt_02',
        projectId: 'proj_android',
        branchName: 'gantry/fix-nav-backstack',
        worktreePath: '~/.gantry/worktrees/pulsepad/wt_02',
        engineProfile: 'android_studio',
        cacheMode: 'isolated',
        status: 'ready',
        dirtyFiles: [],
        setupRan: true,
      },
      {
        id: 'wt_03',
        projectId: 'proj_unreal',
        branchName: 'gantry/audit-lod-thresholds',
        worktreePath: '~/.gantry/worktrees/foundrysim/wt_03',
        engineProfile: 'unreal',
        cacheMode: 'isolated',
        status: 'dirty',
        dirtyFiles: ['M Config/DefaultEngine.ini'],
        setupRan: true,
      },
      {
        id: 'wt_04',
        projectId: 'proj_godot',
        branchName: 'gantry/unit-test-save-format',
        worktreePath: '~/.gantry/worktrees/driftline/wt_04',
        engineProfile: 'godot',
        cacheMode: 'isolated',
        status: 'ready',
        dirtyFiles: [],
        setupRan: true,
      },
    ],
    tasks: [
      {
        id: 'task_01',
        projectId: 'proj_godot',
        workspaceId: 'wt_01',
        title: 'Clamp camera delta jitter',
        prompt: 'Clamp _physics_process delta to 0.05 to stabilize camera follow.',
        baseBranch: 'main',
        engineProfile: 'godot',
        createdAt: t,
      },
      {
        id: 'task_02',
        projectId: 'proj_android',
        workspaceId: 'wt_02',
        title: 'Preserve nav backstack on rotation',
        prompt: 'Ensure detail route restores scroll offset and tab state after rotation.',
        baseBranch: 'main',
        engineProfile: 'android_studio',
        createdAt: t,
      },
      {
        id: 'task_03',
        projectId: 'proj_unreal',
        workspaceId: 'wt_03',
        title: 'Audit LOD transition thresholds',
        prompt: 'Tighten static mesh LOD switch ratios for low-end GPU target.',
        baseBranch: 'develop',
        engineProfile: 'unreal',
        createdAt: t,
      },
      {
        id: 'task_04',
        projectId: 'proj_godot',
        workspaceId: 'wt_04',
        title: 'Add save-format migration test',
        prompt: 'Cover v1-to-v2 player save deserialization with recorded fixture.',
        baseBranch: 'main',
        engineProfile: 'godot',
        createdAt: t,
      },
    ],
    profiles: [
      {
        id: 'prof_paid_primary',
        displayName: 'Primary Paid Tier',
        provider: 'provider_a',
        tier: 'paid',
        modelId: 'reasoning-pro',
        keyRef: 'KEY_REF_1',
        keyPresent: true,
        enabled: true,
        softBudgetUsd: 10,
        budgetWindow: 'daily',
        spentUsd: 8.2,
      },
      {
        id: 'prof_free_backup',
        displayName: 'Free Failover Tier',
        provider: 'provider_b',
        tier: 'free',
        modelId: 'fast-coder-free',
        keyRef: 'KEY_REF_2',
        keyPresent: true,
        enabled: true,
        softBudgetUsd: null,
        budgetWindow: null,
        spentUsd: 0,
      },
      {
        id: 'prof_paid_alt',
        displayName: 'Secondary Paid Tier',
        provider: 'provider_c',
        tier: 'paid',
        modelId: 'long-context',
        keyRef: 'KEY_REF_3',
        keyPresent: false,
        enabled: true,
        softBudgetUsd: 25,
        budgetWindow: 'monthly',
        spentUsd: 3.4,
      },
    ],
    rules: [
      {
        id: 'rule_default',
        name: 'Default Paid → Free Failover',
        priority: 10,
        primaryProfileId: 'prof_paid_primary',
        fallbackProfileId: 'prof_free_backup',
        failoverOn429: true,
        failoverOnTimeout: true,
        enabled: true,
      },
      {
        id: 'rule_large_ctx',
        name: 'Long Context → Free Backup',
        priority: 20,
        primaryProfileId: 'prof_paid_alt',
        fallbackProfileId: 'prof_free_backup',
        failoverOn429: true,
        failoverOnTimeout: true,
        enabled: true,
      },
    ],
    runs: [
      {
        id: 'run_01',
        taskId: 'task_01',
        projectId: 'proj_godot',
        workspaceId: 'wt_01',
        title: 'Clamp camera delta jitter',
        adapterId: 'fake-replay',
        adapterTier: 'acp',
        routingRuleId: 'rule_default',
        activeProfileId: 'prof_paid_primary',
        state: 'needs_approval',
        stateReason: 'approval_requested',
        progressStep: 2,
        pendingApproval: {
          approvalId: 'appr_01',
          actionKind: 'shell_exec',
          description: 'Run headless verification check inside isolated worktree wt_01.',
          targetPath: 'scripts/camera.gd',
        },
        startedAt: '2026-12-28T23:10:04Z',
        createdAt: t,
        updatedAt: '2026-12-28T23:10:18Z',
        terminalBuffer: [
          'Gantry session run_01 attached (cwd: ~/.gantry/worktrees/driftline/wt_01)',
          '[acp] initialized protocol session · key_ref=KEY_REF_1',
          '[tool] read_file scripts/camera.gd (142 lines)',
          '[edit] clamped delta to max_delta = 0.05 in _physics_process',
          '[pause] awaiting approval appr_01: run verification command',
        ],
      },
      {
        id: 'run_02',
        taskId: 'task_02',
        projectId: 'proj_android',
        workspaceId: 'wt_02',
        title: 'Preserve nav backstack on rotation',
        adapterId: 'fake-replay',
        adapterTier: 'structured_cli',
        routingRuleId: 'rule_default',
        activeProfileId: 'prof_paid_primary',
        state: 'waiting_input',
        stateReason: 'input_requested',
        progressStep: 1,
        pendingPrompt: 'Should scroll restoration apply when returning from deep links as well?',
        startedAt: '2026-12-28T23:11:02Z',
        createdAt: t,
        updatedAt: '2026-12-28T23:11:15Z',
        terminalBuffer: [
          'Gantry session run_02 attached (cwd: ~/.gantry/worktrees/pulsepad/wt_02)',
          '[cli] scanning navigation graph and state holders',
          '[pause] waiting_input: deep-link scroll restoration confirmation needed',
        ],
      },
      {
        id: 'run_03',
        taskId: 'task_03',
        projectId: 'proj_unreal',
        workspaceId: 'wt_03',
        title: 'Audit LOD transition thresholds',
        adapterId: 'pty-shell',
        adapterTier: 'pty',
        routingRuleId: 'rule_default',
        activeProfileId: 'prof_free_backup',
        state: 'running',
        stateReason: 'worktree_ready',
        progressStep: 1,
        startedAt: '2026-12-28T23:12:00Z',
        createdAt: t,
        updatedAt: '2026-12-28T23:12:12Z',
        terminalBuffer: [
          'Gantry PTY session run_03 attached (cwd: ~/.gantry/worktrees/foundrysim/wt_03)',
          '[router] failover http_429_rate_limit KEY_REF_1 -> KEY_REF_2',
          '[agent] inspecting Config/DefaultEngine.ini LOD settings...',
        ],
      },
      {
        id: 'run_04',
        taskId: 'task_04',
        projectId: 'proj_godot',
        workspaceId: 'wt_04',
        title: 'Add save-format migration test',
        adapterId: 'fake-replay',
        adapterTier: 'fake',
        routingRuleId: 'rule_default',
        activeProfileId: 'prof_paid_primary',
        state: 'done',
        stateReason: 'completed',
        progressStep: 3,
        exitCode: 0,
        startedAt: '2026-12-28T23:05:00Z',
        finishedAt: '2026-12-28T23:07:22Z',
        createdAt: '2026-12-28T23:04:55Z',
        updatedAt: '2026-12-28T23:07:22Z',
        terminalBuffer: [
          'Gantry session run_04 attached (cwd: ~/.gantry/worktrees/driftline/wt_04)',
          '[tool] created fixtures/save_v1_sample.json',
          '[done] end_turn · exit code 0',
        ],
      },
    ],
    events: [
      { seq: 101, runId: 'run_04', method: 'run.state_changed', kind: 'state', summary: 'queued -> running (worktree_ready)', createdAt: '2026-12-28T23:05:00Z' },
      { seq: 102, runId: 'run_04', method: 'run.state_changed', kind: 'state', summary: 'running -> done (completed)', createdAt: '2026-12-28T23:07:22Z' },
      { seq: 103, runId: 'run_01', method: 'run.state_changed', kind: 'state', summary: 'queued -> running (worktree_ready)', createdAt: '2026-12-28T23:10:04Z' },
      { seq: 104, runId: 'run_01', method: 'approval.requested', kind: 'approval', summary: 'appr_01 requested permission to run verification check', createdAt: '2026-12-28T23:10:18Z' },
      { seq: 105, runId: 'run_01', method: 'run.state_changed', kind: 'state', summary: 'running -> needs_approval (approval_requested)', createdAt: '2026-12-28T23:10:18Z' },
      { seq: 106, runId: 'run_02', method: 'run.state_changed', kind: 'state', summary: 'running -> waiting_input (input_requested)', createdAt: '2026-12-28T23:11:15Z' },
      { seq: 107, runId: 'run_03', method: 'router.failover', kind: 'failover', summary: 'Failover KEY_REF_1 -> KEY_REF_2 (http_429_rate_limit)', createdAt: '2026-12-28T23:12:08Z' },
      { seq: 108, runId: 'run_01', method: 'router.budget_warning', kind: 'budget', summary: 'prof_paid_primary (KEY_REF_1) crossed 82% of daily soft budget', createdAt: '2026-12-28T23:12:09Z' },
      { seq: 109, runId: 'run_03', method: 'run.state_changed', kind: 'state', summary: 'queued -> running (worktree_ready)', createdAt: '2026-12-28T23:12:12Z' },
    ],
    usage: [
      { id: 'u_01', runId: 'run_04', profileId: 'prof_paid_primary', keyRef: 'KEY_REF_1', provider: 'provider_a', modelId: 'reasoning-pro', inputTokens: 4200, outputTokens: 1180, estimatedUsd: 0.14, httpStatus: 200, wasFailover: false, recordedAt: '2026-12-28T23:07:20Z' },
      { id: 'u_02', runId: 'run_01', profileId: 'prof_paid_primary', keyRef: 'KEY_REF_1', provider: 'provider_a', modelId: 'reasoning-pro', inputTokens: 6150, outputTokens: 980, estimatedUsd: 0.18, httpStatus: 200, wasFailover: false, recordedAt: '2026-12-28T23:10:17Z' },
      { id: 'u_03', runId: 'run_03', profileId: 'prof_free_backup', keyRef: 'KEY_REF_2', provider: 'provider_b', modelId: 'fast-coder-free', inputTokens: 2800, outputTokens: 640, estimatedUsd: 0, httpStatus: 200, wasFailover: true, recordedAt: '2026-12-28T23:12:10Z' },
    ],
    notifications: [
      {
        id: 'notif_01',
        runId: 'run_01',
        severity: 'attention',
        kind: 'approval_requested',
        title: 'Approval needed · Clamp camera delta jitter',
        body: 'appr_01 requests permission to run verification check inside worktree wt_01.',
        acknowledgedAt: null,
        createdAt: '2026-12-28T23:10:18Z',
      },
      {
        id: 'notif_02',
        runId: 'run_02',
        severity: 'attention',
        kind: 'input_requested',
        title: 'Input needed · Preserve nav backstack on rotation',
        body: 'Should scroll restoration apply when returning from deep links as well?',
        acknowledgedAt: null,
        createdAt: '2026-12-28T23:11:15Z',
      },
      {
        id: 'notif_03',
        runId: 'run_01',
        severity: 'warning',
        kind: 'budget_warning',
        title: 'Budget warning · KEY_REF_1 at 82%',
        body: 'Primary Paid Tier crossed the 80% soft daily budget threshold ($8.20 / $10.00).',
        acknowledgedAt: null,
        createdAt: '2026-12-28T23:12:09Z',
      },
    ],
  };
}

export function loadGantryState(): GantryState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw) as GantryState;
    if (!parsed || !Array.isArray(parsed.runs) || !Array.isArray(parsed.projects)) {
      return createSeedState();
    }
    return parsed;
  } catch {
    return createSeedState();
  }
}

export function saveGantryState(state: GantryState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}
