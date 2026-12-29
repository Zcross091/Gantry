import { useState } from 'react';
import { PROCESS_NODES, type ProcessNodeId } from '../data/architectureData';

const NODE_LAYOUT: { id: ProcessNodeId; x: number; y: number; w: number; h: number; sub: string }[] = [
  { id: 'ui', x: 30, y: 26, w: 260, h: 78, sub: 'React + TS + xterm.js' },
  { id: 'keyring', x: 470, y: 26, w: 220, h: 78, sub: 'macOS Keychain / Win Creds' },
  { id: 'daemon', x: 140, y: 162, w: 440, h: 92, sub: 'Single writer · IPC server · Supervisor' },
  { id: 'router', x: 52, y: 316, w: 190, h: 76, sub: 'Rules · Failover · Budgets' },
  { id: 'store', x: 268, y: 316, w: 190, h: 76, sub: 'WAL mode · key_ref only' },
  { id: 'worktree', x: 484, y: 316, w: 190, h: 76, sub: '1 isolated dir per task' },
  { id: 'agents', x: 140, y: 442, w: 440, h: 78, sub: '1. ACP stdio · 2. Headless CLI · 3. PTY' },
];

export function ProcessModelView() {
  const [selectedId, setSelectedId] = useState<ProcessNodeId>('daemon');
  const selected = PROCESS_NODES.find((n) => n.id === selectedId) ?? PROCESS_NODES[1];

  return (
    <div className="space-y-8">
      <div className="max-w-3xl space-y-2">
        <p className="text-xs font-medium text-[#526071]">Section 1 · Process architecture</p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Process Model &amp; Trust Boundaries
        </h1>
        <p className="text-[15px] leading-relaxed text-[#334155]">
          Workbench separates execution from presentation. Select any component in the diagram below to inspect its transport, write permissions, responsibilities, and crash behavior.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive Topology Diagram */}
        <div className="xl:col-span-7 bg-white border border-[#DDE2E8] rounded-xl p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#DDE2E8]">
            <h2 className="text-sm font-semibold text-[#0F172A]">User Desktop Machine Topology</h2>
            <span className="text-xs text-[#526071]">Click a boundary to inspect</span>
          </div>
          <div className="pt-4 overflow-x-auto">
            <svg
              viewBox="0 0 720 546"
              className="w-full min-w-[540px] h-auto"
              role="img"
              aria-label="Interactive process model diagram for Workbench"
            >
              {/* Connection lines */}
              <g stroke="#94A3B8" strokeWidth="1.5" fill="none">
                {/* UI <-> Daemon */}
                <path d="M160 104 L160 132 L280 132 L280 162" />
                {/* Keyring <-> Daemon */}
                <path d="M580 104 L580 132 L440 132 L440 162" />
                {/* Daemon -> Router / Store / Worktree */}
                <path d="M240 254 L240 286 L147 286 L147 316" />
                <path d="M363 254 L363 316" />
                <path d="M480 254 L480 286 L579 286 L579 316" />
                {/* Worktree / Router / Daemon -> Agents */}
                <path d="M147 392 L147 418 L250 418 L250 442" strokeDasharray="4 4" />
                <path d="M579 392 L579 418 L470 418 L470 442" strokeDasharray="4 4" />
              </g>

              {/* Connection Labels */}
              <g fontFamily="JetBrains Mono, monospace" fontSize="10" fill="#526071">
                <text x="168" y="126">NDJSON JSON-RPC 2.0</text>
                <text x="454" y="126">key_ref lookup</text>
                <text x="155" y="434">memory-only key</text>
                <text x="478" y="434">cwd = worktree</text>
              </g>

              {/* Clickable process nodes */}
              {NODE_LAYOUT.map((box) => {
                const node = PROCESS_NODES.find((n) => n.id === box.id)!;
                const isSelected = selectedId === box.id;
                return (
                  <g
                    key={box.id}
                    onClick={() => setSelectedId(box.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(box.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-pressed={isSelected}
                    className="cursor-pointer focus:outline-none"
                  >
                    <rect
                      x={box.x}
                      y={box.y}
                      width={box.w}
                      height={box.h}
                      rx="10"
                      fill={isSelected ? '#EFF4FF' : '#F6F7F9'}
                      stroke={isSelected ? '#1D4ED8' : '#C5CDD8'}
                      strokeWidth={isSelected ? '2' : '1'}
                    />
                    <text
                      x={box.x + box.w / 2}
                      y={box.y + box.h / 2 - 6}
                      textAnchor="middle"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                      fontSize="13.5"
                      fontWeight="600"
                      fill={isSelected ? '#1E3A8A' : '#0F172A'}
                    >
                      {node.name}
                    </text>
                    <text
                      x={box.x + box.w / 2}
                      y={box.y + box.h / 2 + 15}
                      textAnchor="middle"
                      fontFamily="JetBrains Mono, monospace"
                      fontSize="10.5"
                      fill={isSelected ? '#1D4ED8' : '#526071'}
                    >
                      {box.sub}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          {/* Quick selector buttons for accessibility / small screens */}
          <div className="pt-4 mt-2 border-t border-[#DDE2E8] flex flex-wrap gap-1.5">
            {PROCESS_NODES.map((node) => (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedId(node.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedId === node.id
                    ? 'bg-[#1D4ED8] text-white'
                    : 'bg-[#F1F3F6] text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                {node.name.split(' ')[0] === 'OS' ? 'OS Keyring' : node.name.split(' (')[0].split(' &')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Selected Node Inspector */}
        <aside className="xl:col-span-5 bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-5">
          <div className="space-y-1 border-b border-[#DDE2E8] pb-4">
            <div className="text-xs text-[#526071]">{selected.runtime}</div>
            <h2 className="text-xl font-semibold text-[#0F172A]">{selected.name}</h2>
            <p className="text-sm text-[#334155]">{selected.role}</p>
          </div>

          <div className="space-y-4 text-sm">
            <div>
              <h3 className="text-xs font-semibold text-[#526071] mb-1">Transport</h3>
              <p className="text-[#0F172A] leading-relaxed">{selected.transport}</p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#526071] mb-1">Write Scope</h3>
              <p className="text-[#0F172A] leading-relaxed">{selected.writeScope}</p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#526071] mb-1">Crash Impact</h3>
              <p className="text-[#0F172A] leading-relaxed">{selected.crashImpact}</p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#526071] mb-1">Trust Boundary</h3>
              <p className="text-[#334155] leading-relaxed">{selected.trustBoundary}</p>
            </div>
            <div className="pt-2 border-t border-[#DDE2E8]">
              <h3 className="text-xs font-semibold text-[#526071] mb-2">Responsibilities</h3>
              <ul className="space-y-2 text-[#334155] leading-relaxed list-disc pl-4">
                {selected.responsibilities.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </aside>
      </div>

      {/* Agent Integration Tiers */}
      <section className="space-y-3 pt-2">
        <h2 className="text-lg font-semibold text-[#0F172A]">Agent Integration Priority</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-medium text-[#1D4ED8]">Priority 1 · Preferred</div>
            <h3 className="text-sm font-semibold text-[#0F172A]">Agent Client Protocol (ACP)</h3>
            <p className="text-sm text-[#526071] leading-relaxed">
              Line-delimited JSON-RPC 2.0 over <code className="font-mono text-[12px]">stdin</code>/<code className="font-mono text-[12px]">stdout</code> (<code className="font-mono text-[12px]">initialize</code>, <code className="font-mono text-[12px]">session/new</code>, <code className="font-mono text-[12px]">session/prompt</code>, <code className="font-mono text-[12px]">session/update</code>, <code className="font-mono text-[12px]">session/cancel</code>). Diagnostics stay on <code className="font-mono text-[12px]">stderr</code>.
            </p>
          </div>
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-medium text-[#526071]">Priority 2 · Fallback</div>
            <h3 className="text-sm font-semibold text-[#0F172A]">Structured / Headless CLI</h3>
            <p className="text-sm text-[#526071] leading-relaxed">
              Parses line-oriented structured output from child <code className="font-mono text-[12px]">stdout</code> with <code className="font-mono text-[12px]">stderr</code> captured separately. Exact CLI flags stay unassumed until verified.
            </p>
          </div>
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-medium text-[#526071]">Priority 3 · Last resort</div>
            <h3 className="text-sm font-semibold text-[#0F172A]">PTY Wrapper (portable-pty)</h3>
            <p className="text-sm text-[#526071] leading-relaxed">
              Forwards base64 terminal chunks via ephemeral <code className="font-mono text-[12px]">terminal.output</code> events into xterm.js. Keystrokes and resizes flow back over JSON-RPC.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
