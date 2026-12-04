import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BellRing,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Headset,
  MessageSquareText,
  PackageSearch,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import {
  AGENT_MODEL_OPTIONS,
  type AgentModelId,
  getAgentChatProfile,
  sendAgentChatMessageWithSelfRepair,
} from '../../../services/agentChat';
import type {
  ActiveModule,
  AgentChatId,
  AgentChatMessage,
  AgentSelfRepairReport,
  MonitorStationSnapshot,
} from '../../../types/cmms';

interface AgentChatDrawerProps {
  isOpen: boolean;
  agentId: AgentChatId;
  station: MonitorStationSnapshot | null;
  operatorName: string;
  onClose: () => void;
  onSelectAgent?: (agentId: AgentChatId) => void;
  onOpenTriageModal?: (stationId: string) => void;
  onOpenModule?: (module: ActiveModule, subTab?: string) => void;
  onDataMutated?: () => Promise<void> | void;
  onTypingStateChange?: (agentId: string, isTyping: boolean) => void;
}

const AGENT_ICONS: Record<AgentChatId, React.ReactNode> = {
  all: <Bot className="w-4 h-4" />,
  'assets-fleet': <Server className="w-4 h-4" />,
  'preventive-maint': <ClipboardCheck className="w-4 h-4" />,
  'helpdesk-triage': <Headset className="w-4 h-4" />,
  'parts-disposal': <PackageSearch className="w-4 h-4" />,
  'wifi-portal': <Wifi className="w-4 h-4" />,
  'comms-handover': <MessageSquareText className="w-4 h-4" />,
};

function formatMessageTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderInlineMarkdown(line: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1 py-0.5 rounded bg-slate-800 text-cyan-200 font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : [line];
}

