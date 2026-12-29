import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { DATA_ENTITIES, initSql, modelsRs } from '../data/phase0Data';

type CodeTab = 'sql' | 'rust';

export function DataModelView() {
  const [selectedTable, setSelectedTable] = useState<string>('runs');
  const [codeTab, setCodeTab] = useState<CodeTab>('sql');
  const [copied, setCopied] = useState(false);

  const entity = DATA_ENTITIES.find((e) => e.table === selectedTable) ?? DATA_ENTITIES[0];
  const activeCode = codeTab === 'sql' ? initSql : modelsRs;
  const activePath =
    codeTab === 'sql'
      ? 'crates/store/migrations/0001_init.sql'
      : 'crates/store/src/models.rs';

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
          Phase 0 · Step 2 · rusqlite with embedded migrations · WAL mode
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Data Model &amp; SQLite Schema
        </h1>
        <p className="text-[15px] leading-relaxed text-[#334155]">
          Nine domain tables plus <code className="font-mono text-[13px] text-[#0F172A]">schema_migrations</code> and 15 indexes. API keys are never persisted — provider profiles and usage records reference opaque <code className="font-mono text-[13px] text-[#0F172A]">key_ref</code> handles only.
        </p>
      </div>

      {/* Verification note */}
      <div className="bg-white border border-[#DDE2E8] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-sm font-semibold text-[#0F172A]">
            Schema checked live with Python sqlite3 3.40.1
          </div>
          <p className="text-xs text-[#526071]">
            Verified 10 tables, 15 indexes, foreign-key enforcement, and <code className="font-mono text-[11px]">runs.state</code> CHECK rejection. Rust <code className="font-mono text-[11px]">cargo test</code> not run (no <code className="font-mono text-[11px]">rustc</code> in this container).
          </p>
        </div>
        <span className="text-xs font-medium text-[#15803D] whitespace-nowrap shrink-0">
          SQL verified
        </span>
      </div>

      {/* Entities master-detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-[#DDE2E8] rounded-xl overflow-hidden divide-y divide-[#DDE2E8]">
          {DATA_ENTITIES.map((item) => {
            const active = item.table === entity.table;
            return (
              <button
                key={item.table}
                type="button"
                onClick={() => setSelectedTable(item.table)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  active ? 'bg-[#EFF4FF]' : 'hover:bg-[#F6F7F9]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <code className={`font-mono text-[13px] font-medium ${active ? 'text-[#1D4ED8]' : 'text-[#0F172A]'}`}>
                    {item.table}
                  </code>
                  <span className="font-mono text-[11px] text-[#526071]">{item.rustStruct}</span>
                </div>
                <p className="mt-1 text-xs text-[#526071] line-clamp-1">{item.purpose}</p>
              </button>
            );
          })}
        </div>

        <aside className="lg:col-span-7 bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-5">
          <div className="space-y-1 pb-4 border-b border-[#DDE2E8]">
            <div className="text-xs text-[#526071]">
              SQLite table · Rust struct <code className="font-mono text-[#0F172A]">{entity.rustStruct}</code>
            </div>
            <h2 className="font-mono text-xl font-semibold text-[#0F172A]">{entity.table}</h2>
            <p className="text-sm text-[#334155] leading-relaxed">{entity.purpose}</p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#526071]">Key Columns</h3>
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-mono text-[#0F172A]">
              {entity.keyFields.map((f) => (
                <span key={f} className="bg-[#F6F7F9] border border-[#DDE2E8] px-2 py-1 rounded">
                  {f}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#DDE2E8]">
            <h3 className="text-xs font-semibold text-[#526071]">Indexes &amp; Uniqueness</h3>
            <ul className="space-y-1.5 font-mono text-xs text-[#334155]">
              {entity.indexes.map((idx) => (
                <li key={idx}>{idx}</li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* Source code viewer */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg self-start" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={codeTab === 'sql'}
              onClick={() => setCodeTab('sql')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'sql' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#526071] hover:text-[#0F172A]'
              }`}
            >
              0001_init.sql
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={codeTab === 'rust'}
              onClick={() => setCodeTab('rust')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                codeTab === 'rust' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#526071] hover:text-[#0F172A]'
              }`}
            >
              models.rs
            </button>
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
          <pre className="p-5 font-mono text-[12px] leading-relaxed text-[#E2E8F0] overflow-x-auto max-h-[520px] whitespace-pre">
            {activeCode}
          </pre>
        </div>
      </section>
    </div>
  );
}
