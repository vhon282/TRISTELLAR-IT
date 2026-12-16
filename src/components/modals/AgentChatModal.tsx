import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Headset,
  ImagePlus,
  MessageSquareText,
  PackageSearch,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  ShieldOff,
  Trash2,
  User,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { CameraCaptureModal } from './CameraCaptureModal';
import {
  AGENT_CHAT_PROFILES,
  AGENT_MODEL_OPTIONS,
  type AgentModelId,
  getAgentChatProfile,
  sendAgentChatMessageWithSelfRepair,
} from '../../services/agentChat';
import { getSavedApiBaseUrl, saveApiBaseUrl } from '../../services/apiOrigin';
import { buildStationSnapshots } from '../../services/deltaMonitor';
import {
  MAX_CHAT_ATTACHMENTS,
  fileToChatAttachment,
  formatAttachmentSize,
} from '../../utils/chatImages';
import type {
  ActiveModule,
  AgentChatAttachment,
  AgentChatId,
  AgentChatMessage,
  AgentSelfRepairReport,
  CmmsDelta,
  MonitorState,
  MonitorStationSnapshot,
} from '../../types/cmms';

interface AgentChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAgentId?: AgentChatId;
  deltas: CmmsDelta[];
  monitorState: MonitorState | null;
  operatorName: string;
  onOpenModule?: (module: ActiveModule, subTab?: string) => void;
  onDataMutated?: () => Promise<void> | void;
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

function formatLatency(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;
}

function formatTimingTooltip(timing?: AgentChatMessage['timing']): string | undefined {
  if (!timing) return undefined;
  const parts: string[] = [`End-to-end: ${timing.totalMs}ms`];
  if (typeof timing.authMs === 'number') parts.push(`Auth: ${timing.authMs}ms`);
  if (typeof timing.contextMs === 'number') parts.push(`Context: ${timing.contextMs}ms`);
  if (typeof timing.llmMs === 'number') parts.push(`Model: ${timing.llmMs}ms`);
  if (timing.modelUsed) {
    const stepText = typeof timing.steps === 'number' ? `, ${timing.steps} step${timing.steps === 1 ? '' : 's'}` : '';
    parts.push(`${timing.modelUsed}${stepText}`);
  }
  return parts.join(' · ');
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
        <strong key={`b-${keyIdx++}`} className="font-semibold text-stone-900 dark:text-stone-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1 py-0.5 rounded bg-stone-100 dark:bg-stone-800 font-mono text-[11px]"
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
      blocks.push(<div key={`sp-${blockKey++}`} className="h-1.5" />);
      continue;
    }

    const headingMatch = /^#{1,3}\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${blockKey++}`} className="font-semibold text-stone-900 dark:text-stone-100 mt-1">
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

