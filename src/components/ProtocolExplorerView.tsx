import { useMemo, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import {
  ERROR_CODES,
  PROTOCOL_MESSAGES,
  type MessageKind,
} from '../data/architectureData';

type FilterMode = 'all' | MessageKind;

export function ProtocolExplorerView() {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<string>('run.start');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredMessages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PROTOCOL_MESSAGES.filter((msg) => {
      if (filter !== 'all' && msg.kind !== filter) return false;
      if (!q) return true;
      return (
        msg.method.toLowerCase().includes(q) ||
        msg.summary.toLowerCase().includes(q) ||
        msg.domain.toLowerCase().includes(q)
      );
    });
  }, [filter, query]);

  const selected = useMemo(() => {
    return (
      filteredMessages.find((m) => m.method === selectedMethod) ??
      PROTOCOL_MESSAGES.find((m) => m.method === selectedMethod) ??
      filteredMessages[0] ??
      null
    );
  }, [filteredMessages, selectedMethod]);

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  const requestCount = PROTOCOL_MESSAGES.filter((m) => m.kind === 'request').length;
  const eventCount = PROTOCOL_MESSAGES.filter((m) => m.kind === 'event').length;

  return (
    <div className="space-y-8">
      <div className="max-w-3xl space-y-2">
        <p className="text-xs font-medium text-[#526071]">
          Section 2 · Newline-delimited JSON-RPC 2.0 · UTF-8
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          UI-to-Daemon Protocol Catalog
        </h1>
        <p className="text-[15px] leading-relaxed text-[#334155]">
          Every message is a single JSON-RPC 2.0 object terminated by <code className="font-mono text-[13px] text-[#0F172A]">\n</code> over the local socket. Persisted events carry a strictly monotonic <code className="font-mono text-[13px] text-[#0F172A]">seq</code> for gap-free reconnect replay.
        </p>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg self-start"
          role="tablist"
          aria-label="Filter protocol messages"
        >
          {(
            [
              { id: 'all', label: `All (${PROTOCOL_MESSAGES.length})` },
              { id: 'request', label: `Requests (${requestCount})` },
              { id: 'event', label: `Events (${eventCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                filter === tab.id
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#526071] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#526071] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search method or description..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#DDE2E8] rounded-lg text-[#0F172A] placeholder:text-[#64748B] focus:border-[#1D4ED8] focus:outline-none"
          />
        </div>
      </div>

      {/* Master-detail Explorer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          {filteredMessages.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#0F172A]">No matching methods</p>
              <p className="text-xs text-[#526071]">Try clearing your search or switching filters.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setFilter('all');
                }}
                className="px-3 py-1.5 text-xs font-medium text-[#1D4ED8] bg-[#EFF4FF] hover:bg-[#DBEAFE] rounded-md transition-colors cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="max-h-[540px] overflow-y-auto divide-y divide-[#DDE2E8]">
              {filteredMessages.map((msg) => {
                const isActive = selected?.method === msg.method;
                return (
                  <button
                    key={msg.method}
                    type="button"
                    onClick={() => setSelectedMethod(msg.method)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isActive ? 'bg-[#EFF4FF]' : 'hover:bg-[#F6F7F9]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <code
                        className={`font-mono text-[13px] font-medium truncate ${
                          isActive ? 'text-[#1D4ED8]' : 'text-[#0F172A]'
                        }`}
                      >
                        {msg.method}
                      </code>
                      <span className="text-xs text-[#526071] whitespace-nowrap shrink-0">
                        {msg.kind === 'request' ? 'Request' : 'Event'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#526071] line-clamp-1">{msg.summary}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Message Details */}
        <div className="lg:col-span-6 bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-5">
          {selected ? (
            <>
              <div className="space-y-1.5 pb-4 border-b border-[#DDE2E8]">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#526071]">
                  <span>{selected.direction}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selected.kind === 'request' ? 'Request (has id)' : 'Notification (no id)'}</span>
                  {selected.kind === 'event' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{selected.persisted ? 'Persisted in SQLite' : 'Ephemeral stream'}</span>
                    </>
                  )}
                </div>
                <h2 className="font-mono text-lg font-semibold text-[#0F172A] break-all">
                  {selected.method}
                </h2>
                <p className="text-sm text-[#334155] leading-relaxed">{selected.summary}</p>
              </div>

              <div className="space-y-4 text-sm">
                <div>
                  <h3 className="text-xs font-semibold text-[#526071] mb-1.5">Params Schema</h3>
                  <pre className="p-3 bg-[#F6F7F9] border border-[#DDE2E8] rounded-lg font-mono text-[12px] text-[#0F172A] overflow-x-auto whitespace-pre-wrap break-words">
                    {selected.paramsSchema}
                  </pre>
                </div>

                {selected.resultSchema && (
                  <div>
                    <h3 className="text-xs font-semibold text-[#526071] mb-1.5">Result Highlights</h3>
                    <pre className="p-3 bg-[#F6F7F9] border border-[#DDE2E8] rounded-lg font-mono text-[12px] text-[#0F172A] overflow-x-auto whitespace-pre-wrap break-words">
                      {selected.resultSchema}
                    </pre>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <h3 className="text-xs font-semibold text-[#526071]">Sample NDJSON Line</h3>
                    <button
                      type="button"
                      onClick={() => handleCopy(selected.exampleEnvelope, selected.method)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0F172A] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded-md transition-colors cursor-pointer"
                    >
                      {copiedId === selected.method ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#15803D]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy line
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-3.5 bg-[#0F172A] text-[#F1F5F9] rounded-lg font-mono text-[12px] overflow-x-auto leading-relaxed">
                    {selected.exampleEnvelope}
                  </pre>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#526071]">Select a method from the list to inspect its contract.</p>
          )}
        </div>
      </div>

      {/* Reserved Error Codes Table */}
      <section className="space-y-3 pt-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-[#0F172A]">Error Codes</h2>
          <span className="text-xs text-[#526071]">JSON-RPC 2.0 standard + Workbench reserved range</span>
        </div>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-2.5 px-4 whitespace-nowrap">Code</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Name</th>
                  <th className="py-2.5 px-4">Meaning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8]">
                {ERROR_CODES.map((err) => (
                  <tr key={err.code} className="hover:bg-[#F6F7F9]/60">
                    <td className="py-2.5 px-4 font-mono text-[13px] text-[#0F172A] tabular-nums whitespace-nowrap">
                      {err.code}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[12px] font-medium text-[#334155] whitespace-nowrap">
                      {err.name}
                    </td>
                    <td className="py-2.5 px-4 text-[#526071]">{err.meaning}</td>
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
