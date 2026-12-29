import { useState } from 'react';
import { ProcessModelView } from '../ProcessModelView';
import { ProtocolExplorerView } from '../ProtocolExplorerView';
import { StateMachineView } from '../StateMachineView';
import { FailureModesView } from '../FailureModesView';
import { DataModelView } from '../DataModelView';
import { AdapterReplayView } from '../AdapterReplayView';
import { SpikesSummaryView } from '../SpikesSummaryView';
import { NeedsVerificationView } from '../NeedsVerificationView';
import { MarkdownView } from '../MarkdownView';

type SpecTab =
  | 'process-model'
  | 'protocol'
  | 'state-machine'
  | 'failure-modes'
  | 'data-model'
  | 'adapters'
  | 'spikes'
  | 'verification'
  | 'markdown';

const SPEC_TABS: { id: SpecTab; label: string }[] = [
  { id: 'process-model', label: 'Processes' },
  { id: 'protocol', label: 'Protocol' },
  { id: 'state-machine', label: 'State Machine' },
  { id: 'failure-modes', label: 'Failure Modes' },
  { id: 'data-model', label: 'Data Model' },
  { id: 'adapters', label: 'Adapters' },
  { id: 'spikes', label: 'Spikes & Summary' },
  { id: 'verification', label: 'Needs Verification' },
  { id: 'markdown', label: 'architecture.md' },
];

interface SpecsHubViewProps {
  onDownloadSpec: () => void;
}

export function SpecsHubView({ onDownloadSpec }: SpecsHubViewProps) {
  const [tab, setTab] = useState<SpecTab>('process-model');

  const renderTab = () => {
    switch (tab) {
      case 'process-model':
        return <ProcessModelView />;
      case 'protocol':
        return <ProtocolExplorerView />;
      case 'state-machine':
        return <StateMachineView />;
      case 'failure-modes':
        return <FailureModesView />;
      case 'data-model':
        return <DataModelView />;
      case 'adapters':
        return <AdapterReplayView />;
      case 'spikes':
        return <SpikesSummaryView />;
      case 'verification':
        return <NeedsVerificationView />;
      case 'markdown':
        return <MarkdownView onDownload={onDownloadSpec} />;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg" role="tablist">
        {SPEC_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === t.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#526071] hover:text-[#0F172A]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {renderTab()}
    </div>
  );
}
