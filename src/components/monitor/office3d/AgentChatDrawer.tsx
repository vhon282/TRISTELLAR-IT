import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BellRing,
  Bot,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Headset,
  ImagePlus,
  MessageSquareText,
  PackageSearch,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  ShieldOff,
  Star,
  Trash2,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { MASCOT_PHOTO_URL, MASCOT_VIDEO_URL } from './mascotDisplay';
import {
  AGENT_MODEL_OPTIONS,
  type AgentModelId,
  getAgentChatProfile,
  sendAgentChatMessageWithSelfRepair,
} from '../../../services/agentChat';
import {
  MAX_CHAT_ATTACHMENTS,
  fileToChatAttachment,
  formatAttachmentSize,
} from '../../../utils/chatImages';
import { CameraCaptureModal } from '../../modals/CameraCaptureModal';
import type {
  ActiveModule,
  AgentChatAttachment,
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
  autoSendRequest?: { id: number; agentId: AgentChatId; prompt: string } | null;
  onClose: () => void;
  onSelectAgent?: (agentId: AgentChatId) => void;
  onOpenTriageModal?: (stationId: string) => void;
  onOpenModule?: (module: ActiveModule, subTab?: string) => void;
  onDataMutated?: () => Promise<void> | void;
  onTypingStateChange?: (agentId: string, isTyping: boolean) => void;
  onReplyCompleted?: (agentId: string) => void;
  onWaveMascot?: () => void;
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
  autoSendRequest = null,
  onClose,
  onOpenTriageModal,
  onOpenModule,
  onDataMutated,
  onTypingStateChange,
  onReplyCompleted,
  onWaveMascot,
}) => {
  const [selectedModel, setSelectedModel] = useState<AgentModelId>('gemini-3.5-flash-lite');
  const [allowWriteActions, setAllowWriteActions] = useState(true);
  const [threads, setThreads] = useState<Partial<Record<AgentChatId, AgentChatMessage[]>>>({});
  const [draft, setDraft] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<AgentChatAttachment[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [mascotWaving, setMascotWaving] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [chatError, setChatError] = useState<string | null>(null);
  const [repairStatusText, setRepairStatusText] = useState<string | null>(null);
  const [repairReport, setRepairReport] = useState<AgentSelfRepairReport | null>(null);
  const [lastFailedTurn, setLastFailedTurn] = useState<{
    agentId: AgentChatId;
    text: string;
    attachments: AgentChatAttachment[];
    priorHistory: AgentChatMessage[];
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mascotVideoRef = useRef<HTMLVideoElement | null>(null);
  const mascotWaveTimerRef = useRef<number | null>(null);
  const lastHandledAutoIdRef = useRef<number>(0);
  const requestAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      requestAbortRef.current?.abort();
    };
  }, []);

  const handleCancelSend = () => {
    requestAbortRef.current?.abort();
  };

  const triggerMascotWave = (durationMs = 4500, notifyOffice = false) => {
    setMascotWaving(true);
    if (mascotWaveTimerRef.current) {
      window.clearTimeout(mascotWaveTimerRef.current);
    }
    mascotWaveTimerRef.current = window.setTimeout(() => {
      setMascotWaving(false);
      mascotWaveTimerRef.current = null;
    }, durationMs);
    const vid = mascotVideoRef.current;
    if (vid) {
      try {
        vid.currentTime = 0;
        void vid.play().catch(() => undefined);
      } catch {
        // Ignore playback error
      }
    }
    if (notifyOffice) {
      onWaveMascot?.();
    }
  };

  useEffect(() => {
    return () => {
      if (mascotWaveTimerRef.current) {
        window.clearTimeout(mascotWaveTimerRef.current);
      }
    };
  }, []);

  const mascotAnimated = sending || mascotWaving;

  const activeProfile = useMemo(() => getAgentChatProfile(agentId), [agentId]);
  const activeMessages = threads[agentId] ?? [];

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

  useEffect(() => {
    setStagedAttachments([]);
  }, [agentId]);

  useEffect(() => {
    if (isOpen) {
      setChatError(null);
      setRepairStatusText(null);
      setRepairReport(null);
      setLastFailedTurn(null);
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

    const targetAgent = agentId;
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
    onTypingStateChange?.(targetAgent, true);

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
        onReplyCompleted?.(targetAgent);
        triggerMascotWave(3600);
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
      setChatError(
        err instanceof Error ? err.message : 'Unable to reach agent chat right now.'
      );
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
      onTypingStateChange?.(targetAgent, false);
    }
  };

  const handleRetry = async () => {
    if (!lastFailedTurn || sending) return;
    const { agentId: targetAgent, text, attachments, priorHistory } = lastFailedTurn;
    setChatError(null);
    setRepairStatusText(null);
    setRepairReport(null);
    setSending(true);
    onTypingStateChange?.(targetAgent, true);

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
        onReplyCompleted?.(targetAgent);
        triggerMascotWave(3600);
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
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      setRepairStatusText(null);
      setSending(false);
      onTypingStateChange?.(targetAgent, false);
    }
  };

  useEffect(() => {
    if (!isOpen || !autoSendRequest) return;
    if (autoSendRequest.id <= lastHandledAutoIdRef.current) return;
    if (autoSendRequest.agentId !== agentId) return;
    if (sending) return;
    lastHandledAutoIdRef.current = autoSendRequest.id;
    void handleSend(autoSendRequest.prompt);
  }, [isOpen, autoSendRequest, agentId, sending]);

  return (
    <>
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

      {/* Tristellar Office Mascot Companion Stage */}
      <button
        type="button"
        onClick={() => triggerMascotWave(4500, true)}
        title="Click to greet & wave the Tristellar Mascot in the 3D AI Office"
        className={`mx-3.5 mt-2.5 px-2.5 py-2 rounded-xl border flex items-center gap-3 text-left transition-colors shrink-0 ${
          mascotAnimated
            ? 'bg-amber-950/35 border-amber-400/75 shadow-[0_0_20px_rgba(251,191,36,0.16)]'
            : 'bg-slate-900/85 border-slate-800 hover:border-amber-500/60'
        }`}
      >
        <div className="relative w-16 h-12 rounded-lg overflow-hidden bg-[#d8d3cb] border border-slate-700/80 shrink-0">
          <img
            src={MASCOT_PHOTO_URL}
            alt="Tristellar AI Office Mascot"
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
              mascotAnimated ? 'opacity-0' : 'opacity-100'
            }`}
          />
          <video
            ref={mascotVideoRef}
            src={MASCOT_VIDEO_URL}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
              mascotAnimated ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
            <span className="text-[11px] font-semibold text-white truncate">
              Tristellar Office Mascot
            </span>
          </div>
          <p className="text-[10px] text-slate-400 truncate mt-0.5">
            {sending
              ? `Assisting ${activeProfile.shortName} with live ops...`
              : mascotWaving
              ? 'Waving live inside the 3D AI Office!'
              : `IT Ops companion · Click to wave with ${activeProfile.shortName}`}
          </p>
        </div>
        <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-[10px] font-mono font-semibold text-amber-300 shrink-0">
          Wave
        </span>
      </button>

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
                      <span
                        className="font-mono tabular-nums"
                        title={!isUser ? formatTimingTooltip(msg.timing) : undefined}
                      >
                        {formatMessageTime(msg.timestamp)}
                        {!isUser && msg.timing?.totalMs ? ` · ${formatLatency(msg.timing.totalMs)}` : ''}
                        {!isUser && msg.timing?.modelUsed
                          ? ` · ${msg.timing.modelUsed.replace('gemini-', '')}`
                          : ''}
                      </span>
                    </div>
                    {isUser && msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap gap-1.5">
                        {msg.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="rounded-lg overflow-hidden border border-cyan-400/50 bg-slate-950/50"
                          >
                            {att.previewUrl ? (
                              <img
                                src={att.previewUrl}
                                alt={att.name}
                                className="max-h-36 max-w-[200px] object-cover block"
                              />
                            ) : (
                              <div className="px-2 py-1 text-[10px] text-cyan-100">
                                {att.name}
                              </div>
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
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-slate-900 text-xs text-slate-300">
                <div className="flex items-center gap-2 min-w-0">
                  <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />
                  <span className="truncate">
                    {repairStatusText || `${activeProfile.shortName} is thinking...`}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {elapsedMs > 0 && (
                    <span className="font-mono tabular-nums text-[11px] text-slate-400">
                      {(elapsedMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleCancelSend}
                    className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[10px] font-medium text-slate-200 transition-colors"
                  >
                    Stop
                  </button>
                </div>
              </div>
            )}

            {chatError && (
              <div className="rounded-lg border border-rose-800 bg-rose-950/70 px-3 py-2 text-[11px] text-rose-200 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1 min-w-0">
                    <div>{chatError}</div>
                    {repairReport?.fixApplied && (
                      <div className="text-rose-300">Repair: {repairReport.fixApplied}</div>
                    )}
                  </div>
                </div>
                {lastFailedTurn?.agentId === agentId && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void handleRetry()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold rounded border border-rose-700 bg-rose-900/60 text-rose-100 hover:bg-rose-800/70 disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${sending ? 'animate-spin' : ''}`} />
                    <span>Retry</span>
                  </button>
                )}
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
        className="p-3 border-t border-slate-800 bg-[#0f172a] space-y-2 shrink-0"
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
                className="relative group rounded-lg border border-slate-700 bg-slate-900 overflow-hidden flex items-center gap-1.5 pr-6"
              >
                {att.previewUrl && (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="w-10 h-10 object-cover shrink-0"
                  />
                )}
                <div className="min-w-0 py-1">
                  <div className="text-[10px] font-medium text-slate-200 max-w-[90px] truncate">
                    {att.name}
                  </div>
                  {att.sizeBytes ? (
                    <div className="text-[9px] font-mono text-slate-400">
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
                  className="absolute top-1 right-1 p-0.5 rounded bg-slate-800/90 text-slate-300 hover:text-white hover:bg-rose-600 transition-colors"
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
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 disabled:opacity-45 text-[11px] font-medium transition-colors"
            >
              <ImagePlus className="w-3.5 h-3.5 text-cyan-400" />
              <span>Upload Photo</span>
            </button>
            <button
              type="button"
              disabled={sending || stagedAttachments.length >= MAX_CHAT_ATTACHMENTS}
              onClick={() => setCameraOpen(true)}
              title="Capture photo with camera"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-200 disabled:opacity-45 text-[11px] font-medium transition-colors"
            >
              <Camera className="w-3.5 h-3.5 text-cyan-400" />
              <span>Capture</span>
            </button>
          </div>
          {stagedAttachments.length > 0 && (
            <span className="text-[10px] font-mono text-slate-400">
              {stagedAttachments.length}/{MAX_CHAT_ATTACHMENTS} photos
            </span>
          )}
        </div>

        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={draft}
            disabled={sending}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={`Ask ${activeProfile.shortName}, attach a photo, or issue a command...`}
            className="flex-1 resize-none rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || (!draft.trim() && stagedAttachments.length === 0)}
            className="h-[52px] px-3.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </div>
      </form>
    </aside>

    <CameraCaptureModal
      isOpen={cameraOpen}
      onClose={() => setCameraOpen(false)}
      onCapture={appendAttachment}
    />
    </>
  );
};