export const AgentChatModal: React.FC<AgentChatModalProps> = ({
  isOpen,
  onClose,
  initialAgentId = 'all',
  deltas,
  monitorState,
  operatorName,
  onOpenModule,
  onDataMutated,
}) => {
  const [selectedAgentId, setSelectedAgentId] = useState<AgentChatId>(initialAgentId);
  const [selectedModel, setSelectedModel] = useState<AgentModelId>('gemini-3.5-flash-lite');
  const [threads, setThreads] = useState<Partial<Record<AgentChatId, AgentChatMessage[]>>>(
    {}
  );
  const [draft, setDraft] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<AgentChatAttachment[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [allowWriteActions, setAllowWriteActions] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);
  const [repairStatusText, setRepairStatusText] = useState<string | null>(null);
  const [repairReport, setRepairReport] = useState<AgentSelfRepairReport | null>(null);
  const [backendUrlDraft, setBackendUrlDraft] = useState<string>(() => getSavedApiBaseUrl());
  const [lastFailedTurn, setLastFailedTurn] = useState<{
    agentId: AgentChatId;
    text: string;
    attachments?: AgentChatAttachment[];
    priorHistory: AgentChatMessage[];
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const requestAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestAbortRef.current?.abort();
    };
  }, []);

  const handleCancelSend = () => {
    requestAbortRef.current?.abort();
  };

  useEffect(() => {
    if (isOpen) {
      setSelectedAgentId(initialAgentId);
      setStagedAttachments([]);
      setChatError(null);
      setRepairStatusText(null);
      setRepairReport(null);
      setLastFailedTurn(null);
      setBackendUrlDraft(getSavedApiBaseUrl());
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen, initialAgentId]);

  const stationSnapshots = useMemo(
    () => buildStationSnapshots(deltas, monitorState),
    [deltas, monitorState]
  );

  const stationById = useMemo(() => {
    const map = new Map<string, MonitorStationSnapshot>();
    for (const st of stationSnapshots) {
      map.set(st.id, st);
    }
    return map;
  }, [stationSnapshots]);

  const activeProfile = useMemo(
    () => getAgentChatProfile(selectedAgentId),
    [selectedAgentId]
  );

  const activeStation = activeProfile.stationId
    ? stationById.get(activeProfile.stationId) || null
    : null;

  const activeMessages = threads[selectedAgentId] ?? [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeMessages.length, sending, selectedAgentId]);

  useEffect(() => {
    if (!sending) {
      setElapsedMs(0);
      return undefined;
    }
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Math.round(performance.now() - startedAt));
    }, 100);
    return () => window.clearInterval(timer);
  }, [sending]);

  const appendAttachment = (attachment: AgentChatAttachment) => {
    setStagedAttachments((prev) => {
      if (prev.length >= MAX_CHAT_ATTACHMENTS) {
        setChatError(`You can attach up to ${MAX_CHAT_ATTACHMENTS} photos per message.`);
        return prev;
      }
      return [...prev, attachment];
    });
  };

  const handleFilesSelected = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const availableSlots = MAX_CHAT_ATTACHMENTS - stagedAttachments.length;
    if (availableSlots <= 0) {
      setChatError(`You can attach up to ${MAX_CHAT_ATTACHMENTS} photos per message.`);
      return;
    }

    setChatError(null);
    const prepared: AgentChatAttachment[] = [];
    for (const file of list.slice(0, availableSlots)) {
      try {
        prepared.push(await fileToChatAttachment(file));
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Unable to prepare selected image.');
      }
    }
    if (prepared.length > 0) {
      setStagedAttachments((prev) => [...prev, ...prepared].slice(0, MAX_CHAT_ATTACHMENTS));
    }
    if (list.length > availableSlots) {
      setChatError(`Attached first ${availableSlots} photo(s) (max ${MAX_CHAT_ATTACHMENTS} per turn).`);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void handleFilesSelected(imageFiles);
    }
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    const attachmentsToSend = overrideText ? [] : stagedAttachments;
    if ((!text && attachmentsToSend.length === 0) || sending) return;

    const targetAgent = selectedAgentId;
    const priorHistory = threads[targetAgent] ?? [];
    const userMsg: AgentChatMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
      agentId: targetAgent,
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
    };

    if (!overrideText) {
      setDraft('');
      setStagedAttachments([]);
    }
    setChatError(null);
    setRepairStatusText(null);
    setRepairReport(null);
    setLastFailedTurn(null);
    setThreads((prev) => ({
      ...prev,
      [targetAgent]: [...(prev[targetAgent] ?? []), userMsg],
    }));
    setSending(true);

    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;

    try {
      const { response, repairResult } = await sendAgentChatMessageWithSelfRepair({
        agentId: targetAgent,
        message: text,
        attachments: attachmentsToSend,
        history: priorHistory,
        allowWriteActions,
        model: selectedModel,
        signal: controller.signal,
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
          timing: response.timing,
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
        setLastFailedTurn({
          agentId: targetAgent,
          text,
          attachments: attachmentsToSend,
          priorHistory,
        });
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach agent chat right now.';
      setChatError(message);
      setLastFailedTurn({
        agentId: targetAgent,
        text,
        attachments: attachmentsToSend,
        priorHistory,
      });
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      setRepairStatusText(null);
      setSending(false);
    }
  };

  const handleRetry = async () => {
    if (!lastFailedTurn || sending) return;
    const { agentId: targetAgent, text, attachments, priorHistory } = lastFailedTurn;
    setChatError(null);
    setRepairStatusText(null);
    setRepairReport(null);
    setSending(true);

    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;

    try {
      const { response, repairResult } = await sendAgentChatMessageWithSelfRepair({
        agentId: targetAgent,
        message: text,
        attachments,
        history: priorHistory,
        allowWriteActions,
        model: selectedModel,
        signal: controller.signal,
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
          timing: response.timing,
        };
        setThreads((prev) => ({
          ...prev,
          [targetAgent]: [...(prev[targetAgent] ?? []), replyMsg],
        }));
        setLastFailedTurn(null);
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
      const message =
        err instanceof Error ? err.message : 'Unable to reach agent chat right now.';
      setChatError(message);
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      setRepairStatusText(null);
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleClearThread = () => {
    setThreads((prev) => ({
      ...prev,
      [selectedAgentId]: [],
    }));
    setStagedAttachments([]);
    setChatError(null);
    setRepairStatusText(null);
    setRepairReport(null);
    setLastFailedTurn(null);
  };

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Chat with Operations Agents"
      subtitle="Ask any monitoring agent about live assets, PM schedules, tickets, parts, or delta alerts."
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col md:flex-row gap-4 min-h-[480px] max-h-[70vh]">
        {/* Mobile Agent Selector */}
        <div className="md:hidden">
          <label
            htmlFor="mobile-agent-select"
            className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1"
          >
            Select Agent
          </label>
          <select
            id="mobile-agent-select"
            value={selectedAgentId}
            onChange={(e) => {
              setSelectedAgentId(e.target.value as AgentChatId);
              setStagedAttachments([]);
              setChatError(null);
              setRepairStatusText(null);
              setRepairReport(null);
              setLastFailedTurn(null);
            }}
            className="w-full px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
          >
            {AGENT_CHAT_PROFILES.map((profile) => {
              const st = profile.stationId ? stationById.get(profile.stationId) : null;
              const pending = st?.unacknowledgedCount ?? 0;
              return (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                  {pending > 0 ? ` (${pending} pending)` : ''}
                </option>
              );
            })}
          </select>
        </div>

        {/* Desktop Agent Switcher Sidebar */}
        <aside className="hidden md:flex md:w-64 shrink-0 flex-col gap-1 pr-3 border-r border-stone-200 dark:border-stone-800 overflow-y-auto">
          {AGENT_CHAT_PROFILES.map((profile) => {
            const isSelected = profile.id === selectedAgentId;
            const st = profile.stationId ? stationById.get(profile.stationId) : null;
            const pendingCount = st?.unacknowledgedCount ?? 0;
            const threadCount = threads[profile.id]?.length ?? 0;

            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => {
                  setSelectedAgentId(profile.id);
                  setStagedAttachments([]);
                  setChatError(null);
                  setRepairStatusText(null);
                  setRepairReport(null);
                  setLastFailedTurn(null);
                }}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors flex items-start gap-2.5 ${
                  isSelected
                    ? 'border-orange-400 dark:border-orange-600 bg-orange-50/70 dark:bg-orange-950/30'
                    : 'border-transparent hover:bg-stone-100/80 dark:hover:bg-stone-800/60'
                }`}
              >
                <span
                  className={`mt-0.5 shrink-0 ${
                    isSelected
                      ? 'text-orange-600 dark:text-orange-400'
                      : 'text-stone-500 dark:text-stone-400'
                  }`}
                >
                  {AGENT_ICONS[profile.id]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold truncate ${
                        isSelected
                          ? 'text-stone-900 dark:text-stone-100'
                          : 'text-stone-800 dark:text-stone-200'
                      }`}
                    >
                      {profile.shortName}
                    </span>
                    {pendingCount > 0 && (
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-orange-600 dark:text-orange-400 shrink-0">
                        {pendingCount}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                    {st ? `${st.status} · ${profile.role}` : profile.role}
                  </p>
                  {threadCount > 0 && (
                    <p className="text-[10px] font-mono tabular-nums text-stone-400 dark:text-stone-500 mt-0.5">
                      {threadCount} {threadCount === 1 ? 'message' : 'messages'}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </aside>

        {/* Conversation Area */}
        <section className="flex-1 min-w-0 flex flex-col border border-stone-200 dark:border-stone-800 rounded-xl bg-stone-50/50 dark:bg-stone-950/50 overflow-hidden">
          {/* Active Agent Bar */}
          <div className="px-4 py-3 border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
                {AGENT_ICONS[selectedAgentId]}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                  {activeProfile.name}
                </h3>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                  {activeProfile.role}
                  {activeStation
                    ? ` · ${activeStation.status} (${activeStation.unacknowledgedCount} pending alerts)`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                aria-label="Gemini Model"
                value={selectedModel}
                disabled={sending}
                onChange={(e) => setSelectedModel(e.target.value as AgentModelId)}
                className="px-2 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              >
                {AGENT_MODEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.hint})
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  void handleSend(
                    'Analyze any CMMS data, sync, or monitor errors and repair them automatically.'
                  )
                }
                title="Analyze CMMS PM links, dates, asset sync gaps, and monitor errors and apply automatic repairs."
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:border-orange-400 dark:hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-300 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Self-Repair</span>
              </button>

              <button
                type="button"
                onClick={() => setAllowWriteActions((prev) => !prev)}
                title={
                  allowWriteActions
                    ? 'Agent is authorized to update or delete CMMS records on your behalf. Click to switch to Read-Only.'
                    : 'Agent is in Read-Only mode. Click to authorize CMMS edits.'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  allowWriteActions
                    ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                    : 'border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700'
                }`}
              >
                {allowWriteActions ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : (
                  <ShieldOff className="w-3.5 h-3.5" />
                )}
                <span>{allowWriteActions ? 'Edits Authorized' : 'Read-Only'}</span>
              </button>

              {onOpenModule && activeProfile.moduleTarget && activeProfile.moduleLabel && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenModule(
                      activeProfile.moduleTarget!,
                      activeProfile.moduleSubTab
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{activeProfile.moduleLabel}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}

              {activeMessages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearThread}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {activeMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6">
                <div className="w-10 h-10 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 flex items-center justify-center text-orange-600 dark:text-orange-400 mb-3">
                  {AGENT_ICONS[selectedAgentId]}
                </div>
                <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  Start a conversation with {activeProfile.name}
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-md leading-relaxed">
                  Responses use your live TRISTELLAR CMMS snapshot and recent delta alerts.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2 max-w-xl">
                  {activeProfile.starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSend(prompt)}
                      className="text-left px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:border-orange-400 dark:hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-300 transition-colors disabled:opacity-50"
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
                      className={`flex items-start gap-2.5 ${
                        isUser ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!isUser && (
                        <div className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0 mt-0.5">
                          {AGENT_ICONS[selectedAgentId]}
                        </div>
                      )}
                      <div
                        className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          isUser
                            ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900'
                            : 'bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200'
                        }`}
                      >
                        <div
                          className={`flex items-center justify-between gap-3 text-[11px] mb-1 ${
                            isUser
                              ? 'text-stone-300 dark:text-stone-600'
                              : 'text-stone-500 dark:text-stone-400'
                          }`}
                        >
                          <span className="font-semibold">
                            {isUser ? operatorName || 'Operator' : activeProfile.shortName}
                          </span>
                          <span
                            className="font-mono tabular-nums"
                            title={!isUser ? formatTimingTooltip(msg.timing) : undefined}
                          >
                            {formatMessageTime(msg.timestamp)}
                            {!isUser && msg.timing?.totalMs
                              ? ` · ${formatLatency(msg.timing.totalMs)}`
                              : ''}
                            {!isUser && msg.timing?.modelUsed
                              ? ` · ${msg.timing.modelUsed.replace('gemini-', '')}`
                              : ''}
                          </span>
                        </div>
                        {isUser && msg.attachments && msg.attachments.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-2">
                            {msg.attachments.map((att) => (
                              <div
                                key={att.id}
                                className="rounded-lg overflow-hidden border border-stone-700 dark:border-stone-300 bg-stone-800/40"
                              >
                                {att.previewUrl ? (
                                  <img
                                    src={att.previewUrl}
                                    alt={att.name}
                                    className="max-h-40 max-w-[220px] object-cover block"
                                  />
                                ) : (
                                  <div className="px-2 py-1 text-[11px]">{att.name}</div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        {isUser ? (
                          msg.text ? (
                            <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                          ) : null
                        ) : (
                          renderFormattedChatText(msg.text)
                        )}
                        {!isUser && msg.selfRepair?.repaired && (
                          <div className="mt-2.5 pt-2 border-t border-stone-200/80 dark:border-stone-800">
                            <div className="flex items-start gap-2 rounded-lg bg-amber-50/75 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                              <Wrench className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-semibold">
                                  Auto-Repaired ({msg.selfRepair.errorCategory.replace('_', ' ')})
                                </div>
                                <div className="text-amber-800 dark:text-amber-300">
                                  {msg.selfRepair.diagnosis}
                                </div>
                                <div className="font-medium text-amber-950 dark:text-amber-100">
                                  Fix applied: {msg.selfRepair.fixApplied}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                        {!isUser && msg.actions && msg.actions.length > 0 && (
                          <div className="mt-2.5 pt-2 border-t border-stone-200/80 dark:border-stone-800 space-y-1.5">
                            {msg.actions.map((act, idx) => (
                              <div
                                key={`${act.tool}-${idx}`}
                                className="flex items-start gap-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:text-emerald-200"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                                <div className="min-w-0">
                                  <div className="font-medium">{act.summary}</div>
                                  {act.items && act.items.length > 0 && (
                                    <div className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300 mt-0.5 break-all">
                                      {act.items.join(', ')}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {isUser && (
                        <div className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-stone-600 dark:text-stone-300 shrink-0 mt-0.5">
                          <User className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                  );
                })}
                {sending && (
                  <div className="flex items-start gap-2.5 justify-start">
                    <div className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0 mt-0.5">
                      {AGENT_ICONS[selectedAgentId]}
                    </div>
                    <div className="rounded-xl px-3.5 py-2.5 text-xs bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 flex items-center gap-2">
                      {repairStatusText ? (
                        <>
                          <Wrench className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>{repairStatusText}</span>
                        </>
                      ) : (
                        <span>Checking live CMMS snapshot and composing reply...</span>
                      )}
                      {elapsedMs > 0 && (
                        <span className="font-mono tabular-nums text-[11px] text-stone-400 dark:text-stone-500">
                          {(elapsedMs / 1000).toFixed(1)}s
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleCancelSend}
                        className="px-2 py-0.5 rounded border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-[10px] font-medium text-stone-700 dark:text-stone-200 transition-colors"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Error & Self-Repair Analysis Banner */}
          {chatError && (
            <div className="mx-4 mb-2 px-3 py-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span className="break-words font-medium">{chatError}</span>
                </div>
                {lastFailedTurn?.agentId === selectedAgentId && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void handleRetry()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-stone-900 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${sending ? 'animate-spin' : ''}`} />
                    <span>Run Self-Repair & Retry</span>
                  </button>
                )}
              </div>

              {repairReport && (
                <div className="pt-2 border-t border-rose-200/80 dark:border-rose-800/80 text-[11px] space-y-1 text-rose-900 dark:text-rose-200">
                  <div>
                    <span className="font-semibold">Error Analysis:</span> {repairReport.diagnosis}
                  </div>
                  <div>
                    <span className="font-semibold">Recommended Fix:</span> {repairReport.fixApplied}
                  </div>
                  {repairReport.checksRun.length > 0 && (
                    <div className="text-[10px] text-rose-700 dark:text-rose-300 font-mono">
                      Checks run: {repairReport.checksRun.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {(repairReport?.errorCategory === 'routing' ||
                repairReport?.errorCategory === 'configuration' ||
                chatError.toLowerCase().includes('static host') ||
                chatError.toLowerCase().includes('hosted server url')) && (
                <div className="pt-2 border-t border-rose-200/80 dark:border-rose-800/80 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="url"
                    value={backendUrlDraft}
                    onChange={(e) => setBackendUrlDraft(e.target.value)}
                    disabled={sending}
                    placeholder="Hosted Backend Server URL (e.g. https://your-server.run.app)"
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] rounded-md border border-rose-200 dark:border-rose-800 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={sending || !backendUrlDraft.trim()}
                      onClick={() => {
                        const saved = saveApiBaseUrl(backendUrlDraft);
                        setBackendUrlDraft(saved);
                        if (lastFailedTurn?.agentId === selectedAgentId) {
                          void handleRetry();
                        } else {
                          setChatError(null);
                          setRepairReport(null);
                        }
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      Save & Retry
                    </button>
                    {getSavedApiBaseUrl() && (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => {
                          saveApiBaseUrl('');
                          setBackendUrlDraft('');
                        }}
                        className="px-2 py-1.5 text-[11px] font-medium rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-stone-900 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors whitespace-nowrap"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="p-3 border-t border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 space-y-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />

            {stagedAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {stagedAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 overflow-hidden flex items-center gap-2 pr-7"
                  >
                    {att.previewUrl && (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-10 h-10 object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0 py-1">
                      <div className="text-[11px] font-medium text-stone-800 dark:text-stone-200 max-w-[120px] truncate">
                        {att.name}
                      </div>
                      {att.sizeBytes ? (
                        <div className="text-[10px] font-mono text-stone-500 dark:text-stone-400">
                          {formatAttachmentSize(att.sizeBytes)}
                        </div>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setStagedAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      title="Remove photo"
                      aria-label={`Remove ${att.name}`}
                      className="absolute top-1 right-1 p-0.5 rounded bg-stone-200/80 dark:bg-stone-700 text-stone-600 dark:text-stone-200 hover:bg-rose-600 hover:text-white transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={sending || stagedAttachments.length >= MAX_CHAT_ATTACHMENTS}
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload photo from device"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:border-orange-400 dark:hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-300 disabled:opacity-45 transition-colors"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                  <span>Upload Photo</span>
                </button>
                <button
                  type="button"
                  disabled={sending || stagedAttachments.length >= MAX_CHAT_ATTACHMENTS}
                  onClick={() => setCameraOpen(true)}
                  title="Capture photo with camera"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:border-orange-400 dark:hover:border-orange-600 hover:text-orange-700 dark:hover:text-orange-300 disabled:opacity-45 transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                  <span>Capture Photo</span>
                </button>
              </div>
              {stagedAttachments.length > 0 && (
                <span className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
                  {stagedAttachments.length}/{MAX_CHAT_ATTACHMENTS} photos
                </span>
              )}
            </div>

            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={handleKeyDown}
                disabled={sending}
                placeholder={`Message ${activeProfile.name} or attach a photo... (Enter to send)`}
                className="flex-1 resize-none px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-500/40 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || (!draft.trim() && stagedAttachments.length === 0)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'Sending...' : 'Send'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </Modal>

    <CameraCaptureModal
      isOpen={cameraOpen}
      onClose={() => setCameraOpen(false)}
      onCapture={appendAttachment}
    />
    </>
  );
};
