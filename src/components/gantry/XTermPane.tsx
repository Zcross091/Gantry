import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import type { Run, Workspace } from '../../store/gantryStore';

interface XTermPaneProps {
  run: Run;
  workspace: Workspace | undefined;
  onAppendLine: (runId: string, line: string) => void;
}

export function XTermPane({ run, workspace, onAppendLine }: XTermPaneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const lastBufferLenRef = useRef<number>(0);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 12.5,
      lineHeight: 1.45,
      theme: {
        background: '#0F172A',
        foreground: '#E2E8F0',
        cursor: '#60A5FA',
        selectionBackground: '#1E3A8A',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(el);
    fitAddon.fit();

    termRef.current = term;

    // Replay ring buffer lines
    for (const line of run.terminalBuffer) {
      term.writeln(line);
    }
    lastBufferLenRef.current = run.terminalBuffer.length;

    const promptStr = `\r\n\x1b[38;5;75mgantry:${run.id}\x1b[0m $ `;
    term.write(promptStr);

    let lineBuf = '';
    const handleCommand = (cmd: string) => {
      const trimmed = cmd.trim();
      if (!trimmed) {
        term.write(promptStr);
        return;
      }
      if (trimmed === 'clear') {
        term.clear();
        term.write(`\x1b[38;5;75mgantry:${run.id}\x1b[0m $ `);
        return;
      }
      let output = '';
      if (trimmed === 'help') {
        output = 'Available commands: help, status, pwd, ls, git status, git diff, clear';
      } else if (trimmed === 'status') {
        output = `run=${run.id} state=${run.state} adapter=${run.adapterTier} worktree=${workspace?.worktreePath ?? 'n/a'}`;
      } else if (trimmed === 'pwd') {
        output = workspace?.worktreePath ?? '~/.gantry/worktrees';
      } else if (trimmed === 'ls') {
        output =
          workspace?.engineProfile === 'godot'
            ? 'project.godot  scripts/  scenes/  tests/  .godot/'
            : workspace?.engineProfile === 'unreal'
              ? 'FoundrySim.uproject  Config/  Source/  Content/'
              : workspace?.engineProfile === 'android_studio'
                ? 'settings.gradle.kts  app/  build.gradle.kts  .gradle/'
                : 'README.md  src/  tests/';
      } else if (trimmed === 'git status') {
        const files = workspace?.dirtyFiles ?? [];
        output =
          files.length === 0
            ? `On branch ${workspace?.branchName ?? 'gantry/task'}\nnothing to commit, working tree clean`
            : `On branch ${workspace?.branchName ?? 'gantry/task'}\n${files.join('\n')}`;
      } else if (trimmed === 'git diff') {
        output =
          (workspace?.dirtyFiles.length ?? 0) > 0
            ? `diff --git a/${workspace?.dirtyFiles[0].replace(/^\S+\s+/, '') ?? 'file'}\n+  # isolated worktree edit`
            : 'No unstaged diff.';
      } else {
        output = `simulated PTY shell: executed "${trimmed}" inside ${workspace?.worktreePath ?? 'worktree'} (type "help" for built-ins)`;
      }

      for (const outLine of output.split('\n')) {
        term.writeln(`\r\n${outLine}`);
      }
      onAppendLine(run.id, `$ ${trimmed}`);
      onAppendLine(run.id, output.replace(/\n/g, ' | '));
      term.write(`\r\n\x1b[38;5;75mgantry:${run.id}\x1b[0m $ `);
    };

    const disposable = term.onData((data) => {
      if (data === '\r') {
        handleCommand(lineBuf);
        lineBuf = '';
      } else if (data === '\x7f') {
        if (lineBuf.length > 0) {
          lineBuf = lineBuf.slice(0, -1);
          term.write('\b \b');
        }
      } else if (data >= ' ') {
        lineBuf += data;
        term.write(data);
      }
    });

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {
        // ignore resize race on unmount
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      disposable.dispose();
      term.dispose();
      termRef.current = null;
    };
  }, [run.id]);

  // Write any newly appended external events into the live xterm pane
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    if (run.terminalBuffer.length > lastBufferLenRef.current) {
      const added = run.terminalBuffer.slice(lastBufferLenRef.current);
      for (const line of added) {
        if (!line.startsWith('$ ')) {
          term.writeln(`\r\n${line}`);
        }
      }
      lastBufferLenRef.current = run.terminalBuffer.length;
    }
  }, [run.terminalBuffer.length]);

  return (
    <div className="bg-[#0F172A] border border-[#1E293B] rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
        <div className="font-mono">
          {run.id} · {workspace?.branchName ?? 'detached'} · {run.adapterTier}
        </div>
        <div className="font-mono text-[#CBD5E1]">{run.state}</div>
      </div>
      <div ref={hostRef} className="w-full h-[360px] p-2" />
    </div>
  );
}
