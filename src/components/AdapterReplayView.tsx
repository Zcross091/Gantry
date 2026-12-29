import { useState } from 'react';
import { Check, Copy, Play, RotateCcw } from 'lucide-react';
import {
  ADAPTER_EVENT_KINDS,
  PARSED_FIXTURE_EVENTS,
  adaptersLibRs,
  fakeAdapterRs,
  fakeFixtureNdjson,
} from '../data/phase0Data';
import type { RunState } from '../data/architectureData';

type SourceTab = 'trait' | 'fake' | 'fixture';

interface ReplayLogEntry {
  index: number;
  kind: string;
  summary: string;
  stateAfter: RunState;
}

export function AdapterReplayView() {
  const [cursor, setCursor] = useState(0);
  const [state, setState] = useState<RunState>('queued');
  const [log, setLog] = useState<ReplayLogEntry[]>([]);
  const [awaitingAction, setAwaitingAction] = useState<'none' | 'input' | 'approval'>('none');
  const [sourceTab, setSourceTab] = useState<SourceTab>('trait');
  const [copied, setCopied] = useState(false);

  const stepFixture = () => {
    if (awaitingAction !== 'none' || cursor >= PARSED_FIXTURE_EVENTS.length) return;
    const ev = PARSED_FIXTURE_EVENTS[cursor];
    let nextState: RunState = state;
    let nextAwait: 'none' | 'input' | 'approval' = 'none';

    if (ev.kind === 'started') nextState = 'running';
    else if (ev.kind === 'input_requested') {
      nextState = 'waiting_input';
      nextAwait = 'input';
    } else if (ev.kind === 'approval_requested') {
      nextState = 'needs_approval';
      nextAwait = 'approval';
    } else if (ev.kind === 'completed') nextState = 'done';

    setState(nextState);
    setAwaitingAction(nextAwait);
    setCursor((c) => c + 1);
    setLog((prev) => [
      ...prev,
      { index: cursor + 1, kind: ev.kind, summary: ev.summary, stateAfter: nextState },
    ]);
  };

  const respondUserInput = () => {
    setState('running');
    setAwaitingAction('none');
    setLog((prev) => [
      ...prev,
      {
        index: cursor,
        kind: 'adapter.send (UserReply)',
        summary: 'User replied: "Yes, clamp during cutscenes too."',
        stateAfter: 'running',
      },
    ]);
  };

  const respondApproval = (allow: boolean) => {
    setState(allow ? 'running' : 'cancelled');
    setAwaitingAction('none');
    setLog((prev) => [
      ...prev,
      {
        index: cursor,
        kind: 'adapter.send (ApprovalDecision)',
        summary: allow ? 'Approved appr_01 — resuming fixture' : 'Denied appr_01 — cancelled run',
        stateAfter: allow ? 'running' : 'cancelled',
      },
    ]);
  };

  const resetReplay = () => {
    setCursor(0);
    setState('queued');
    setLog([]);
    setAwaitingAction('none');
  };

  const finished = state === 'done' || state === 'cancelled' || cursor >= PARSED_FIXTURE_EVENTS.length;

  const activeCode =
    sourceTab === 'trait' ? adaptersLibRs : sourceTab === 'fake' ? fakeAdapterRs : fakeFixtureNdjson;
  const activePath =
    sourceTab === 'trait'
      ? 'crates/adapters/src/lib.rs'
      : sourceTab === 'fake'
        ? 'crates/adapters/src/fake.rs'
        : 'tests/fixtures/fake_agent_run.ndjson';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="max-w-3xl space-y-2">
        <p className="text-xs font-medium text-[#526071]">
          Phase 0 · Step 3 · AgentAdapter trait &amp; deterministic fixture replay
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Agent Adapter Interface &amp; Replay
        </h1>
        <p className="text-[15px] leading-relaxed text-[#334155]">
          Defines <code className="font-mono text-[13px] text-[#0F172A]">AgentAdapter</code> (<code className="font-mono text-[13px]">capabilities</code>, <code className="font-mono text-[13px]">start</code>, <code className="font-mono text-[13px]">send</code>, <code className="font-mono text-[13px]">stop</code>, <code className="font-mono text-[13px]">events</code>) with 11 event kinds and a <code className="font-mono text-[13px]">FakeAdapter</code> replaying recorded NDJSON without live accounts.
        </p>
      </div>

      {/* Live fixture replay widget */}
      <section className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DDE2E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-2.5 text-sm">
            <span className="font-semibold text-[#0F172A]">Interactive Fixture Replay</span>
            <span className="text-xs text-[#526071] tabular-nums">
              {cursor}/{PARSED_FIXTURE_EVENTS.length} events
            </span>
            <span className="text-xs text-[#526071]">· State:</span>
            <code className={`font-mono text-xs font-semibold ${
              state === 'done'
                ? 'text-[#15803D]'
                : state === 'waiting_input' || state === 'needs_approval'
                  ? 'text-[#B45309]'
                  : state === 'cancelled'
                    ? 'text-[#B91C1C]'
                    : 'text-[#1D4ED8]'
            }`}>
              {state}
            </code>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {awaitingAction === 'input' && (
              <button
                type="button"
                onClick={respondUserInput}
                className="px-3 py-1.5 text-xs font-medium text-white bg-[#B45309] hover:bg-[#92400E] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                Send UserReply
              </button>
            )}
            {awaitingAction === 'approval' && (
              <>
                <button
                  type="button"
                  onClick={() => respondApproval(true)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  Allow appr_01
                </button>
                <button
                  type="button"
                  onClick={() => respondApproval(false)}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  Deny
                </button>
              </>
            )}
            {awaitingAction === 'none' && !finished && (
              <button
                type="button"
                onClick={stepFixture}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                {cursor === 0 ? 'Start replay' : 'Next event'}
              </button>
            )}
            <button
              type="button"
              onClick={resetReplay}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        <div className="divide-y divide-[#DDE2E8] max-h-[340px] overflow-y-auto">
          {log.length === 0 ? (
            <div className="p-6 text-sm text-[#526071]">
              Click <span className="font-medium text-[#0F172A]">Start replay</span> to step through <code className="font-mono text-[12px]">tests/fixtures/fake_agent_run.ndjson</code> and observe the run state machine pause at <code className="font-mono text-[12px]">waiting_input</code> and <code className="font-mono text-[12px]">needs_approval</code>.
            </div>
          ) : (
            log.map((entry, idx) => (
              <div key={idx} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4 text-sm">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-mono text-xs font-medium text-[#0F172A]">{entry.kind}</div>
                  <div className="text-xs text-[#526071]">{entry.summary}</div>
                </div>
                <code className="font-mono text-xs text-[#334155] whitespace-nowrap shrink-0">
                  → {entry.stateAfter}
                </code>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Event Kinds Table */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">AdapterEventKind Catalog (11 variants)</h2>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-2.5 px-4 whitespace-nowrap">Variant</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">State Effect</th>
                  <th className="py-2.5 px-4">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8]">
                {ADAPTER_EVENT_KINDS.map((ev) => (
                  <tr key={ev.kind} className="hover:bg-[#F6F7F9]/60">
                    <td className="py-2.5 px-4 font-mono text-[12px] font-medium text-[#0F172A] whitespace-nowrap">
                      {ev.kind}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[12px] text-[#1D4ED8] whitespace-nowrap">
                      {ev.transition}
                    </td>
                    <td className="py-2.5 px-4 text-[#526071]">{ev.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Source Tabs */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg self-start" role="tablist">
            {(
              [
                { id: 'trait', label: 'lib.rs (trait)' },
                { id: 'fake', label: 'fake.rs' },
                { id: 'fixture', label: 'fixture.ndjson' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={sourceTab === t.id}
                onClick={() => setSourceTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  sourceTab === t.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#526071] hover:text-[#0F172A]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <code className="font-mono text-xs text-[#526071]">{activePath}</code>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#DDE2E8] hover:bg-[#F1F3F6] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <><Check className="w-3.5 h-3.5 text-[#15803D]" />Copied</> : <><Copy className="w-3.5 h-3.5" />Copy</>}
            </button>
          </div>
        </div>
        <div className="bg-[#0F172A] border border-[#1E293B] rounded-xl overflow-hidden">
          <pre className="p-5 font-mono text-[12px] leading-relaxed text-[#E2E8F0] overflow-x-auto max-h-[480px] whitespace-pre">
            {activeCode}
          </pre>
        </div>
      </section>
    </div>
  );
}
