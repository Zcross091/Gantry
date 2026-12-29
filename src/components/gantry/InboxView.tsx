import { useState } from 'react';
import { Check } from 'lucide-react';
import type { GantryState } from '../../store/gantryStore';

interface InboxViewProps {
  state: GantryState;
  onAckNotification: (notificationId: string) => void;
  onAckAll: () => void;
  onSendInput: (runId: string, text: string) => void;
  onRespondApproval: (runId: string, allow: boolean) => void;
}

export function InboxView({
  state,
  onAckNotification,
  onAckAll,
  onSendInput,
  onRespondApproval,
}: InboxViewProps) {
  const [showAll, setShowAll] = useState(false);
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});

  const waitingRuns = state.runs.filter(
    (r) => r.state === 'waiting_input' || r.state === 'needs_approval'
  );
  const visibleNotifs = showAll
    ? state.notifications
    : state.notifications.filter((n) => n.acknowledgedAt === null);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#526071] tabular-nums">
            {waitingRuns.length} runs awaiting action · {state.notifications.filter((n) => !n.acknowledgedAt).length} unread alerts
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Approvals &amp; Inbox
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium text-[#334155] bg-white border border-[#DDE2E8] hover:bg-[#F1F3F6] rounded-lg cursor-pointer whitespace-nowrap"
          >
            {showAll ? 'Show unread only' : 'Show all history'}
          </button>
          <button
            type="button"
            onClick={onAckAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            Acknowledge all
          </button>
        </div>
      </div>

      {/* Actionable pending runs */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">Runs Awaiting Your Decision</h2>
        {waitingRuns.length === 0 ? (
          <div className="bg-white border border-[#DDE2E8] rounded-xl p-6 text-sm text-[#526071]">
            All clear — no agents are paused on input or approval right now.
          </div>
        ) : (
          <div className="space-y-4">
            {waitingRuns.map((run) => (
              <div key={run.id} className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs text-[#526071] mr-2">{run.id}</span>
                    <span className="text-base font-semibold text-[#0F172A]">{run.title}</span>
                  </div>
                  <code className="font-mono text-xs font-semibold text-[#B45309]">{run.state}</code>
                </div>
                {run.state === 'needs_approval' && run.pendingApproval && (
                  <div className="space-y-3">
                    <p className="text-sm text-[#334155]">
                      <code className="font-mono text-xs text-[#0F172A]">{run.pendingApproval.approvalId}</code> — {run.pendingApproval.description}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onRespondApproval(run.id, true)}
                        className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-md cursor-pointer"
                      >
                        Allow
                      </button>
                      <button
                        type="button"
                        onClick={() => onRespondApproval(run.id, false)}
                        className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md cursor-pointer"
                      >
                        Deny &amp; cancel
                      </button>
                    </div>
                  </div>
                )}
                {run.state === 'waiting_input' && (
                  <div className="space-y-2.5">
                    <p className="text-sm text-[#334155]">{run.pendingPrompt}</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={draftReplies[run.id] ?? ''}
                        onChange={(e) =>
                          setDraftReplies((prev) => ({ ...prev, [run.id]: e.target.value }))
                        }
                        placeholder="Write reply to resume run..."
                        className="flex-1 px-3 py-1.5 text-sm bg-white border border-[#DDE2E8] rounded-md focus:border-[#1D4ED8] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const txt = draftReplies[run.id]?.trim() || 'Yes, apply consistently.';
                          onSendInput(run.id, txt);
                          setDraftReplies((prev) => ({ ...prev, [run.id]: '' }));
                        }}
                        className="px-4 py-1.5 text-xs font-medium text-white bg-[#B45309] hover:bg-[#92400E] rounded-md cursor-pointer whitespace-nowrap"
                      >
                        Send reply
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Notifications list */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">Notifications</h2>
        <div className="bg-white border border-[#DDE2E8] rounded-xl divide-y divide-[#DDE2E8]">
          {visibleNotifs.length === 0 ? (
            <div className="p-6 text-sm text-[#526071]">No unread notifications.</div>
          ) : (
            visibleNotifs.map((n) => (
              <div key={n.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-medium ${
                      n.severity === 'error'
                        ? 'text-[#B91C1C]'
                        : n.severity === 'warning' || n.severity === 'attention'
                          ? 'text-[#B45309]'
                          : 'text-[#526071]'
                    }`}>
                      {n.severity}
                    </span>
                    <span className="text-[#526071] font-mono tabular-nums">{n.createdAt}</span>
                  </div>
                  <div className="text-sm font-semibold text-[#0F172A]">{n.title}</div>
                  <p className="text-xs text-[#526071]">{n.body}</p>
                </div>
                {!n.acknowledgedAt ? (
                  <button
                    type="button"
                    onClick={() => onAckNotification(n.id)}
                    className="px-3 py-1.5 text-xs font-medium text-[#0F172A] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded-md cursor-pointer whitespace-nowrap self-start sm:self-auto"
                  >
                    Mark read
                  </button>
                ) : (
                  <span className="text-xs text-[#64748B] whitespace-nowrap">Read</span>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
