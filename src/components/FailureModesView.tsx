import { useState } from 'react';
import { FAILURE_SCENARIOS, type FailureScenario } from '../data/architectureData';

export function FailureModesView() {
  const [selectedId, setSelectedId] = useState<FailureScenario['id']>('daemon-crash');
  const scenario =
    FAILURE_SCENARIOS.find((f) => f.id === selectedId) ?? FAILURE_SCENARIOS[0];

  return (
    <div className="space-y-8">
      <div className="max-w-3xl space-y-2">
        <p className="text-xs font-medium text-[#526071]">
          Section 4 · Resilience &amp; crash reconciliation
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Failure Modes &amp; Recovery Playbook
        </h1>
        <p className="text-[15px] leading-relaxed text-[#334155]">
          Workbench treats crashes, closed windows, dropped networks, and killed agent processes as normal operating conditions. Select a scenario to inspect what the user sees and how recovery preserves worktrees and state.
        </p>
      </div>

      {/* Scenario Switcher */}
      <div
        className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg"
        role="tablist"
        aria-label="Failure scenarios"
      >
        {FAILURE_SCENARIOS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selectedId === item.id}
            onClick={() => setSelectedId(item.id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedId === item.id
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#526071] hover:text-[#0F172A]'
            }`}
          >
            {item.shortLabel}
          </button>
        ))}
      </div>

      {/* Selected Scenario Detail */}
      <section className="bg-white border border-[#DDE2E8] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-5 border-b border-[#DDE2E8]">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-[#0F172A]">{scenario.title}</h2>
            <p className="text-xs text-[#526071]">{scenario.impactScope}</p>
          </div>
          <code className="font-mono text-xs text-[#334155] whitespace-nowrap">
            {scenario.reconciledState}
          </code>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#526071]">What the user sees</h3>
            <p className="text-sm leading-relaxed text-[#0F172A]">{scenario.userSees}</p>
          </div>
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#526071]">What persists on disk</h3>
            <p className="text-sm leading-relaxed text-[#0F172A]">{scenario.persistedOnDisk}</p>
          </div>
        </div>

        <div className="pt-5 border-t border-[#DDE2E8] space-y-3">
          <h3 className="text-xs font-semibold text-[#526071]">Automatic recovery sequence</h3>
          <ol className="space-y-2.5 text-sm text-[#334155] leading-relaxed list-decimal pl-5">
            {scenario.automaticRecovery.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>

        <div className="pt-5 border-t border-[#DDE2E8] space-y-1.5">
          <h3 className="text-xs font-semibold text-[#526071]">Manual follow-up</h3>
          <p className="text-sm text-[#334155] leading-relaxed">{scenario.manualFollowUp}</p>
        </div>
      </section>

      {/* Side-by-side summary table */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">All Scenarios at a Glance</h2>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-2.5 px-4 whitespace-nowrap">Scenario</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Scope</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Resulting Run State</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Worktree Fate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8]">
                <tr className="hover:bg-[#F6F7F9]/60">
                  <td className="py-2.5 px-4 font-medium text-[#0F172A] whitespace-nowrap">Daemon crash</td>
                  <td className="py-2.5 px-4 text-[#526071] whitespace-nowrap">Active runs</td>
                  <td className="py-2.5 px-4 font-mono text-[12px] text-[#B91C1C] whitespace-nowrap">failed</td>
                  <td className="py-2.5 px-4 text-[#334155] whitespace-nowrap">Preserved</td>
                </tr>
                <tr className="hover:bg-[#F6F7F9]/60">
                  <td className="py-2.5 px-4 font-medium text-[#0F172A] whitespace-nowrap">Window closed</td>
                  <td className="py-2.5 px-4 text-[#526071] whitespace-nowrap">UI only</td>
                  <td className="py-2.5 px-4 font-mono text-[12px] text-[#15803D] whitespace-nowrap">unchanged</td>
                  <td className="py-2.5 px-4 text-[#334155] whitespace-nowrap">Active</td>
                </tr>
                <tr className="hover:bg-[#F6F7F9]/60">
                  <td className="py-2.5 px-4 font-medium text-[#0F172A] whitespace-nowrap">Network loss</td>
                  <td className="py-2.5 px-4 text-[#526071] whitespace-nowrap">Outbound calls</td>
                  <td className="py-2.5 px-4 font-mono text-[12px] text-[#B45309] whitespace-nowrap">running / failed</td>
                  <td className="py-2.5 px-4 text-[#334155] whitespace-nowrap">Preserved</td>
                </tr>
                <tr className="hover:bg-[#F6F7F9]/60">
                  <td className="py-2.5 px-4 font-medium text-[#0F172A] whitespace-nowrap">Agent killed</td>
                  <td className="py-2.5 px-4 text-[#526071] whitespace-nowrap">Single run</td>
                  <td className="py-2.5 px-4 font-mono text-[12px] text-[#B91C1C] whitespace-nowrap">failed</td>
                  <td className="py-2.5 px-4 text-[#334155] whitespace-nowrap">Preserved</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
