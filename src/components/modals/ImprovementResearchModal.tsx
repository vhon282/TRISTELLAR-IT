import React, { useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Bot,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lightbulb,
  Play,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { RESEARCH_FOCUS_AREAS } from '../../services/researchAgent';
import type {
  ImprovementProposal,
  MonitorState,
  ResearchPriority,
  ResearchStatus,
} from '../../types/cmms';

interface ImprovementResearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  proposals: ImprovementProposal[];
  researchState: MonitorState | null;
  researching: boolean;
  researchNotice: string | null;
  researchError: string | null;
  updatingIds: string[];
  autoResearchEnabled: boolean;
  autoIntervalMinutes: number;
  onToggleAutoResearch: (enabled: boolean) => void;
  onChangeAutoInterval: (minutes: number) => void;
  onRunResearch: (focusArea: string, customTopic?: string) => void;
  onUpdateProposalStatus: (id: string, status: ResearchStatus) => void;
  onChatWithResearchAgent?: () => void;
}

type ResearchTab = 'new' | 'planned' | 'implemented' | 'all';

const PRIORITY_STYLE: Record<
  ResearchPriority,
  { label: string; textClass: string; cardClass: string }
> = {
  high: {
    label: 'High Impact',
    textClass: 'text-rose-700 dark:text-rose-300',
    cardClass:
      'border-rose-200/90 dark:border-rose-900/70 bg-rose-50/20 dark:bg-rose-950/10',
  },
  medium: {
    label: 'Medium Impact',
    textClass: 'text-orange-700 dark:text-orange-300',
    cardClass:
      'border-orange-200/90 dark:border-orange-900/70 bg-orange-50/15 dark:bg-orange-950/10',
  },
  low: {
    label: 'Quick Win',
    textClass: 'text-sky-700 dark:text-sky-300',
    cardClass: 'border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950/60',
  },
};

