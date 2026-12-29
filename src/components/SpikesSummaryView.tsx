import { useState } from 'react';
import {
  PHASE0_DECIDED,
  PHASE0_RISKS,
  PHASE0_UNDECIDED,
  SPIKE_RECORDS,
  WORKTREE_BENCH_ROWS,
  type SpikeRecord,
} from '../data/phase0Data';

export function SpikesSummaryView() {
  const [selectedId, setSelectedId] = useState<SpikeRecord['id']>('worktree');
  const activeSpike = SPIKE_RECORDS.find((s) => s.id === selectedId) ?? SPIKE_RECORDS[0];

  return (
    <div className="space-y-10">
      <div className="max-w-3xl space-y-2">
        <p className="text-xs font-medium text-[#526071]">
          Phase 0 · Step 4 · Decision records &amp; final summary
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Technical Spikes &amp; Phase 0 Summary
        </h1>
        <p className="text-[15px] leading-relaxed text-[#334155]">
          Spike 4c (git worktree lifecycle) ran live with <code className="font-mono text-[13px] text-[#0F172A]">git 2.34.1</code>. Spikes 4a, 4b, and 4d document honest environment limits and exact test/measurement plans rather than invented results.
        </p>
      </div>

      {/* Spike selector cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {SPIKE_RECORDS.map((spike) => {
          const active = spike.id === selectedId;
          return (
            <button
              key={spike.id}
              type="button"
              onClick={() => setSelectedId(spike.id)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                active
                  ? 'bg-[#EFF4FF] border-[#1D4ED8]'
                  : 'bg-white border-[#DDE2E8] hover:bg-[#F6F7F9]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-medium text-[#526071]">Spike {spike.code}</span>
                <span className={spike.tone === 'nominal' ? 'text-[#15803D] font-medium' : 'text-[#B45309] font-medium'}>
                  {spike.tone === 'nominal' ? 'Verified' : 'Plan ready'}
                </span>
              </div>
              <div className="text-sm font-semibold text-[#0F172A]">{spike.title}</div>
              <p className="text-xs text-[#526071] leading-relaxed line-clamp-2">{spike.summary}</p>
            </button>
          );
        })}
      </div>

      {/* Selected Spike Detail */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A]">
              {activeSpike.code}. {activeSpike.title}
            </h2>
            <p className="text-xs text-[#526071] font-mono mt-0.5">{activeSpike.filePath}</p>
          </div>
          <span className="text-xs font-medium text-[#526071]">{activeSpike.status}</span>
        </div>

        {activeSpike.id === 'worktree' && (
          <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                    <th className="py-2.5 px-4 whitespace-nowrap">Step</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Command</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Exit</th>
                    <th className="py-2.5 px-4 whitespace-nowrap text-right">Time</th>
                    <th className="py-2.5 px-4">Observed Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DDE2E8]">
                  {WORKTREE_BENCH_ROWS.map((row) => (
                    <tr key={row.step} className="hover:bg-[#F6F7F9]/60">
                      <td className="py-2.5 px-4 font-medium text-[#0F172A] whitespace-nowrap">{row.step}</td>
                      <td className="py-2.5 px-4 font-mono text-[12px] text-[#334155] whitespace-nowrap">{row.command}</td>
                      <td className={`py-2.5 px-4 font-mono text-xs text-right tabular-nums whitespace-nowrap ${row.exit === 0 ? 'text-[#15803D]' : 'text-[#B45309]'}`}>
                        {row.exit}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-right text-[#334155] tabular-nums whitespace-nowrap">
                        {row.ms} ms
                      </td>
                      <td className="py-2.5 px-4 text-[#526071]">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="bg-[#0F172A] border border-[#1E293B] rounded-xl overflow-hidden">
          <pre className="p-5 font-mono text-[12px] leading-relaxed text-[#E2E8F0] overflow-x-auto max-h-[460px] whitespace-pre-wrap">
            {activeSpike.markdown}
          </pre>
        </div>
      </section>

      {/* Phase 0 Summary */}
      <section className="space-y-6 pt-4 border-t border-[#DDE2E8]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold text-[#0F172A]">Phase 0 Summary</h2>
          <span className="text-xs font-medium text-[#B45309]">Stopped before Phase 1</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#15803D]">What Is Decided</h3>
            <ul className="space-y-2 text-sm text-[#334155] leading-relaxed list-disc pl-4">
              {PHASE0_DECIDED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#B45309]">What Is Not Decided / Verified</h3>
            <ul className="space-y-2 text-sm text-[#334155] leading-relaxed list-disc pl-4">
              {PHASE0_UNDECIDED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold text-[#0F172A]">Top Three Risks</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {PHASE0_RISKS.map((risk, idx) => (
              <div key={risk.title} className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-2">
                <div className="text-xs font-medium text-[#B91C1C]">
                  Risk {idx + 1} · {risk.level}
                </div>
                <h4 className="text-sm font-semibold text-[#0F172A] leading-snug">{risk.title}</h4>
                <p className="text-xs text-[#526071] leading-relaxed">{risk.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
