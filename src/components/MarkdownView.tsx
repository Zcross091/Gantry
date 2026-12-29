import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { architectureMarkdown } from '../data/architectureData';

interface MarkdownViewProps {
  onDownload: () => void;
}

export function MarkdownView({ onDownload }: MarkdownViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(architectureMarkdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const lineCount = architectureMarkdown.split('\n').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#526071] tabular-nums">
            Canonical repository artifact · {lineCount} lines
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] font-mono">
            docs/architecture.md
          </h1>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#DDE2E8] hover:bg-[#F1F3F6] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#15803D]" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Markdown
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download file
          </button>
        </div>
      </div>

      <div className="bg-[#0F172A] border border-[#1E293B] rounded-xl overflow-hidden">
        <pre className="p-5 sm:p-6 font-mono text-[12.5px] leading-relaxed text-[#E2E8F0] overflow-x-auto whitespace-pre">
          {architectureMarkdown}
        </pre>
      </div>
    </div>
  );
}
