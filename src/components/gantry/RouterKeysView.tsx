import { useState } from 'react';
import { keyRefError } from '../../utils/keyRef';
import { KeyRound, Plus, Zap } from 'lucide-react';
import type { GantryState, ProviderTier } from '../../store/gantryStore';

interface RouterKeysViewProps {
  state: GantryState;
  onAddProfile: (input: {
    displayName: string;
    provider: string;
    tier: ProviderTier;
    modelId: string;
    keyRef: string;
    softBudgetUsd: number | null;
  }) => void;
  onToggleProfile: (profileId: string) => void;
  onToggleKeyPresence: (profileId: string) => void;
  onSimulateRuleFailover: (ruleId: string) => void;
}

export function RouterKeysView({
  state,
  onAddProfile,
  onToggleProfile,
  onToggleKeyPresence,
  onSimulateRuleFailover,
}: RouterKeysViewProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [provider, setProvider] = useState('provider_custom');
  const [tier, setTier] = useState<ProviderTier>('free');
  const [modelId, setModelId] = useState('');
  const [keyRef, setKeyRef] = useState('KEY_REF_4');
  const [budget, setBudget] = useState('');
  const [testResult, setTestResult] = useState<string | null>(null);
  const keyRefProblem = keyRefError(keyRef);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !modelId.trim()) return;
    // Reject instead of rewriting: a pasted API key must not be saved under a mangled handle.
    if (keyRefError(keyRef) !== null) return;
    onAddProfile({
      displayName: displayName.trim(),
      provider: provider.trim() || 'provider_custom',
      tier,
      modelId: modelId.trim(),
      keyRef: keyRef.trim(),
      softBudgetUsd: budget.trim() ? Number(budget) : null,
    });
    setDisplayName('');
    setModelId('');
    setBudget('');
    setShowAdd(false);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#526071]">
            OS keyring boundary · opaque key_ref handles only (never raw keys)
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Model Router &amp; Key Refs
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Add profile (key_ref)
        </button>
      </div>

      {testResult && (
        <div className="bg-white border border-[#DDE2E8] rounded-xl px-4 py-3 text-xs text-[#0F172A] flex items-center justify-between gap-3">
          <span className="font-mono">{testResult}</span>
          <button
            type="button"
            onClick={() => setTestResult(null)}
            className="text-[#526071] hover:text-[#0F172A] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#DDE2E8] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Profile name
            <input
              required
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Backup Free Pool"
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Provider ID
            <input
              type="text"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Tier
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value as ProviderTier)}
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="paid">paid</option>
              <option value="free">free</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Model ID
            <input
              required
              type="text"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              placeholder="fast-coder"
              className="w-full px-3 py-2 text-sm font-mono text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Opaque key_ref (never paste real key)
            <input
              required
              type="text"
              value={keyRef}
              onChange={(e) => setKeyRef(e.target.value)}
              placeholder="KEY_REF_4"
              aria-invalid={keyRefProblem !== null}
              className="w-full px-3 py-2 text-sm font-mono text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
            {keyRefProblem && (
              <span role="alert" className="block text-[11px] font-normal text-[#B91C1C]">
                {keyRefProblem}
              </span>
            )}
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Soft budget USD (optional)
            <input
              type="number"
              min="0"
              step="0.5"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="15.00"
              className="w-full px-3 py-2 text-sm font-mono text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3.5 py-2 text-xs font-medium text-[#475569] bg-[#F1F3F6] rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={keyRefProblem !== null}
              className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Save profile
            </button>
          </div>
        </form>
      )}

      {/* Provider profiles */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">Provider Profiles (Keychain Metadata Only)</h2>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-2.5 px-4 whitespace-nowrap">Profile</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Tier</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">key_ref</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Budget</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Keyring</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8]">
                {state.profiles.map((p) => {
                  const pct =
                    p.softBudgetUsd && p.softBudgetUsd > 0
                      ? Math.round((p.spentUsd / p.softBudgetUsd) * 100)
                      : null;
                  return (
                    <tr key={p.id} className="hover:bg-[#F6F7F9]/60">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#0F172A]">{p.displayName}</div>
                        <div className="font-mono text-[11px] text-[#526071]">
                          {p.provider} · {p.modelId}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#334155] whitespace-nowrap">
                        {p.tier}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#1D4ED8] whitespace-nowrap">
                        {p.keyRef}
                      </td>
                      <td className={`py-3 px-4 font-mono text-xs text-right tabular-nums whitespace-nowrap ${
                        pct !== null && pct >= 80 ? 'text-[#B45309] font-semibold' : 'text-[#334155]'
                      }`}>
                        {p.softBudgetUsd
                          ? `$${p.spentUsd.toFixed(2)} / $${p.softBudgetUsd.toFixed(2)} (${pct}%)`
                          : 'No cap'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setTestResult(
                                `router.test_key_ref {"key_ref":"${p.keyRef}"} -> {"key_ref":"${p.keyRef}","present":${p.keyPresent}}`
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F172A] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3" />
                            {p.keyPresent ? 'Present' : 'Missing'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleKeyPresence(p.id)}
                            className="px-2 py-1 text-xs text-[#526071] hover:text-[#0F172A] cursor-pointer"
                          >
                            Toggle
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleProfile(p.id)}
                            className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                              p.enabled
                                ? 'bg-[#F0FDF4] text-[#15803D]'
                                : 'bg-[#F1F3F6] text-[#64748B]'
                            }`}
                          >
                            {p.enabled ? 'Enabled' : 'Paused'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Routing rules */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">Routing &amp; Failover Rules</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {state.rules.map((rule) => {
            const prim = state.profiles.find((p) => p.id === rule.primaryProfileId);
            const fb = state.profiles.find((p) => p.id === rule.fallbackProfileId);
            return (
              <div key={rule.id} className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#0F172A]">{rule.name}</h3>
                  <span className="font-mono text-xs text-[#526071] tabular-nums">priority {rule.priority}</span>
                </div>
                <p className="font-mono text-xs text-[#334155]">
                  {prim?.keyRef ?? rule.primaryProfileId} → {fb?.keyRef ?? 'none'} (429/timeout failover)
                </p>
                <button
                  type="button"
                  onClick={() => onSimulateRuleFailover(rule.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] rounded-md cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Test HTTP 429 failover
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Usage records */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">Usage Records ({state.usage.length})</h2>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-2.5 px-4 whitespace-nowrap">Run</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">key_ref</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Model</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Tokens In / Out</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Est. USD</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Path</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8] font-mono text-xs">
                {state.usage.slice().reverse().map((u) => (
                  <tr key={u.id} className="hover:bg-[#F6F7F9]/60">
                    <td className="py-2.5 px-4 text-[#0F172A] whitespace-nowrap">{u.runId}</td>
                    <td className="py-2.5 px-4 text-[#1D4ED8] whitespace-nowrap">{u.keyRef}</td>
                    <td className="py-2.5 px-4 text-[#334155] whitespace-nowrap">{u.modelId}</td>
                    <td className="py-2.5 px-4 text-right text-[#334155] tabular-nums whitespace-nowrap">
                      {u.inputTokens.toLocaleString()} / {u.outputTokens.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-[#0F172A] tabular-nums whitespace-nowrap">
                      ${u.estimatedUsd.toFixed(2)}
                    </td>
                    <td className={`py-2.5 px-4 whitespace-nowrap ${u.wasFailover ? 'text-[#B45309]' : 'text-[#15803D]'}`}>
                      {u.wasFailover ? 'failover' : 'primary'}
                    </td>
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
