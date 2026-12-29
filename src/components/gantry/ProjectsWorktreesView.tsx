import { useState } from 'react';
import { FolderPlus, Trash2 } from 'lucide-react';
import type { CacheMode, EngineKind, GantryState } from '../../store/gantryStore';

interface ProjectsWorktreesViewProps {
  state: GantryState;
  onAddProject: (input: { displayName: string; rootPath: string; defaultBranch: string; engineKind: EngineKind; setupCommand: string }) => void;
  onToggleDirty: (workspaceId: string) => void;
  onRunSetup: (workspaceId: string) => void;
  onChangeCacheMode: (workspaceId: string, mode: CacheMode) => void;
  onRemoveWorktree: (workspaceId: string, force: boolean) => { ok: boolean; error?: string };
}

const ENGINE_LABELS: Record<EngineKind, string> = {
  godot: 'Godot',
  unreal: 'Unreal',
  android_studio: 'Android Studio',
  generic: 'Generic',
};

export function ProjectsWorktreesView({
  state,
  onAddProject,
  onToggleDirty,
  onRunSetup,
  onChangeCacheMode,
  onRemoveWorktree,
}: ProjectsWorktreesViewProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [branch, setBranch] = useState('main');
  const [engineKind, setEngineKind] = useState<EngineKind>('godot');
  const [setupCmd, setSetupCmd] = useState('');
  const [conflictMsg, setConflictMsg] = useState<{ id: string; text: string } | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !rootPath.trim()) return;
    onAddProject({
      displayName: name.trim(),
      rootPath: rootPath.trim(),
      defaultBranch: branch.trim() || 'main',
      engineKind,
      setupCommand: setupCmd.trim(),
    });
    setName('');
    setRootPath('');
    setSetupCmd('');
    setShowAdd(false);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#526071]">
            Single-writer isolation · main checkouts remain read-only
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Projects &amp; Worktrees
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer self-start sm:self-auto"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          Register project
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#DDE2E8] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Display name
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="SpaceRig (Godot)"
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Repository root path
            <input
              type="text"
              required
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
              placeholder="~/repos/spacerig"
              className="w-full px-3 py-2 text-sm font-mono text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Engine profile
            <select
              value={engineKind}
              onChange={(e) => setEngineKind(e.target.value as EngineKind)}
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="godot">Godot</option>
              <option value="unreal">Unreal Engine</option>
              <option value="android_studio">Android Studio</option>
              <option value="generic">Generic Git</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071]">
            Default branch
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono text-[#0F172A] bg-white border border-[#DDE2E8] rounded-lg focus:border-[#1D4ED8] focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#526071] sm:col-span-1 lg:col-span-2">
            Worktree setup command (runs strictly inside worktree)
            <input
              type="text"
              value={setupCmd}
              onChange={(e) => setSetupCmd(e.target.value)}
              placeholder="Optional setup command..."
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
              className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              Save project
            </button>
          </div>
        </form>
      )}

      {/* Registered Projects */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">Registered Projects ({state.projects.length})</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {state.projects.map((p) => {
            const wtCount = state.workspaces.filter((w) => w.projectId === p.id && w.status !== 'removed').length;
            return (
              <div key={p.id} className="bg-white border border-[#DDE2E8] rounded-xl p-5 space-y-2">
                <div className="flex items-baseline justify-between gap-2 text-xs text-[#526071]">
                  <span>{ENGINE_LABELS[p.engineKind]}</span>
                  <span className="tabular-nums">{wtCount} worktrees</span>
                </div>
                <h3 className="text-base font-semibold text-[#0F172A]">{p.displayName}</h3>
                <code className="block text-xs font-mono text-[#526071] truncate">{p.rootPath}</code>
                <div className="text-xs text-[#526071]">
                  Base branch: <code className="font-mono text-[#0F172A]">{p.defaultBranch}</code>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Worktree Conflict Banner */}
      {conflictMsg && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#92400E] leading-relaxed">
            <span className="font-semibold">ERR_WORKTREE_CONFLICT (-32003):</span> {conflictMsg.text}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onRemoveWorktree(conflictMsg.id, true);
                setConflictMsg(null);
              }}
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md cursor-pointer whitespace-nowrap"
            >
              Force remove &amp; discard
            </button>
            <button
              type="button"
              onClick={() => setConflictMsg(null)}
              className="px-3 py-1.5 text-xs font-medium text-[#78350F] bg-white border border-[#FDE68A] rounded-md cursor-pointer"
            >
              Keep
            </button>
          </div>
        </div>
      )}

      {/* Worktrees Table */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#0F172A]">Managed Git Worktrees</h2>
        <div className="bg-white border border-[#DDE2E8] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DDE2E8] bg-[#F6F7F9] text-xs font-semibold text-[#526071]">
                  <th className="py-2.5 px-4 whitespace-nowrap">Worktree</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Engine</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Cache Mode</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DDE2E8]">
                {state.workspaces.map((w) => (
                  <tr key={w.id} className="hover:bg-[#F6F7F9]/60">
                    <td className="py-3 px-4">
                      <code className="font-mono text-xs font-medium text-[#0F172A]">{w.branchName}</code>
                      <div className="font-mono text-[11px] text-[#526071] truncate max-w-xs">{w.worktreePath}</div>
                      {w.dirtyFiles.length > 0 && (
                        <div className="mt-1 font-mono text-[11px] text-[#B45309]">
                          {w.dirtyFiles.join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#334155] whitespace-nowrap">
                      {ENGINE_LABELS[w.engineProfile]}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <select
                        value={w.cacheMode}
                        disabled={w.status === 'removed'}
                        onChange={(e) => onChangeCacheMode(w.id, e.target.value as CacheMode)}
                        className="px-2 py-1 text-xs font-mono bg-white border border-[#DDE2E8] rounded text-[#0F172A] disabled:opacity-50"
                      >
                        <option value="isolated">isolated</option>
                        <option value="shared_readonly">shared_readonly</option>
                        <option value="shared_symlink">shared_symlink</option>
                      </select>
                    </td>
                    <td className={`py-3 px-4 font-mono text-xs font-medium whitespace-nowrap ${
                      w.status === 'dirty'
                        ? 'text-[#B45309]'
                        : w.status === 'removed'
                          ? 'text-[#64748B]'
                          : 'text-[#15803D]'
                    }`}>
                      {w.status}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {w.status !== 'removed' && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onRunSetup(w.id)}
                            className="px-2.5 py-1 text-xs font-medium text-[#334155] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded cursor-pointer"
                          >
                            Setup
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleDirty(w.id)}
                            className="px-2.5 py-1 text-xs font-medium text-[#334155] bg-[#F1F3F6] hover:bg-[#E2E8F0] rounded cursor-pointer"
                          >
                            {w.dirtyFiles.length > 0 ? 'Clean' : 'Mark dirty'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const res = onRemoveWorktree(w.id, false);
                              if (!res.ok && res.error) {
                                setConflictMsg({ id: w.id, text: res.error });
                              } else {
                                setConflictMsg(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        </div>
                      )}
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