function renderFormattedChatText(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let bulletBuffer: string[] = [];
  let blockKey = 0;

  const flushBullets = () => {
    if (bulletBuffer.length === 0) return;
    blocks.push(
      <ul key={`ul-${blockKey++}`} className="list-disc pl-4 space-y-1 my-1">
        {bulletBuffer.map((item, idx) => (
          <li key={`li-${idx}`} className="break-words">
            {renderInlineMarkdown(item)}
          </li>
        ))}
      </ul>
    );
    bulletBuffer = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const bulletMatch = /^[-*•]\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      bulletBuffer.push(bulletMatch[1]);
      continue;
    }

    flushBullets();

    if (!trimmed) {
      blocks.push(<div key={`sp-${blockKey++}`} className="h-1" />);
      continue;
    }

    const headingMatch = /^#{1,3}\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${blockKey++}`} className="font-semibold text-white mt-1">
          {renderInlineMarkdown(headingMatch[1])}
        </p>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${blockKey++}`} className="break-words">
        {renderInlineMarkdown(rawLine)}
      </p>
    );
  }

  flushBullets();
  return <div className="space-y-1">{blocks}</div>;
}

export const AgentChatDrawer: React.FC<AgentChatDrawerProps> = ({
  isOpen,
  agentId,
  station,
  operatorName,
  onClose,
  onOpenTriageModal,
  onOpenModule,
  onDataMutated,
  onTypingStateChange,
}) => {
  const [selectedModel, setSelectedModel] = useState<AgentModelId>('gemini-4-hydrogen');
  const [allowWriteActions, setAllowWriteActions] = useState(true);
  const [threads, setThreads] = useState<Partial<Record<AgentChatId, AgentChatMessage[]>>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [repairStatusText, setRepairStatusText] = useState<string | null>(null);
  const [repairReport, setRepairReport] = useState<AgentSelfRepairReport | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const activeProfile = useMemo(() => getAgentChatProfile(agentId), [agentId]);
  const activeMessages = threads[agentId] ?? [];

  useEffect(() => {
    if (isOpen) {
      setChatError(null);
      setRepairStatusText(null);
      setRepairReport(null);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 120);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isOpen, agentId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeMessages.length, sending, agentId]);

  const statusColorClass =
    station?.status === 'Needs Triage'
      ? 'bg-rose-500'
      : station?.status === 'New Deltas'
      ? 'bg-orange-500'
      : 'bg-emerald-500';

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    if (!text || sending) return;

    const targetAgent = agentId;
    const priorHistory = threads[targetAgent] ?? [];
    const userMsg: AgentChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
      agentId: targetAgent,
    };

    if (!overrideText) {
      setDraft('');
    }
    setChatError(null);
    setRepairStatusText(null);
    setRepairReport(null);
    setThreads((prev) => ({
      ...prev,
      [targetAgent]: [...(prev[targetAgent] ?? []), userMsg],
    }));
    setSending(true);
    onTypingStateChange?.(targetAgent, true);

    try {
      const { response, repairResult } = await sendAgentChatMessageWithSelfRepair({
        agentId: targetAgent,
        message: text,
        history: priorHistory,
        allowWriteActions,
        model: selectedModel,
        onRepairProgress: (statusText) => setRepairStatusText(statusText),
      });

      if (response) {
        const replyMsg: AgentChatMessage = {
          id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'model',
          text: response.reply,
          timestamp: response.answeredAt || new Date().toISOString(),
          agentId: targetAgent,
          actions: response.actions,
          selfRepair: response.selfRepair,
        };
        setThreads((prev) => ({
          ...prev,
          [targetAgent]: [...(prev[targetAgent] ?? []), replyMsg],
        }));
        if (response.actions && response.actions.length > 0) {
          void onDataMutated?.();
        }
      } else {
        const report = repairResult?.report ?? null;
        setRepairReport(report);
        setChatError(
          repairResult?.finalError ||
            report?.diagnosis ||
            'Unable to reach agent chat right now.'
        );
      }
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Unable to reach agent chat right now.'
      );
    } finally {
      setRepairStatusText(null);
      setSending(false);
      onTypingStateChange?.(targetAgent, false);
    }
  };

  return (
    <aside
      aria-label="Agent Chat Drawer"
      className={`absolute top-0 right-0 bottom-0 z-30 w-full sm:w-[400px] max-w-full bg-[#0c1322] border-l border-slate-700/90 shadow-2xl flex flex-col transition-transform duration-200 ease-out ${
        isOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
      }`}
    >
      {/* Drawer Header */}
      <div className="px-4 py-3 border-b border-slate-800 bg-[#10192b] flex items-start justify-between gap-2 shrink-0">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 text-cyan-300 flex items-center justify-center shrink-0 mt-0.5">
            {AGENT_ICONS[agentId]}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full shrink-0 ${statusColorClass}`} />
              <h3 className="text-xs font-semibold text-white truncate">
                {activeProfile.name}
              </h3>
            </div>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              {activeProfile.role}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close chat drawer"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Model Selector & Controls Bar */}
      <div className="px-4 py-2 border-b border-slate-800 bg-[#0d1525] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
          <Cpu className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <select
            aria-label="Gemini Model"
            value={selectedModel}
            disabled={sending}
            onChange={(e) => setSelectedModel(e.target.value as AgentModelId)}
            className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-[11px] font-medium text-slate-100 focus:outline-none focus:border-cyan-500"
          >
            {AGENT_MODEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label} ({opt.hint})
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAllowWriteActions((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
              allowWriteActions
                ? 'border-emerald-800 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {allowWriteActions ? (
              <ShieldCheck className="w-3 h-3" />
            ) : (
              <ShieldOff className="w-3 h-3" />
            )}
            <span>{allowWriteActions ? 'Edits On' : 'Read-Only'}</span>
          </button>

          {activeMessages.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setThreads((prev) => ({
                  ...prev,
                  [agentId]: [],
                }))
              }
              title="Clear thread"
              className="p-1 rounded-md border border-slate-700 bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Station Delta Context & Shortcuts */}
      {station && (
        <div className="px-4 py-2 border-b border-slate-800/80 bg-[#0b111e] flex items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="min-w-0 truncate text-slate-300">
            <span className="font-mono font-semibold text-white">
              {station.unacknowledgedCount}
            </span>{' '}
            pending alert{station.unacknowledgedCount === 1 ? '' : 's'}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenTriageModal && (
              <button
                type="button"
                onClick={() => onOpenTriageModal(station.id)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-orange-800/80 bg-orange-950/50 text-orange-300 hover:bg-orange-900/50 transition-colors"
              >
                <BellRing className="w-3 h-3" />
                <span>Alerts</span>
              </button>
            )}
            {onOpenModule && activeProfile.moduleTarget && (
              <button
                type="button"
                onClick={() =>
                  onOpenModule(activeProfile.moduleTarget!, activeProfile.moduleSubTab)
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 transition-colors"
              >
                <span>Open Module</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Message History */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {activeMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-2 py-4">
            <div className="w-9 h-9 rounded-lg border border-slate-700 bg-slate-900 text-cyan-300 flex items-center justify-center mb-2.5">
              {AGENT_ICONS[agentId]}
            </div>
            <p className="text-xs font-semibold text-white">
              Direct line to {activeProfile.shortName}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
              Grounded in live Supabase CMMS state and delta alerts.
            </p>
            <div className="mt-3.5 flex flex-col gap-1.5 w-full">
              {activeProfile.starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend(prompt)}
                  className="text-left px-2.5 py-2 text-[11px] rounded-lg border border-slate-800 bg-slate-900/80 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 transition-colors disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {activeMessages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                      isUser
                        ? 'bg-cyan-600 text-white'
                        : 'bg-slate-900 border border-slate-800 text-slate-200'
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between gap-3 text-[10px] mb-1 ${
                        isUser ? 'text-cyan-100' : 'text-slate-400'
                      }`}
                    >
                      <span className="font-semibold">
                        {isUser ? operatorName || 'Operator' : activeProfile.shortName}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatMessageTime(msg.timestamp)}
                      </span>
                    </div>
                    {isUser ? (
                      <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                    ) : (
                      renderFormattedChatText(msg.text)
                    )}
                    {!isUser && msg.selfRepair?.repaired && (
                      <div className="mt-2 pt-2 border-t border-slate-800">
                        <div className="flex items-start gap-1.5 rounded bg-amber-950/60 border border-amber-800/80 px-2 py-1 text-[10px] text-amber-200">
                          <Wrench className="w-3 h-3 shrink-0 mt-0.5 text-amber-400" />
                          <span>{msg.selfRepair.fixApplied}</span>
                        </div>
                      </div>
                    )}
                    {!isUser && msg.actions && msg.actions.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-800 space-y-1">
                        {msg.actions.map((act, idx) => (
                          <div
                            key={`${act.tool}-${idx}`}
                            className="flex items-start gap-1.5 rounded bg-emerald-950/60 border border-emerald-800/80 px-2 py-1 text-[10px] text-emerald-200"
                          >
                            <CheckCircle2 className="w-3 h-3 shrink-0 mt-0.5 text-emerald-400" />
                            <span>{act.summary}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-slate-900 text-xs text-slate-300">
                <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />
                <span>{repairStatusText || `${activeProfile.shortName} is thinking...`}</span>
              </div>
            )}

            {chatError && (
              <div className="rounded-lg border border-rose-800 bg-rose-950/70 px-3 py-2 text-[11px] text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div>{chatError}</div>
                  {repairReport?.fixApplied && (
                    <div className="text-rose-300">Repair: {repairReport.fixApplied}</div>
                  )}
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Prompt Input Footer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="p-3 border-t border-slate-800 bg-[#0f172a] shrink-0"
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={draft}
            disabled={sending}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={`Ask ${activeProfile.shortName} or issue a CMMS command...`}
            className="flex-1 resize-none rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="h-[52px] px-3.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </div>
      </form>
    </aside>
  );
};
