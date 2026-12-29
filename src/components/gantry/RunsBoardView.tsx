import { useMemo, useState } from 'react';
import { Play, RefreshCw, SquareTerminal, Zap } from 'lucide-react';
import type { GantryState, Run } from '../../store/gantryStore';
import type { RunState } from '../../data/architectureData';

interface RunsBoardViewProps {
  state: GantryState;
  selectedProjectFilter: string | 'all';
  onStartNewTask: () => void;
  onSelectTerminal: (runId: string) => void;
  onAdvanceRun: (runId: string) => void;
  onSendInput: (runId: string, text: string) => void;
  onRespondApproval: (runId: string, allow: boolean) => void;
  onCancelRun: (runId: string) => void;
  onKillAgent: (runId: string) => void;
  onSimulateDaemonCrash: () => void;
  onSimulateReconnect: () => void;
  onSimulateFailover: (runId: string) => void;
}

const STATE_COLOR: Record<RunState, string> = {
  queued: 'text-[#475569]',
  running: 'text-[#1D4ED8]',
  waiting_input: 'text-[#B45309]',
  needs_approval: 'text-[#B45309]',
  done: 'text-[#15803D]',
  failed: 'text-[#B91C1C]',
  cancelled: 'text-[#475569]',
};

type FilterBucket = 'all' | 'active' | 'attention' | 'done';

