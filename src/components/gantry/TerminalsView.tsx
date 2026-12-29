import { useState } from 'react';
import type { GantryState } from '../../store/gantryStore';
import { XTermPane } from './XTermPane';

interface TerminalsViewProps {
  state: GantryState;
  initialRunId?: string;
  onAppendTerminalLine: (runId: string, line: string) => void;
}

export function TerminalsView({
  state,
  initialRunId,
  onAppendTerminalLine,
}: TerminalsViewProps) {
  const [selectedRunId, setSelectedRunId] = useState<string>(
    initialRunId && state.runs.some((r) => r.id === initialRunId)
      ? initialRunId
      : state.runs[0]?.id ?? ''
  );

  const activeRun =
    state.runs.find((r) => r.id === selectedRunId) ?? state.runs[0];
  const activeWorkspace = state.workspaces.find(
    (w) => w.id === activeRun?.workspaceId
  );

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-[#526071]">
          xterm.js live terminal panes · ephemeral ring buffer (not stored byte-for-byte in SQLite)
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Terminals
        </h1>
      </div>

      {/* Run selector tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg self-start inline-flex" role="tablist">
        {state.runs.map((run) => {
          const active = activeRun?.id === run.id;
          return (
            <button
              key={run.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedRunId(run.id)}
              className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#526071] hover:text-[#0F172A]'
              }`}
            >
              {run.id} · {run.state}
            </button>
          );
        })}
      </div>

      {activeRun ? (
        <div className="space-y-3">
          <XTermPane
            key={activeRun.id}
            run={activeRun}
            workspace={activeWorkspace}
            onAppendLine={onAppendTerminalLine}
          />
          <p className="text-xs text-[#526071]">
            Interactive simulated shell attached to <code className="font-mono text-[#0F172A]">{activeWorkspace?.worktreePath ?? 'worktree'}</code>. Try typing <code className="font-mono text-[#0F172A]">help</code>, <code className="font-mono text-[#0F172A]">status</code>, <code className="font-mono text-[#0F172A]">ls</code>, <code className="font-mono text-[#0F172A]">git status</code>, or <code className="font-mono text-[#0F172A]">git diff</code>.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#DDE2E8] rounded-xl p-8 text-sm text-[#526071]">
          No runs available. Create a task first to attach a terminal session.
        </div>
      )}
    </div>
  );
}
