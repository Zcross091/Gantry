import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  ALLOWED_TRANSITIONS,
  RUN_STATES,
  type RunState,
} from '../data/architectureData';

interface AuditEntry {
  seq: number;
  kind: 'ok' | 'rejected';
  from: RunState;
  to: RunState;
  trigger: string;
  message: string;
}

const TONE_CLASSES: Record<'cobalt' | 'nominal' | 'caution' | 'danger' | 'neutral', string> = {
  cobalt: 'text-[#1D4ED8]',
  nominal: 'text-[#15803D]',
  caution: 'text-[#B45309]',
  danger: 'text-[#B91C1C]',
  neutral: 'text-[#475569]',
};

const NODE_POSITIONS: { id: RunState; x: number; y: number }[] = [
  { id: 'queued', x: 60, y: 120 },
  { id: 'running', x: 260, y: 120 },
  { id: 'waiting_input', x: 260, y: 24 },
  { id: 'needs_approval', x: 260, y: 216 },
  { id: 'done', x: 495, y: 24 },
  { id: 'failed', x: 495, y: 120 },
  { id: 'cancelled', x: 495, y: 216 },
];

export function StateMachineView() {
  const [currentState, setCurrentState] = useState<RunState>('queued');
  const [nextSeq, setNextSeq] = useState<number>(101);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([
    {
      seq: 100,
      kind: 'ok',
      from: 'queued',
      to: 'queued',
      trigger: 'run.start',
      message: 'Initial run record inserted in state queued.',
    },
  ]);

  const currentMeta = RUN_STATES.find((s) => s.id === currentState)!;

  const attemptTransition = (target: RunState) => {
    const match = ALLOWED_TRANSITIONS.find(
      (t) => t.from === currentState && t.to === target
    );

    if (match) {
      const seq = nextSeq;
      setNextSeq((s) => s + 1);
      setCurrentState(target);
      setAuditLog((prev) => [
        {
          seq,
          kind: 'ok',
          from: currentState,
          to: target,
          trigger: match.trigger,
          message: `run.state_changed emitted · ${match.guard}`,
        },
        ...prev,
      ]);
    } else {
      const seq = nextSeq;
      setNextSeq((s) => s + 1);
      const reason =
        currentMeta.terminal
          ? `Terminal state ${currentState} allows no outgoing transitions. Start a new run to retry.`
          : currentState === target
            ? 'Self-transitions are disallowed. Use run.event for intra-state progress.'
            : `No allowed transition from ${currentState} to ${target}.`;
      setAuditLog((prev) => [
        {
          seq,
          kind: 'rejected',
          from: currentState,
          to: target,
          trigger: 'ERR_INVALID_TRANSITION (-32001)',
          message: reason,
        },
        ...prev,
      ]);
    }
  };

  const resetSimulator = () => {
    setCurrentState('queued');
    setNextSeq(101);
    setAuditLog([
      {
        seq: 100,
        kind: 'ok',
        from: 'queued',
        to: 'queued',
        trigger: 'run.start',
        message: 'Simulator reset to initial state queued.',
      },
    ]);
  };

  const allowedTargets = new Set(
    ALLOWED_TRANSITIONS.filter((t) => t.from === currentState).map((t) => t.to)
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-medium text-[#526071]">
            Section 3 · 7 states · 14 allowed transitions
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Run State Machine Simulator
          </h1>
          <p className="text-[15px] leading-relaxed text-[#334155]">
            Click any target state below to step through allowed transitions or verify that disallowed and terminal transitions return <code className="font-mono text-[13px] text-[#0F172A]">-32001 ERR_INVALID_TRANSITION</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={resetSimulator}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#DDE2E8] hover:bg-[#F1F3F6] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset to queued
        </button>
      </div>

      {/* Current State Diagram & Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white border border-[#DDE2E8] rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[#DDE2E8]">
            <div className="flex items-baseline gap-2.5">
              <span className="text-xs text-[#526071]">Current state</span>
              <code className={`font-mono text-base font-semibold ${TONE_CLASSES[currentMeta.tone]}`}>
                {currentState}
              </code>
              {currentMeta.terminal && (
                <span className="text-xs text-[#526071]">· Terminal</span>
              )}
            </div>
            <span className="text-xs text-[#526071] tabular-nums">
              Next seq: {nextSeq}
            </span>
          </div>

          <div className="overflow-x-auto">
            <svg
              viewBox="0 0 680 286"
              className="w-full min-w-[520px] h-auto"
              role="img"
              aria-label="Run state machine graph"
            >
              {/* Transition connectors */}
              <g stroke="#CBD5E1" strokeWidth="1.5" fill="none">
                {/* queued -> running */}
                <line x1="200" y1="142" x2="260" y2="142" />
                {/* running <-> waiting_input */}
                <line x1="335" y1="120" x2="335" y2="68" />
                {/* running <-> needs_approval */}
                <line x1="335" y1="164" x2="335" y2="216" />
                {/* running -> done / failed / cancelled */}
                <path d="M410 132 L452 132 L452 46 L495 46" />
                <line x1="410" y1="142" x2="495" y2="142" />
                <path d="M410 152 L452 152 L452 238 L495 238" />
                {/* waiting_input -> failed / cancelled */}
                <path d="M410 46 L442 46 L442 132 L495 132" strokeDasharray="3 3" />
                {/* needs_approval -> failed / cancelled */}
                <path d="M410 238 L495 238" strokeDasharray="3 3" />
                {/* queued -> cancelled / failed summary arc */}
                <path d="M130 164 L130 268 L565 268 L565 260" strokeDasharray="3 3" />
                <path d="M130 120 L130 10 L468 10 L468 124 L495 124" strokeDasharray="3 3" />
              </g>

              {NODE_POSITIONS.map((pos) => {
                const meta = RUN_STATES.find((s) => s.id === pos.id)!;
                const isCurrent = pos.id === currentState;
                const isAllowed = allowedTargets.has(pos.id);
                const stroke = isCurrent
                  ? '#1D4ED8'
                  : isAllowed
                    ? '#15803D'
                    : '#C5CDD8';
                const fill = isCurrent
                  ? '#EFF4FF'
                  : isAllowed
                    ? '#F0FDF4'
                    : '#F6F7F9';
                return (
                  <g
                    key={pos.id}
                    onClick={() => attemptTransition(pos.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        attemptTransition(pos.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`Attempt transition to ${meta.id}${isAllowed ? ' (allowed)' : ' (rejected)'}`}
                    className="cursor-pointer focus:outline-none"
                  >
                    <rect
                      x={pos.x}
                      y={pos.y}
                      width="150"
                      height="44"
                      rx="8"
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isCurrent || isAllowed ? '2' : '1'}
                    />
                    <text
                      x={pos.x + 75}
                      y={pos.y + 20}
                      textAnchor="middle"
                      fontFamily="JetBrains Mono, monospace"
                      fontSize="12"
                      fontWeight="600"
                      fill={isCurrent ? '#1E3A8A' : isAllowed ? '#14532D' : '#334155'}
                    >
                      {meta.id}
                    </text>
                    <text
                      x={pos.x + 75}
                      y={pos.y + 34}
                      textAnchor="middle"
                      fontFamily="Public Sans, sans-serif"
                      fontSize="9.5"
                      fill="#526071"
                    >
                      {isCurrent ? 'current' : meta.terminal ? 'terminal' : isAllowed ? 'allowed next' : 'blocked'}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <p className="text-xs text-[#526071] leading-relaxed">
            {currentMeta.description}
          </p>

          {/* Direct Transition Buttons */}
          <div className="pt-3 border-t border-[#DDE2E8] space-y-2.5">
            <div className="text-xs font-semibold text-[#526071]">
              Attempt transition from <code className="font-mono text-[#0F172A]">{currentState}</code>
            </div>
            <div className="flex flex-wrap gap-2">
              {RUN_STATES.map((target) => {
                const isAllowed = allowedTargets.has(target.id);
                return (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() => attemptTransition(target.id)}
                    className={`px-3 py-1.5 font-mono text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isAllowed
                        ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#14532D] hover:bg-[#DCFCE7]'
                        : 'bg-[#F6F7F9] border-[#DDE2E8] text-[#526071] hover:bg-[#FEF2F2] hover:border-[#FCA5A5] hover:text-[#991B1B]'
                    }`}
                  >
                    → {target.id}
                    {isAllowed ? '' : ' (reject)'}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Transition Audit Log */}
        <div className="xl:col-span-5 bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DDE2E8] flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F172A]">Transition Audit Log</h2>
            <span className="text-xs text-[#526071] tabular-nums">
              {auditLog.length} {auditLog.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>
          <div className="max-h-[420px] overflow-y-auto divide-y divide-[#DDE2E8]">
            {auditLog.map((entry, idx) => (
              <div key={`${entry.seq}-${idx}`} className="px-5 py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono text-xs font-medium ${
                      entry.kind === 'ok' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {entry.kind === 'ok' ? 'Accepted' : 'Rejected'} · {entry.from} → {entry.to}
                  </span>
                  <span className="font-mono text-[11px] text-[#526071] tabular-nums">
                    seq {entry.seq}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-[#334155]">{entry.trigger}</div>
                <p className="text-xs text-[#526071] leading-relaxed">{entry.message}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Complete Allowed Transition Matrix */}
      <section className="space-y-3 pt-2">
        <h2 className="text-lg font-semibold text-[#0F172A]">Allowed Transition Matrix</h2>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-2.5 px-4 whitespace-nowrap">From</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">To</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Trigger</th>
                  <th className="py-2.5 px-4">Guard / Side Effect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8]">
                {ALLOWED_TRANSITIONS.map((t) => (
                  <tr
                    key={`${t.from}-${t.to}`}
                    className={
                      t.from === currentState
                        ? 'bg-[#EFF4FF]/60'
                        : 'hover:bg-[#F6F7F9]/60'
                    }
                  >
                    <td className="py-2.5 px-4 font-mono text-[12px] text-[#0F172A] whitespace-nowrap">
                      {t.from}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[12px] text-[#1D4ED8] whitespace-nowrap">
                      {t.to}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[12px] text-[#334155] whitespace-nowrap">
                      {t.trigger}
                    </td>
                    <td className="py-2.5 px-4 text-[#526071] leading-relaxed">{t.guard}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
