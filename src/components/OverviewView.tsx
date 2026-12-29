import { ArrowRight } from 'lucide-react';
import { FIXED_DECISIONS, REPO_LAYOUT, type SectionId } from '../data/architectureData';

interface OverviewViewProps {
  onNavigate: (section: SectionId) => void;
}

export function OverviewView({ onNavigate }: OverviewViewProps) {
  return (
    <div className="space-y-12">
      {/* Intro block */}
      <section className="max-w-3xl space-y-4">
        <p className="text-xs font-medium text-[#526071] tracking-normal">
          Phase 0 · Steps 1–4 complete · Stopped before Phase 1
        </p>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A] leading-tight">
          Workbench Phase 0 Design &amp; Spikes
        </h1>
        <p className="text-[15px] sm:text-base leading-relaxed text-[#334155]">
          Workbench is a macOS and Windows desktop application that runs parallel AI coding agents
          across multiple projects and game/app engines. Every task operates inside its own git
          worktree under a dedicated background daemon, communicating with the desktop shell over
          newline-delimited JSON-RPC 2.0.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('spikes')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Phase 0 summary &amp; spikes
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('adapters')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#0F172A] bg-white border border-[#DDE2E8] hover:bg-[#F1F3F6] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Replay adapter fixture
          </button>
        </div>
      </section>

      {/* Checkpoint summary row */}
      <section className="border-t border-b border-[#DDE2E8] py-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
        <div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">4/4</div>
          <div className="mt-1 text-xs font-medium text-[#526071]">Phase 0 steps complete</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">9</div>
          <div className="mt-1 text-xs font-medium text-[#526071]">SQLite tables · 15 indexes</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">11</div>
          <div className="mt-1 text-xs font-medium text-[#526071]">Adapter event kinds</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">4</div>
          <div className="mt-1 text-xs font-medium text-[#526071]">Spikes · 1 live, 3 planned</div>
        </div>
      </section>

      {/* Checkpoint Gate Notice */}
      <section className="bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-[#0F172A]">
            Phase 0 Gate — Stopped Before Phase 1
          </h2>
          <span className="text-xs font-medium text-[#B45309]">Ready for review</span>
        </div>
        <p className="text-sm leading-relaxed text-[#334155] max-w-3xl">
          All four Phase 0 steps are delivered: Step 1 (<code className="font-mono text-[13px] text-[#0F172A]">docs/architecture.md</code>), Step 2 (<code className="font-mono text-[13px] text-[#0F172A]">0001_init.sql</code> and Rust structs), Step 3 (<code className="font-mono text-[13px] text-[#0F172A]">AgentAdapter</code> trait and NDJSON fixture replay), and Step 4 (four spike decision records plus summary). Phase 1 has not started.
        </p>
      </section>

      {/* Fixed Decisions */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold text-[#0F172A]">01. Fixed Technical Decisions</h2>
          <span className="text-xs text-[#526071]">Locked unless explicitly revised</span>
        </div>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-3 px-4 whitespace-nowrap">Area</th>
                  <th className="py-3 px-4 whitespace-nowrap">Decision</th>
                  <th className="py-3 px-4">Contract Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8] text-sm">
                {FIXED_DECISIONS.map((item) => (
                  <tr key={item.area} className="hover:bg-[#F6F7F9]/60 transition-colors">
                    <td className="py-3 px-4 font-medium text-[#0F172A] whitespace-nowrap align-top">
                      {item.area}
                    </td>
                    <td className="py-3 px-4 font-mono text-[13px] text-[#1D4ED8] whitespace-nowrap align-top">
                      {item.decision}
                    </td>
                    <td className="py-3 px-4 text-[#334155] leading-relaxed">
                      {item.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Non-negotiable invariants */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-[#0F172A]">02. Non-Negotiable Invariants</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-2">
            <h3 className="text-sm font-semibold text-[#0F172A]">Secret boundary</h3>
            <p className="text-sm leading-relaxed text-[#526071]">
              API keys never appear in config files, SQLite rows, IPC payloads, error strings, or logs. Everything references opaque handles such as <code className="font-mono text-[12px] text-[#0F172A]">KEY_REF_1</code>.
            </p>
          </div>
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-2">
            <h3 className="text-sm font-semibold text-[#0F172A]">Worktree-only writes</h3>
            <p className="text-sm leading-relaxed text-[#526071]">
              Every task runs inside its own isolated git worktree. The user&apos;s main repository checkout is strictly read-only from Workbench&apos;s perspective.
            </p>
          </div>
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-2">
            <h3 className="text-sm font-semibold text-[#0F172A]">No invented APIs</h3>
            <p className="text-sm leading-relaxed text-[#526071]">
              Unverified CLI flags, endpoint URLs, OS ACL syntax, and agent payloads are isolated under Needs Verification rather than guessed.
            </p>
          </div>
        </div>
      </section>

      {/* Target Repository Layout */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold text-[#0F172A]">03. Target Repository Layout</h2>
          <span className="text-xs text-[#526071]">Planned structure for Phase 1+</span>
        </div>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="divide-y divide-[#DDE2E8]">
            {REPO_LAYOUT.map((entry) => (
              <div
                key={entry.path}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-6 px-4 py-2.5 text-sm hover:bg-[#F6F7F9]/60 transition-colors"
              >
                <code className="font-mono text-[13px] font-medium text-[#0F172A] whitespace-nowrap">
                  {entry.path}
                </code>
                <span className="text-[#526071] sm:text-right">{entry.role}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
