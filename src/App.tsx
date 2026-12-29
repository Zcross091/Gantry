import { useEffect, useState } from 'react';
import { Menu, RotateCcw, X } from 'lucide-react';
import { architectureMarkdown } from './data/architectureData';
import {
  canTransition,
  createSeedState,
  loadGantryState,
  nowIso,
  saveGantryState,
  slugifyBranch,
  type AdapterTier,
  type CacheMode,
  type EngineKind,
  type GantryState,
  type ProviderTier,
} from './store/gantryStore';
import { RunsBoardView } from './components/gantry/RunsBoardView';
import { ProjectsWorktreesView } from './components/gantry/ProjectsWorktreesView';
import { TerminalsView } from './components/gantry/TerminalsView';
import { InboxView } from './components/gantry/InboxView';
import { RouterKeysView } from './components/gantry/RouterKeysView';
import { SpecsHubView } from './components/gantry/SpecsHubView';
import { NewTaskModal } from './components/gantry/NewTaskModal';

type AppView = 'runs' | 'inbox' | 'projects' | 'terminals' | 'router' | 'specs';

const TOP_LINKS: { id: AppView; label: string }[] = [
  { id: 'runs', label: 'Runs' },
  { id: 'projects', label: 'Projects' },
  { id: 'terminals', label: 'Terminals' },
  { id: 'router', label: 'Router' },
  { id: 'specs', label: 'Specs' },
];