function formatResearchTime(iso: string | null | undefined): string {
  if (!iso) return 'Not yet run';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ImprovementResearchModal: React.FC<ImprovementResearchModalProps> = ({
  isOpen,
  onClose,
  proposals,
  researchState,
  researching,
  researchNotice,
  researchError,
  updatingIds,
  autoResearchEnabled,
  autoIntervalMinutes,
  onToggleAutoResearch,
  onChangeAutoInterval,
  onRunResearch,
  onUpdateProposalStatus,
  onChatWithResearchAgent,
}) => {
  const [activeTab, setActiveTab] = useState<ResearchTab>('new');
  const [focusArea, setFocusArea] = useState<string>(RESEARCH_FOCUS_AREAS[0]);
  const [customTopic, setCustomTopic] = useState('');

  const counts = useMemo(() => {
    let newCount = 0;
    let plannedCount = 0;
    let implementedCount = 0;
    for (const p of proposals) {
      if (p.status === 'new') newCount += 1;
      else if (p.status === 'planned') plannedCount += 1;
      else if (p.status === 'implemented') implementedCount += 1;
    }
    return {
      newCount,
      plannedCount,
      implementedCount,
      allCount: proposals.filter((p) => p.status !== 'dismissed').length,
    };
  }, [proposals]);

  const visibleProposals = useMemo(() => {
    if (activeTab === 'new') return proposals.filter((p) => p.status === 'new');
    if (activeTab === 'planned') return proposals.filter((p) => p.status === 'planned');
    if (activeTab === 'implemented') {
      return proposals.filter((p) => p.status === 'implemented');
    }
    return proposals.filter((p) => p.status !== 'dismissed');
  }, [proposals, activeTab]);

  const handleRunSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (researching) return;
    onRunResearch(focusArea, customTopic.trim() || undefined);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Continuous Improvement Research Agent"
      subtitle="Continuously analyzes live CMMS metrics and researches web best practices to propose project upgrades."
      maxWidthClass="max-w-4xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2.5 text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
            <span>
              Last research: {formatResearchTime(researchState?.lastCheckedAt)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {counts.newCount} new · {counts.plannedCount} planned · {counts.implementedCount} shipped
            </span>
          </div>
          <div className="flex items-center gap-2">
            {onChatWithResearchAgent && (
              <button
                type="button"
                onClick={onChatWithResearchAgent}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
              >
                <Bot className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                <span>Chat with Research Agent</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Continuous Auto-Research Controls & Focus Runner */}
        <form
          onSubmit={handleRunSubmit}
          className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-800 dark:text-stone-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoResearchEnabled}
                  onChange={(e) => onToggleAutoResearch(e.target.checked)}
                  className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
                />
                <span>Always-On Auto-Research</span>
              </label>

              {autoResearchEnabled && (
                <select
                  value={autoIntervalMinutes}
                  onChange={(e) => onChangeAutoInterval(Number(e.target.value))}
                  aria-label="Auto-research interval"
                  className="px-2.5 py-1 text-xs rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                >
                  <option value={15}>Every 15 min</option>
                  <option value={30}>Every 30 min</option>
                  <option value={60}>Every 60 min</option>
                </select>
              )}
            </div>

            <span className="text-xs font-mono text-stone-500 dark:text-stone-400">
              {researching
                ? 'Researching live metrics & web sources...'
                : autoResearchEnabled
                  ? 'Agent Active'
                  : 'Manual Mode'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-4">
              <select
                value={focusArea}
                onChange={(e) => setFocusArea(e.target.value)}
                aria-label="Research focus area"
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              >
                {RESEARCH_FOCUS_AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-5">
              <input
                type="text"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="Optional topic (e.g. reduce KIOSK downtime or offline PM sync)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={researching}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {researching ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>{researching ? 'Researching...' : 'Research Now'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Feedback Banners */}
        {researchError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {researchError}
          </div>
        )}
        {researchNotice && !researchError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
            {researchNotice}
          </div>
        )}

        {/* Filter Tabs */}
        <div className="inline-flex items-center p-1 rounded-lg bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
          {(
            [
              { id: 'new', label: `New Insights (${counts.newCount})` },
              { id: 'planned', label: `Planned (${counts.plannedCount})` },
              { id: 'implemented', label: `Implemented (${counts.implementedCount})` },
              { id: 'all', label: `All (${counts.allCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Research Proposals List */}
        {visibleProposals.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40">
            <Lightbulb className="w-8 h-8 text-stone-400 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
              No improvement proposals in this tab yet
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              Click <strong>Research Now</strong> to analyze live CMMS bottlenecks and web best practices, or leave Auto-Research active.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleProposals.map((proposal) => {
              const prio = PRIORITY_STYLE[proposal.priority] || PRIORITY_STYLE.medium;
              const isBusy = updatingIds.includes(proposal.id);

              return (
                <article
                  key={proposal.id}
                  className={`rounded-xl border p-4 space-y-3 ${prio.cardClass}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <span className={`font-semibold ${prio.textClass}`}>
                          {prio.label}
                        </span>
                        <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-medium text-stone-700 dark:text-stone-300">
                          {proposal.category}
                        </span>
                        <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-stone-500 dark:text-stone-400">
                          {proposal.focusArea}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 leading-snug">
                        {proposal.title}
                      </h3>
                    </div>

                    <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 shrink-0">
                      <Clock className="w-3 h-3" />
                      {formatResearchTime(proposal.createdAt)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <p className="font-semibold text-stone-700 dark:text-stone-300">
                        Observed in Project
                      </p>
                      <p className="text-stone-600 dark:text-stone-400 leading-relaxed">
                        {proposal.problemObserved}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="font-semibold text-stone-700 dark:text-stone-300">
                        Recommended Upgrade
                      </p>
                      <p className="text-stone-600 dark:text-stone-300 leading-relaxed">
                        {proposal.recommendation}
                      </p>
                    </div>
                  </div>

                  {proposal.expectedImpact && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                      Expected impact: {proposal.expectedImpact}
                    </p>
                  )}

                  {proposal.implementationSteps.length > 0 && (
                    <div className="pt-2 border-t border-stone-200/60 dark:border-stone-800/80">
                      <p className="text-[11px] font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                        Implementation Steps
                      </p>
                      <ol className="list-decimal list-inside space-y-1 text-xs text-stone-600 dark:text-stone-300">
                        {proposal.implementationSteps.map((step, i) => (
                          <li key={i} className="leading-relaxed">
                            {step}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {proposal.sources.length > 0 && (
                    <div className="pt-2 border-t border-stone-200/60 dark:border-stone-800/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span className="font-medium text-stone-500 dark:text-stone-400">
                        Sources:
                      </span>
                      {proposal.sources.map((src, idx) => (
                        <a
                          key={`${src.uri}-${idx}`}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-orange-700 dark:text-orange-300 hover:underline max-w-[220px] truncate"
                        >
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Proposal Lifecycle Actions */}
                  <div className="pt-2 border-t border-stone-200/60 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-stone-500 dark:text-stone-400 capitalize">
                      Status: <strong className="text-stone-800 dark:text-stone-200">{proposal.status}</strong>
                      {proposal.reviewedBy ? ` · Reviewed by ${proposal.reviewedBy}` : ''}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {proposal.status !== 'planned' && proposal.status !== 'implemented' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateProposalStatus(proposal.id, 'planned')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-50 transition-colors"
                        >
                          <BookOpenCheck className="w-3 h-3" />
                          <span>Plan Upgrade</span>
                        </button>
                      )}
                      {proposal.status !== 'implemented' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateProposalStatus(proposal.id, 'implemented')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Mark Implemented</span>
                        </button>
                      )}
                      {proposal.status !== 'dismissed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateProposalStatus(proposal.id, 'dismissed')}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-stone-500 hover:text-rose-700 dark:text-stone-400 dark:hover:text-rose-300 disabled:opacity-50 transition-colors"
                        >
                          <XCircle className="w-3 h-3" />
                          <span>Dismiss</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
