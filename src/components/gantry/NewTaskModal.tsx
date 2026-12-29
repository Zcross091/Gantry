import { useState } from 'react';
import { X } from 'lucide-react';
import type { AdapterTier, GantryState } from '../../store/gantryStore';

interface NewTaskModalProps {
  state: GantryState;
  onClose: () => void;
  onCreate: (input: {
    projectId: string;
    title: string;
    prompt: string;
    adapterTier: AdapterTier;
    routingRuleId: string;
  }) => void;
}

export function NewTaskModal({ state, onClose, onCreate }: NewTaskModalProps) {
  const [projectId, setProjectId] = useState(state.projects[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [adapterTier, setAdapterTier] = useState<AdapterTier>('acp');
  const [routingRuleId, setRoutingRuleId] = useState(state.rules[0]?.id ?? '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !title.trim()) return;
    onCreate({
      projectId,
      title: title.trim(),
      prompt: prompt.trim() || 'Implement the requested change inside the isolated worktree.',
      adapterTier,
      routingRuleId,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-task-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-white border border-[#DDE2E8] rounded-xl p-6 space-y-5 shadow-lg"
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DDE2E8]">
          <div>
            <h2 id="new-task-title" className="text-lg font-semibold text-[#0F172A]">
              New Task &amp; Worktree Run
            </h2>
            <p className="text-xs text-[#526071]">
              Creates an isolated git branch and queues a run inside workbench-daemon.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-[#526071] hover:bg-[#F1F3F6] rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          <label className="block space-y-1 text-xs font-medium text-[#526071]">
            Project
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            >
              {state.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName} ({p.defaultBranch})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#526071]">
            Task title
            <input
              required
              autoFocus
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Fix shader compile warning on Vulkan"
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#526071]">
            Agent prompt
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe the change to execute strictly inside the task worktree..."
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1 text-xs font-medium text-[#526071]">
              Adapter tier
              <select
                value={adapterTier}
                onChange={(e) => setAdapterTier(e.target.value as AdapterTier)}
                className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="acp">Priority 1 · ACP (stdio)</option>
                <option value="structured_cli">Priority 2 · Headless CLI</option>
                <option value="pty">Priority 3 · PTY wrapper</option>
                <option value="fake">Test · Fake fixture replay</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#526071]">
              Routing rule
              <select
                value={routingRuleId}
                onChange={(e) => setRoutingRuleId(e.target.value)}
                className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
              >
                {state.rules.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[#DDE2E8]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#475569] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded-lg cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
          >
            Create worktree &amp; enqueue
          </button>
        </div>
      </form>
    </div>
  );
}