export function RunsBoardView({
  state,
  selectedProjectFilter,
  onStartNewTask,
  onSelectTerminal,
  onAdvanceRun,
  onSendInput,
  onRespondApproval,
  onCancelRun,
  onKillAgent,
  onSimulateDaemonCrash,
  onSimulateReconnect,
  onSimulateFailover,
}: RunsBoardViewProps) {
  const [bucket, setBucket] = useState<FilterBucket>('all');
  const [selectedRunId, setSelectedRunId] = useState<string>(state.runs[0]?.id ?? '');
  const [replyText, setReplyText] = useState('');

  const filteredRuns = useMemo(() => {
    return state.runs.filter((run) => {
      if (selectedProjectFilter !== 'all' && run.projectId !== selectedProjectFilter) return false;
      if (bucket === 'active') return run.state === 'queued' || run.state === 'running';
      if (bucket === 'attention') return run.state === 'waiting_input' || run.state === 'needs_approval';
      if (bucket === 'done') return run.state === 'done' || run.state === 'failed' || run.state === 'cancelled';
      return true;
    });
  }, [state.runs, selectedProjectFilter, bucket]);

  const activeRun: Run | undefined =
    filteredRuns.find((r) => r.id === selectedRunId) ??
    state.runs.find((r) => r.id === selectedRunId) ??
    filteredRuns[0];

  const runEvents = useMemo(() => {
    if (!activeRun) return [];
    return state.events.filter((e) => e.runId === activeRun.id).slice().reverse();
  }, [state.events, activeRun]);

  const activeCount = state.runs.filter((r) => r.state === 'running' || r.state === 'queued').length;
  const attentionCount = state.runs.filter((r) => r.state === 'waiting_input' || r.state === 'needs_approval').length;
  const totalSpend = state.profiles.reduce((sum, p) => sum + p.spentUsd, 0);

  const projectName = (projectId: string) =>
    state.projects.find((p) => p.id === projectId)?.displayName ?? projectId;
  const profileById = (profileId: string) =>
    state.profiles.find((p) => p.id === profileId);

  return (
    <div className="space-y-8">
      {/* Header + Daemon Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#526071] tabular-nums">
            workbench-daemon pid {state.daemonPid} · {state.daemonConnected ? 'Connected' : 'Disconnected'} · seq {state.lastClientSeq}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Parallel Runs
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {state.daemonConnected ? (
            <button
              type="button"
              onClick={onSimulateDaemonCrash}
              className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] bg-white border border-[#DDE2E8] hover:bg-[#FEF2F2] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Simulate daemon crash
            </button>
          ) : (
            <button
              type="button"
              onClick={onSimulateReconnect}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reconnect &amp; reconcile
            </button>
          )}
          <button
            type="button"
            onClick={onStartNewTask}
            className="px-3.5 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#DDE2E8] hover:bg-[#F1F3F6] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New task run
          </button>
        </div>
      </div>

      {/* Disconnect recovery notice */}
      {!state.daemonConnected && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-[#991B1B]">
            Background daemon socket dropped at <code className="font-mono text-xs">seq {state.lastClientSeq}</code>. Committed SQLite WAL state and task worktrees remain preserved on disk.
          </p>
          <button
            type="button"
            onClick={onSimulateReconnect}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Restart &amp; reconcile
          </button>
        </div>
      )}

      {/* Metrics row */}
      <div className="border-t border-b border-[#DDE2E8] py-5 grid grid-cols-2 lg:grid-cols-4 gap-6">
        <div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">{activeCount}</div>
          <div className="mt-0.5 text-xs text-[#526071]">Queued or running</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-[#B45309] tabular-nums">{attentionCount}</div>
          <div className="mt-0.5 text-xs text-[#526071]">Needs input or approval</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">{state.workspaces.filter((w) => w.status !== 'removed').length}</div>
          <div className="mt-0.5 text-xs text-[#526071]">Isolated worktrees</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">${totalSpend.toFixed(2)}</div>
          <div className="mt-0.5 text-xs text-[#526071]">Tracked profile spend</div>
        </div>
      </div>

      {/* Filter bar */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg" role="tablist">
        {(
          [
            { id: 'all', label: `All (${state.runs.length})` },
            { id: 'active', label: `Active (${activeCount})` },
            { id: 'attention', label: `Attention (${attentionCount})` },
            { id: 'done', label: 'Finished' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={bucket === tab.id}
            onClick={() => setBucket(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
              bucket === tab.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#526071] hover:text-[#0F172A]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Master-detail runs list & inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          {filteredRuns.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-medium text-[#0F172A]">No runs match this filter</p>
              <p className="text-xs text-[#526071]">Create a new task or switch filter tabs.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                    <th className="py-2.5 px-4">Task</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Project</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Tier</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Key Ref</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDE2E8]">
                  {filteredRuns.map((run) => {
                    const isSelected = activeRun?.id === run.id;
                    const prof = profileById(run.activeProfileId);
                    return (
                      <tr
                        key={run.id}
                        onClick={() => setSelectedRunId(run.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EFF4FF]' : 'hover:bg-[#F6F7F9]'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#0F172A] leading-snug">{run.title}</div>
                          <div className="font-mono text-[11px] text-[#526071]">{run.id}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#526071] whitespace-nowrap">
                          {projectName(run.projectId)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#334155] whitespace-nowrap">
                          {run.adapterTier}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#334155] whitespace-nowrap">
                          {prof?.keyRef ?? '—'}
                        </td>
                        <td className={`py-3 px-4 font-mono text-xs font-semibold whitespace-nowrap ${STATE_COLOR[run.state]}`}>
                          {run.state}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Selected Run Inspector */}
        <aside className="xl:col-span-5 bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-5">
          {activeRun ? (
            <>
              <div className="space-y-1.5 pb-4 border-b border-[#DDE2E8]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#526071]">
                  <span className="font-mono">{activeRun.id}</span>
                  <code className={`font-mono font-semibold ${STATE_COLOR[activeRun.state]}`}>
                    {activeRun.state}
                  </code>
                </div>
                <h2 className="text-lg font-semibold text-[#0F172A]">{activeRun.title}</h2>
                <p className="text-xs text-[#526071]">
                  {projectName(activeRun.projectId)} · {activeRun.adapterId} · {profileById(activeRun.activeProfileId)?.keyRef ?? 'KEY_REF_1'}
                </p>
              </div>

              {/* Action controls */}
              <div className="flex flex-wrap gap-2">
                {(activeRun.state === 'queued' || activeRun.state === 'running') && (
                  <button
                    type="button"
                    disabled={!state.daemonConnected}
                    onClick={() => onAdvanceRun(activeRun.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {activeRun.state === 'queued' ? 'Start run' : 'Step agent'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectTerminal(activeRun.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <SquareTerminal className="w-3.5 h-3.5" />
                  Open terminal
                </button>
                {activeRun.state === 'running' && (
                  <>
                    <button
                      type="button"
                      disabled={!state.daemonConnected}
                      onClick={() => onSimulateFailover(activeRun.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Simulate 429
                    </button>
                    <button
                      type="button"
                      disabled={!state.daemonConnected}
                      onClick={() => onKillAgent(activeRun.id)}
                      className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Kill agent
                    </button>
                  </>
                )}
                {(activeRun.state === 'queued' ||
                  activeRun.state === 'running' ||
                  activeRun.state === 'waiting_input' ||
                  activeRun.state === 'needs_approval') && (
                  <button
                    type="button"
                    disabled={!state.daemonConnected}
                    onClick={() => onCancelRun(activeRun.id)}
                    className="px-3 py-1.5 text-xs font-medium text-[#475569] bg-white border border-[#DDE2E8] hover:bg-[#F6F7F9] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Cancel run
                  </button>
                )}
              </div>

              {/* Waiting input prompt */}
              {activeRun.state === 'waiting_input' && (
                <div className="p-4 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg space-y-2.5">
                  <div className="text-xs font-semibold text-[#92400E]">Waiting for user input</div>
                  <p className="text-xs text-[#78350F] leading-relaxed">
                    {activeRun.pendingPrompt ?? 'Agent requested clarification.'}
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Type reply..."
                      className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-[#E5E7EB] rounded-md text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const msg = replyText.trim() || 'Yes, proceed in the isolated worktree.';
                        onSendInput(activeRun.id, msg);
                        setReplyText('');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#B45309] hover:bg-[#92400E] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Send
                    </button>
                  </div>
                </div>
              )}

              {/* Needs approval prompt */}
              {activeRun.state === 'needs_approval' && activeRun.pendingApproval && (
                <div className="p-4 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg space-y-2.5">
                  <div className="text-xs font-semibold text-[#92400E]">
                    Approval requested · {activeRun.pendingApproval.approvalId}
                  </div>
                  <p className="text-xs text-[#78350F] leading-relaxed">
                    {activeRun.pendingApproval.description}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onRespondApproval(activeRun.id, true)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors cursor-pointer"
                    >
                      Allow
                    </button>
                    <button
                      type="button"
                      onClick={() => onRespondApproval(activeRun.id, false)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md transition-colors cursor-pointer"
                    >
                      Deny &amp; cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Event timeline */}
              <div className="pt-2 border-t border-[#DDE2E8] space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[#526071]">
                  <span>Persisted Event Stream</span>
                  <span className="tabular-nums">{runEvents.length} events</span>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-[#DDE2E8]">
                  {runEvents.length === 0 ? (
                    <p className="py-3 text-xs text-[#526071]">No persisted events yet for this run.</p>
                  ) : (
                    runEvents.map((ev) => (
                      <div key={ev.seq} className="py-2.5 space-y-0.5">
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span className="text-[#0F172A] font-medium">{ev.method}</span>
                          <span className="text-[#526071] tabular-nums">seq {ev.seq}</span>
                        </div>
                        <p className="text-xs text-[#526071] leading-relaxed">{ev.summary}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#526071]">Select a run to inspect its state and event stream.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