export default function App() {
  const [state, setState] = useState<GantryState>(() => loadGantryState());
  const [activeView, setActiveView] = useState<AppView>('runs');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [terminalRunId, setTerminalRunId] = useState<string | undefined>(undefined);
  const [showNewTask, setShowNewTask] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    saveGantryState(state);
  }, [state]);

  const unreadCount = state.notifications.filter((n) => !n.acknowledgedAt).length;
  const attentionCount = state.runs.filter(
    (r) => r.state === 'waiting_input' || r.state === 'needs_approval'
  ).length;

  const navigate = (view: AppView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDownloadSpec = () => {
    const blob = new Blob([architectureMarkdown], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'architecture.md';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCreateTask = (input: {
    projectId: string;
    title: string;
    prompt: string;
    adapterTier: AdapterTier;
    routingRuleId: string;
  }) => {
    setState((prev) => {
      const ts = nowIso();
      const idx = prev.runs.length + 1;
      const num = String(idx).padStart(2, '0');
      const proj = prev.projects.find((p) => p.id === input.projectId);
      const rule = prev.rules.find((r) => r.id === input.routingRuleId) ?? prev.rules[0];
      const wtId = `wt_${num}_${Date.now().toString(36).slice(-3)}`;
      const taskId = `task_${num}_${Date.now().toString(36).slice(-3)}`;
      const runId = `run_${num}`;
      const branchName = slugifyBranch(input.title);
      const worktreePath = `~/.gantry/worktrees/${(proj?.displayName ?? 'repo').toLowerCase().replace(/[^a-z0-9]+/g, '-')}/${wtId}`;
      const seq = prev.nextSeq;

      return {
        ...prev,
        lastClientSeq: prev.daemonConnected ? seq : prev.lastClientSeq,
        nextSeq: seq + 1,
        workspaces: [
          {
            id: wtId,
            projectId: input.projectId,
            branchName,
            worktreePath,
            engineProfile: proj?.engineKind ?? 'generic',
            cacheMode: 'isolated',
            status: 'ready',
            dirtyFiles: [],
            setupRan: false,
          },
          ...prev.workspaces,
        ],
        tasks: [
          {
            id: taskId,
            projectId: input.projectId,
            workspaceId: wtId,
            title: input.title,
            prompt: input.prompt,
            baseBranch: proj?.defaultBranch ?? 'main',
            engineProfile: proj?.engineKind ?? 'generic',
            createdAt: ts,
          },
          ...prev.tasks,
        ],
        runs: [
          {
            id: runId,
            taskId,
            projectId: input.projectId,
            workspaceId: wtId,
            title: input.title,
            adapterId:
              input.adapterTier === 'acp'
                ? 'acp-generic'
                : input.adapterTier === 'structured_cli'
                  ? 'cli-structured'
                  : input.adapterTier === 'pty'
                    ? 'pty-shell'
                    : 'fake-replay',
            adapterTier: input.adapterTier,
            routingRuleId: rule?.id ?? 'rule_default',
            activeProfileId: rule?.primaryProfileId ?? prev.profiles[0]?.id ?? 'prof_paid_primary',
            state: 'queued',
            stateReason: 'enqueued',
            progressStep: 0,
            createdAt: ts,
            updatedAt: ts,
            terminalBuffer: [
              `Gantry session ${runId} queued (${branchName})`,
              `worktree: ${worktreePath}`,
            ],
          },
          ...prev.runs,
        ],
        events: [
          ...prev.events,
          {
            seq,
            runId,
            method: 'run.state_changed',
            kind: 'state',
            summary: `Run ${runId} created in state queued (worktree ${wtId})`,
            createdAt: ts,
          },
        ],
      };
    });
    setActiveView('runs');
  };

  const handleAdvanceRun = (runId: string) => {
    setState((prev) => {
      const target = prev.runs.find((r) => r.id === runId);
      if (!target) return prev;
      const ts = nowIso();
      let seq = prev.nextSeq;
      const newEvents = [...prev.events];
      const newNotifs = [...prev.notifications];
      const newUsage = [...prev.usage];

      let nextState = target.state;
      let nextReason = target.stateReason;
      let nextStep = target.progressStep;
      let pendingPrompt = target.pendingPrompt;
      let pendingApproval = target.pendingApproval;
      const extraLines: string[] = [];

      if (target.state === 'queued' && canTransition('queued', 'running')) {
        nextState = 'running';
        nextReason = 'worktree_ready';
        nextStep = 1;
        extraLines.push('[daemon] isolated worktree ready · agent process started');
        newEvents.push({ seq: seq++, runId, method: 'run.state_changed', kind: 'state', summary: 'queued -> running (worktree_ready)', createdAt: ts });
      } else if (target.state === 'running') {
        if (target.progressStep <= 1 && canTransition('running', 'waiting_input')) {
          nextState = 'waiting_input';
          nextReason = 'input_requested';
          nextStep = 2;
          pendingPrompt = 'Confirm whether this change should also update existing unit fixtures.';
          extraLines.push('[agent] paused awaiting user input');
          newEvents.push({ seq: seq++, runId, method: 'run.state_changed', kind: 'state', summary: 'running -> waiting_input (input_requested)', createdAt: ts });
          newNotifs.unshift({
            id: `notif_${Date.now().toString(36)}`,
            runId,
            severity: 'attention',
            kind: 'input_requested',
            title: `Input needed · ${target.title}`,
            body: pendingPrompt,
            acknowledgedAt: null,
            createdAt: ts,
          });
        } else if (target.progressStep === 2 && canTransition('running', 'needs_approval')) {
          nextState = 'needs_approval';
          nextReason = 'approval_requested';
          nextStep = 3;
          pendingApproval = {
            approvalId: `appr_${target.id}`,
            actionKind: 'shell_exec',
            description: `Run verification command inside worktree ${target.workspaceId}.`,
          };
          extraLines.push(`[agent] approval requested (${pendingApproval.approvalId})`);
          newEvents.push({ seq: seq++, runId, method: 'run.state_changed', kind: 'state', summary: 'running -> needs_approval (approval_requested)', createdAt: ts });
          newNotifs.unshift({
            id: `notif_${Date.now().toString(36)}`,
            runId,
            severity: 'attention',
            kind: 'approval_requested',
            title: `Approval needed · ${target.title}`,
            body: pendingApproval.description,
            acknowledgedAt: null,
            createdAt: ts,
          });
        } else if (canTransition('running', 'done')) {
          nextState = 'done';
          nextReason = 'completed';
          nextStep = 4;
          extraLines.push('[done] task completed · exit code 0');
          newEvents.push({ seq: seq++, runId, method: 'run.state_changed', kind: 'state', summary: 'running -> done (completed)', createdAt: ts });
          const prof = prev.profiles.find((p) => p.id === target.activeProfileId);
          if (prof) {
            newUsage.push({
              id: `u_${Date.now().toString(36)}`,
              runId,
              profileId: prof.id,
              keyRef: prof.keyRef,
              provider: prof.provider,
              modelId: prof.modelId,
              inputTokens: 3200,
              outputTokens: 760,
              estimatedUsd: prof.tier === 'paid' ? 0.12 : 0,
              httpStatus: 200,
              wasFailover: false,
              recordedAt: ts,
            });
          }
          newNotifs.unshift({
            id: `notif_${Date.now().toString(36)}`,
            runId,
            severity: 'info',
            kind: 'completed',
            title: `Completed · ${target.title}`,
            body: 'Run finished normally inside its isolated worktree.',
            acknowledgedAt: null,
            createdAt: ts,
          });
        }
      }

      return {
        ...prev,
        nextSeq: seq,
        lastClientSeq: seq - 1,
        runs: prev.runs.map((r) =>
          r.id === runId
            ? {
                ...r,
                state: nextState,
                stateReason: nextReason,
                progressStep: nextStep,
                pendingPrompt,
                pendingApproval,
                exitCode: nextState === 'done' ? 0 : r.exitCode,
                finishedAt: nextState === 'done' ? ts : r.finishedAt,
                updatedAt: ts,
                terminalBuffer: [...r.terminalBuffer, ...extraLines],
              }
            : r
        ),
        events: newEvents,
        notifications: newNotifs,
        usage: newUsage,
      };
    });
  };

  const handleSendInput = (runId: string, text: string) => {
    setState((prev) => {
      const target = prev.runs.find((r) => r.id === runId);
      if (!target || !canTransition(target.state, 'running')) return prev;
      const ts = nowIso();
      const seq = prev.nextSeq;
      return {
        ...prev,
        nextSeq: seq + 1,
        lastClientSeq: seq,
        runs: prev.runs.map((r) =>
          r.id === runId
            ? {
                ...r,
                state: 'running',
                stateReason: 'user_replied',
                pendingPrompt: undefined,
                updatedAt: ts,
                terminalBuffer: [...r.terminalBuffer, `[user] ${text}`, '[agent] resumed running'],
              }
            : r
        ),
        events: [
          ...prev.events,
          { seq, runId, method: 'run.state_changed', kind: 'state', summary: `waiting_input -> running (user replied)`, createdAt: ts },
        ],
      };
    });
  };

  const handleRespondApproval = (runId: string, allow: boolean) => {
    setState((prev) => {
      const target = prev.runs.find((r) => r.id === runId);
      if (!target) return prev;
      const to = allow ? 'running' : 'cancelled';
      if (!canTransition(target.state, to)) return prev;
      const ts = nowIso();
      const seq = prev.nextSeq;
      return {
        ...prev,
        nextSeq: seq + 1,
        lastClientSeq: seq,
        runs: prev.runs.map((r) =>
          r.id === runId
            ? {
                ...r,
                state: to,
                stateReason: allow ? 'approval_allowed' : 'approval_denied',
                pendingApproval: undefined,
                finishedAt: allow ? r.finishedAt : ts,
                updatedAt: ts,
                terminalBuffer: [
                  ...r.terminalBuffer,
                  allow ? '[approval] allowed — resuming execution' : '[approval] denied — cancelled run',
                ],
              }
            : r
        ),
        events: [
          ...prev.events,
          {
            seq,
            runId,
            method: 'run.state_changed',
            kind: 'state',
            summary: `needs_approval -> ${to} (${allow ? 'allowed' : 'denied'})`,
            createdAt: ts,
          },
        ],
      };
    });
  };

  const handleCancelRun = (runId: string) => {
    setState((prev) => {
      const target = prev.runs.find((r) => r.id === runId);
      if (!target || !canTransition(target.state, 'cancelled')) return prev;
      const ts = nowIso();
      const seq = prev.nextSeq;
      return {
        ...prev,
        nextSeq: seq + 1,
        lastClientSeq: seq,
        runs: prev.runs.map((r) =>
          r.id === runId
            ? {
                ...r,
                state: 'cancelled',
                stateReason: 'user_requested',
                pendingApproval: undefined,
                pendingPrompt: undefined,
                finishedAt: ts,
                updatedAt: ts,
                terminalBuffer: [...r.terminalBuffer, '[cancel] session terminated by user'],
              }
            : r
        ),
        events: [
          ...prev.events,
          { seq, runId, method: 'run.state_changed', kind: 'state', summary: `${target.state} -> cancelled (user_requested)`, createdAt: ts },
        ],
      };
    });
  };

  const handleKillAgent = (runId: string) => {
    setState((prev) => {
      const target = prev.runs.find((r) => r.id === runId);
      if (!target || !canTransition(target.state, 'failed')) return prev;
      const ts = nowIso();
      const seq = prev.nextSeq;
      return {
        ...prev,
        nextSeq: seq + 1,
        lastClientSeq: seq,
        runs: prev.runs.map((r) =>
          r.id === runId
            ? {
                ...r,
                state: 'failed',
                stateReason: 'agent_process_exited',
                exitCode: 137,
                finishedAt: ts,
                updatedAt: ts,
                terminalBuffer: [...r.terminalBuffer, '[supervisor] child exited (code 137) · worktree preserved'],
              }
            : r
        ),
        events: [
          ...prev.events,
          { seq, runId, method: 'run.state_changed', kind: 'state', summary: `${target.state} -> failed (agent_process_exited, code 137)`, createdAt: ts },
        ],
        notifications: [
          {
            id: `notif_${Date.now().toString(36)}`,
            runId,
            severity: 'error',
            kind: 'agent_exited',
            title: `Agent killed · ${target.title}`,
            body: 'Child process exited unexpectedly (code 137). Worktree preserved for inspection.',
            acknowledgedAt: null,
            createdAt: ts,
          },
          ...prev.notifications,
        ],
      };
    });
  };

  const handleSimulateDaemonCrash = () => {
    setState((prev) => ({
      ...prev,
      daemonConnected: false,
    }));
  };

  const handleSimulateReconnect = () => {
    setState((prev) => {
      const ts = nowIso();
      let seq = prev.nextSeq;
      const newEvents = [...prev.events];
      const newNotifs = [...prev.notifications];
      const updatedRuns = prev.runs.map((r) => {
        if (r.state === 'queued' || r.state === 'running' || r.state === 'waiting_input' || r.state === 'needs_approval') {
          newEvents.push({
            seq: seq++,
            runId: r.id,
            method: 'run.state_changed',
            kind: 'state',
            summary: `${r.state} -> failed (daemon_crash_reconciled)`,
            createdAt: ts,
          });
          newNotifs.unshift({
            id: `notif_rec_${r.id}_${seq}`,
            runId: r.id,
            severity: 'warning',
            kind: 'daemon_crash_reconciled',
            title: `Reconciled · ${r.title}`,
            body: 'Marked failed on daemon restart. Worktree was preserved on disk.',
            acknowledgedAt: null,
            createdAt: ts,
          });
          return {
            ...r,
            state: 'failed' as const,
            stateReason: 'daemon_crash_reconciled',
            pendingApproval: undefined,
            pendingPrompt: undefined,
            finishedAt: ts,
            updatedAt: ts,
            terminalBuffer: [...r.terminalBuffer, '[daemon] reconciled orphaned run -> failed (worktree preserved)'],
          };
        }
        return r;
      });
      return {
        ...prev,
        daemonConnected: true,
        daemonPid: prev.daemonPid + 137,
        nextSeq: seq,
        lastClientSeq: seq - 1,
        runs: updatedRuns,
        events: newEvents,
        notifications: newNotifs,
      };
    });
  };

  const handleFailoverForRule = (ruleId: string, runId?: string) => {
    setState((prev) => {
      const rule = prev.rules.find((r) => r.id === ruleId) ?? prev.rules[0];
      if (!rule || !rule.fallbackProfileId) return prev;
      const fromProf = prev.profiles.find((p) => p.id === rule.primaryProfileId);
      const toProf = prev.profiles.find((p) => p.id === rule.fallbackProfileId);
      if (!fromProf || !toProf) return prev;
      const ts = nowIso();
      const seq = prev.nextSeq;
      const targetRunId = runId ?? prev.runs.find((r) => r.state === 'running')?.id ?? prev.runs[0]?.id ?? null;

      return {
        ...prev,
        nextSeq: seq + 1,
        lastClientSeq: seq,
        runs: targetRunId
          ? prev.runs.map((r) =>
              r.id === targetRunId
                ? {
                    ...r,
                    activeProfileId: toProf.id,
                    terminalBuffer: [
                      ...r.terminalBuffer,
                      `[router] failover http_429_rate_limit ${fromProf.keyRef} -> ${toProf.keyRef}`,
                    ],
                  }
                : r
            )
          : prev.runs,
        events: [
          ...prev.events,
          {
            seq,
            runId: targetRunId,
            method: 'router.failover',
            kind: 'failover',
            summary: `Failover ${fromProf.keyRef} -> ${toProf.keyRef} (http_429_rate_limit)`,
            createdAt: ts,
          },
        ],
        usage: targetRunId
          ? [
              ...prev.usage,
              {
                id: `u_fo_${seq}`,
                runId: targetRunId,
                profileId: toProf.id,
                keyRef: toProf.keyRef,
                provider: toProf.provider,
                modelId: toProf.modelId,
                inputTokens: 1950,
                outputTokens: 480,
                estimatedUsd: toProf.tier === 'paid' ? 0.08 : 0,
                httpStatus: 200,
                wasFailover: true,
                recordedAt: ts,
              },
            ]
          : prev.usage,
        notifications: [
          {
            id: `notif_fo_${seq}`,
            runId: targetRunId,
            severity: 'warning',
            kind: 'router_failover',
            title: `Failover · ${fromProf.keyRef} → ${toProf.keyRef}`,
            body: `Rule "${rule.name}" switched to backup profile after HTTP 429 rate limit.`,
            acknowledgedAt: null,
            createdAt: ts,
          },
          ...prev.notifications,
        ],
      };
    });
  };

  const handleAddProject = (input: {
    displayName: string;
    rootPath: string;
    defaultBranch: string;
    engineKind: EngineKind;
    setupCommand: string;
  }) => {
    setState((prev) => ({
      ...prev,
      projects: [
        {
          id: `proj_${Date.now().toString(36)}`,
          ...input,
          createdAt: nowIso(),
        },
        ...prev.projects,
      ],
    }));
  };

  const handleToggleDirty = (workspaceId: string) => {
    setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((w) => {
        if (w.id !== workspaceId) return w;
        const dirty = w.dirtyFiles.length === 0;
        return {
          ...w,
          dirtyFiles: dirty ? ['?? .gantry-uncommitted-edit'] : [],
          status: dirty ? 'dirty' : 'ready',
        };
      }),
    }));
  };

  const handleRunSetup = (workspaceId: string) => {
    setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((w) =>
        w.id === workspaceId
          ? {
              ...w,
              setupRan: true,
              dirtyFiles: w.dirtyFiles.includes('?? .gantry-setup-ok')
                ? w.dirtyFiles
                : [...w.dirtyFiles, '?? .gantry-setup-ok'],
              status: 'dirty',
            }
          : w
      ),
    }));
  };

  const handleChangeCacheMode = (workspaceId: string, mode: CacheMode) => {
    setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, cacheMode: mode } : w
      ),
    }));
  };

  const handleRemoveWorktree = (
    workspaceId: string,
    force: boolean
  ): { ok: boolean; error?: string } => {
    const target = state.workspaces.find((w) => w.id === workspaceId);
    if (!target) return { ok: false, error: 'Worktree not found.' };
    if (!force && target.dirtyFiles.length > 0) {
      return {
        ok: false,
        error: `'${target.worktreePath}' contains modified or untracked files (${target.dirtyFiles.join(', ')}). Confirm force remove to discard.`,
      };
    }
    setState((prev) => ({
      ...prev,
      workspaces: prev.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, status: 'removed', dirtyFiles: [] } : w
      ),
    }));
    return { ok: true };
  };

  const handleAddProfile = (input: {
    displayName: string;
    provider: string;
    tier: ProviderTier;
    modelId: string;
    keyRef: string;
    softBudgetUsd: number | null;
  }) => {
    setState((prev) => ({
      ...prev,
      profiles: [
        ...prev.profiles,
        {
          id: `prof_${Date.now().toString(36)}`,
          ...input,
          keyPresent: true,
          enabled: true,
          budgetWindow: input.softBudgetUsd ? 'daily' : null,
          spentUsd: 0,
        },
      ],
    }));
  };

  const handleAppendTerminalLine = (runId: string, line: string) => {
    setState((prev) => ({
      ...prev,
      runs: prev.runs.map((r) =>
        r.id === runId ? { ...r, terminalBuffer: [...r.terminalBuffer, line] } : r
      ),
    }));
  };

  const renderMain = () => {
    switch (activeView) {
      case 'runs':
        return (
          <RunsBoardView
            state={state}
            selectedProjectFilter={projectFilter}
            onStartNewTask={() => setShowNewTask(true)}
            onSelectTerminal={(id) => {
              setTerminalRunId(id);
              navigate('terminals');
            }}
            onAdvanceRun={handleAdvanceRun}
            onSendInput={handleSendInput}
            onRespondApproval={handleRespondApproval}
            onCancelRun={handleCancelRun}
            onKillAgent={handleKillAgent}
            onSimulateDaemonCrash={handleSimulateDaemonCrash}
            onSimulateReconnect={handleSimulateReconnect}
            onSimulateFailover={(runId) => {
              const run = state.runs.find((r) => r.id === runId);
              handleFailoverForRule(run?.routingRuleId ?? state.rules[0]?.id ?? '', runId);
            }}
          />
        );
      case 'inbox':
        return (
          <InboxView
            state={state}
            onAckNotification={(id) =>
              setState((prev) => ({
                ...prev,
                notifications: prev.notifications.map((n) =>
                  n.id === id ? { ...n, acknowledgedAt: nowIso() } : n
                ),
              }))
            }
            onAckAll={() =>
              setState((prev) => ({
                ...prev,
                notifications: prev.notifications.map((n) => ({
                  ...n,
                  acknowledgedAt: n.acknowledgedAt ?? nowIso(),
                })),
              }))
            }
            onSendInput={handleSendInput}
            onRespondApproval={handleRespondApproval}
          />
        );
      case 'projects':
        return (
          <ProjectsWorktreesView
            state={state}
            onAddProject={handleAddProject}
            onToggleDirty={handleToggleDirty}
            onRunSetup={handleRunSetup}
            onChangeCacheMode={handleChangeCacheMode}
            onRemoveWorktree={handleRemoveWorktree}
          />
        );
      case 'terminals':
        return (
          <TerminalsView
            state={state}
            initialRunId={terminalRunId}
            onAppendTerminalLine={handleAppendTerminalLine}
          />
        );
      case 'router':
        return (
          <RouterKeysView
            state={state}
            onAddProfile={handleAddProfile}
            onToggleProfile={(id) =>
              setState((prev) => ({
                ...prev,
                profiles: prev.profiles.map((p) =>
                  p.id === id ? { ...p, enabled: !p.enabled } : p
                ),
              }))
            }
            onToggleKeyPresence={(id) =>
              setState((prev) => ({
                ...prev,
                profiles: prev.profiles.map((p) =>
                  p.id === id ? { ...p, keyPresent: !p.keyPresent } : p
                ),
              }))
            }
            onSimulateRuleFailover={(ruleId) => handleFailoverForRule(ruleId)}
          />
        );
      case 'specs':
        return <SpecsHubView onDownloadSpec={handleDownloadSpec} />;
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F172A] flex flex-col">
      {/* Strict 3-zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#DDE2E8]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigate('runs')}
            className="font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Gantry
          </button>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#526071]"
            aria-label="Primary navigation"
          >
            {TOP_LINKS.map((link) => {
              const isActive = activeView === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => navigate(link.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    isActive
                      ? 'text-[#0F172A] border-[#1D4ED8]'
                      : 'border-transparent hover:text-[#0F172A]'
                  }`}
                >
                  {link.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowNewTask(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New Task
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              className="md:hidden p-2 text-[#334155] hover:bg-[#F1F3F6] rounded-lg cursor-pointer"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="md:hidden border-t border-[#DDE2E8] bg-white px-4 py-3 space-y-1">
            {(
              [
                { id: 'runs', label: 'Runs' },
                { id: 'inbox', label: `Inbox (${unreadCount})` },
                { id: 'projects', label: 'Projects & Worktrees' },
                { id: 'terminals', label: 'Terminals' },
                { id: 'router', label: 'Model Router' },
                { id: 'specs', label: 'Specs & Source' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full text-left px-3 py-2 text-sm rounded-lg cursor-pointer ${
                  activeView === item.id
                    ? 'bg-[#EFF4FF] text-[#1D4ED8] font-medium'
                    : 'text-[#334155] hover:bg-[#F6F7F9]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      {/* Main Workspace */}
      <div className="flex-1 w-full max-w-[1440px] mx-auto flex">
        <aside className="hidden lg:block w-60 shrink-0 border-r border-[#DDE2E8] bg-white/60">
          <div className="sticky top-14 p-5 space-y-6">
            <nav className="space-y-0.5" aria-label="Workspace sections">
              {(
                [
                  { id: 'runs', label: 'Parallel Runs', count: state.runs.length },
                  { id: 'inbox', label: 'Approvals & Inbox', count: unreadCount + attentionCount > 0 ? unreadCount : undefined },
                  { id: 'projects', label: 'Projects & Worktrees' },
                  { id: 'terminals', label: 'Terminals' },
                  { id: 'router', label: 'Model Router & Keys' },
                  { id: 'specs', label: 'Specs & Rust Source' },
                ] as const
              ).map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-sm rounded-lg transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#EFF4FF] text-[#1D4ED8] font-medium'
                        : 'text-[#334155] hover:bg-[#F1F3F6] hover:text-[#0F172A]'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    {'count' in item && item.count !== undefined && (
                      <span className="font-mono text-[11px] tabular-nums text-[#526071]">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="pt-4 border-t border-[#DDE2E8] space-y-1.5">
              <div className="px-2.5 text-xs font-semibold text-[#526071]">Projects</div>
              <button
                type="button"
                onClick={() => {
                  setProjectFilter('all');
                  navigate('runs');
                }}
                className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md cursor-pointer ${
                  projectFilter === 'all' ? 'font-medium text-[#0F172A] bg-[#F1F3F6]' : 'text-[#526071] hover:text-[#0F172A]'
                }`}
              >
                All projects
              </button>
              {state.projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setProjectFilter(p.id);
                    navigate('runs');
                  }}
                  className={`w-full text-left px-2.5 py-1.5 text-xs rounded-md truncate cursor-pointer ${
                    projectFilter === p.id ? 'font-medium text-[#0F172A] bg-[#F1F3F6]' : 'text-[#526071] hover:text-[#0F172A]'
                  }`}
                >
                  {p.displayName}
                </button>
              ))}
            </div>

            <div className="pt-4 border-t border-[#DDE2E8] px-2.5 space-y-2">
              <div className="text-xs text-[#526071] leading-relaxed">
                Demo state is saved locally in this browser.
              </div>
              <button
                type="button"
                onClick={() => setState(createSeedState())}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#526071] hover:text-[#0F172A] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset demo data
              </button>
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-10 py-8 sm:py-10">
          {renderMain()}
        </main>
      </div>

      {showNewTask && (
        <NewTaskModal
          state={state}
          onClose={() => setShowNewTask(false)}
          onCreate={handleCreateTask}
        />
      )}
    </div>
  );
}
