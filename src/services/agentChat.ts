import type {
  ActiveModule,
  AgentChatAttachment,
  AgentChatId,
  AgentChatMessage,
  AgentChatResponse,
} from '../types/cmms';
import {
  getApiCandidateUrls,
  getSavedApiBaseUrl,
  isKnownStaticHost,
} from './apiOrigin';
import {
  runAgentSelfRepair,
  type SelfRepairResult,
} from './agentSelfRepair';
import { getSupabaseClient } from './supabaseClient';

export interface AgentChatProfile {
  id: AgentChatId;
  name: string;
  shortName: string;
  role: string;
  stationId?: string;
  moduleTarget?: ActiveModule;
  moduleSubTab?: string;
  moduleLabel?: string;
  starterPrompts: string[];
}

export const AGENT_CHAT_PROFILES: AgentChatProfile[] = [
  {
    id: 'all',
    name: 'CMMS Ops Coordinator',
    shortName: 'All Agents',
    role: 'Cross-Station Operations Lead',
    starterPrompts: [
      'Give me a morning briefing across assets, PM, helpdesk, and urgent parts.',
      'What needs immediate attention right now?',
      'Which branch has the most issues or pending tasks?',
    ],
  },
  {
    id: 'assets-fleet',
    name: 'Asset & Fleet Agent',
    shortName: 'Asset & Fleet',
    role: 'Hardware Registry & Status',
    stationId: 'assets-fleet',
    moduleTarget: 'assets',
    moduleLabel: 'Open Asset Registry',
    starterPrompts: [
      'Which assets are currently DOWN, DEGRADED, or in MAINTENANCE?',
      'Summarize asset counts by branch location.',
      'Which branch needs hardware replacement priority?',
    ],
  },
  {
    id: 'preventive-maint',
    name: 'Preventive Maint. Agent',
    shortName: 'Preventive Maint.',
    role: 'Quarterly PM & Audits',
    stationId: 'preventive-maint',
    moduleTarget: 'maintenance',
    moduleLabel: 'Open Preventive Maint.',
    starterPrompts: [
      'How many PM tasks are Pending vs Done?',
      'List the next pending PM work orders and their technicians.',
      'Which quarter has the biggest PM backlog?',
    ],
  },
  {
    id: 'helpdesk-triage',
    name: 'Helpdesk Triage Agent',
    shortName: 'Helpdesk Triage',
    role: 'Branch Tickets & SLA',
    stationId: 'helpdesk-triage',
    moduleTarget: 'helpdesk',
    moduleLabel: 'Open Helpdesk',
    starterPrompts: [
      'What are the most frequent helpdesk ticket categories?',
      'Summarize recent branch tickets and who attended them.',
      'Are there recurring issues we can reduce permanently?',
    ],
  },
  {
    id: 'parts-disposal',
    name: 'Parts & Disposal Agent',
    shortName: 'Parts & Disposal',
    role: 'Urgent Spares & Turnovers',
    stationId: 'parts-disposal',
    moduleTarget: 'parts',
    moduleLabel: 'Open Parts & Disposal',
    starterPrompts: [
      'Which spare parts are urgent or out of stock?',
      'List items marked for disposal or turnover.',
      'What should we reorder first this week?',
    ],
  },
  {
    id: 'wifi-portal',
    name: 'Wi-Fi Portal Agent',
    shortName: 'Wi-Fi Portal',
    role: 'Ruijie Vouchers & Devices',
    stationId: 'wifi-portal',
    moduleTarget: 'comms',
    moduleSubTab: 'wifi',
    moduleLabel: 'Open Wi-Fi Vouchers',
    starterPrompts: [
      'How many Wi-Fi vouchers are Available vs Used?',
      'Summarize recent Ruijie portal check-ins.',
      'Do we have enough voucher stock across device types?',
    ],
  },
  {
    id: 'comms-handover',
    name: 'Comms & Handover Agent',
    shortName: 'Comms & Handover',
    role: 'IT Notes, Chat & Directory',
    stationId: 'comms-handover',
    moduleTarget: 'team',
    moduleLabel: 'Open Team & Notes',
    starterPrompts: [
      'Summarize recent IT handover notes and team chat updates.',
      'Are there any pinned incidents or runbooks?',
      'How many AnyDesk, CCTV, and radio endpoints are tracked?',
    ],
  },
];

export type AgentModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'gemini-2.5-flash';

export const AGENT_MODEL_OPTIONS: Array<{
  id: AgentModelId;
  label: string;
  hint: string;
}> = [
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', hint: 'Fast' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', hint: 'Reasoning' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', hint: 'Standard' },
];

export function getAgentChatProfile(agentId: AgentChatId): AgentChatProfile {
  return (
    AGENT_CHAT_PROFILES.find((profile) => profile.id === agentId) ||
    AGENT_CHAT_PROFILES[0]
  );
}

class EdgeFunctionApplicationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EdgeFunctionApplicationError';
  }
}

async function extractEdgeFunctionErrorMessage(err: unknown): Promise<{
  message: string;
  hasStructuredPayload: boolean;
}> {
  if (err && typeof err === 'object') {
    const errObj = err as { message?: string; context?: Response };
    if (errObj.context && typeof errObj.context.json === 'function') {
      try {
        const body = (await errObj.context.clone().json()) as {
          error?: string;
          message?: string;
        };
        if (body?.error) return { message: body.error, hasStructuredPayload: true };
        if (body?.message) return { message: body.message, hasStructuredPayload: true };
      } catch {
        // ignore JSON parse issues on non-JSON error responses
      }
    }
    if (errObj.message) return { message: errObj.message, hasStructuredPayload: false };
  }
  return {
    message:
      err instanceof Error ? err.message : 'Unable to reach agent-chat Edge Function.',
    hasStructuredPayload: false,
  };
}

async function invokeAgentChatEdgeFunction(params: {
  agentId: AgentChatId;
  message: string;
  compactHistory: { role: 'user' | 'model'; text: string }[];
  allowWriteActions: boolean;
  model?: AgentModelId;
  attachments?: Array<{ name: string; mimeType: string; dataBase64: string }>;
}): Promise<AgentChatResponse> {
  const edgeStartedAt = performance.now();
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke('agent-chat', {
    body: {
      agentId: params.agentId,
      agent: params.agentId,
      message: params.message,
      history: params.compactHistory,
      allowWriteActions: params.allowWriteActions,
      model: params.model,
      ...(params.attachments && params.attachments.length > 0
        ? { attachments: params.attachments }
        : {}),
    },
  });

  if (error) {
    const detail = await extractEdgeFunctionErrorMessage(error);
    if (detail.hasStructuredPayload) {
      throw new EdgeFunctionApplicationError(detail.message);
    }
    throw new Error(detail.message);
  }

  const payload = (data && typeof data === 'object' ? data : {}) as Partial<AgentChatResponse> & {
    error?: string;
  };
  if (payload.error) {
    throw new EdgeFunctionApplicationError(payload.error);
  }

  const botReply = typeof payload.reply === 'string' ? payload.reply : '';
  if (!botReply.trim()) {
    throw new EdgeFunctionApplicationError('The agent returned an empty response. Please try again.');
  }

  const clientTotalMs = Math.max(1, Math.round(performance.now() - edgeStartedAt));
  return {
    ok: payload.ok ?? true,
    agentId: payload.agentId || params.agentId,
    agentName: payload.agentName || getAgentChatProfile(params.agentId).name,
    reply: botReply,
    answeredAt: payload.answeredAt || new Date().toISOString(),
    actions: Array.isArray(payload.actions) ? payload.actions : [],
    authorized: payload.authorized ?? params.allowWriteActions,
    selfRepair: payload.selfRepair,
    timing: {
      ...(payload.timing || {}),
      totalMs: clientTotalMs,
      serverTotalMs: payload.timing?.totalMs,
      transport: 'edge',
    },
  };
}

export async function sendAgentChatMessage(params: {
  agentId: AgentChatId;
  message: string;
  history: AgentChatMessage[];
  allowWriteActions?: boolean;
  compactHistoryLimit?: number;
  model?: AgentModelId;
  attachments?: AgentChatAttachment[];
}): Promise<AgentChatResponse> {
  const startedAt = performance.now();
  const supabase = getSupabaseClient();
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Sign in with a Supabase operator session to chat with agents.');
  }

  const historyLimit = Math.max(0, params.compactHistoryLimit ?? 12);
  const compactHistory = params.history
    .filter((m) => !m.error && (m.text.trim().length > 0 || (m.attachments?.length ?? 0) > 0))
    .slice(-historyLimit)
    .map((m) => ({
      role: m.role,
      text:
        m.text.trim() ||
        `[Attached ${m.attachments?.length || 1} photo(s)]`,
    }));
  const wireAttachments = (params.attachments ?? [])
    .slice(0, 3)
    .filter((att) => Boolean(att.dataBase64 && att.mimeType))
    .map((att) => ({
      name: att.name,
      mimeType: att.mimeType,
      dataBase64: att.dataBase64,
    }));
  const allowWriteActions = params.allowWriteActions ?? true;
  const hasSavedServerOrigin = Boolean(getSavedApiBaseUrl());

  // On static hosts (e.g., GitHub Pages) without a custom server override, call Supabase Edge Function directly
  if (isKnownStaticHost() && !hasSavedServerOrigin) {
    try {
      return await invokeAgentChatEdgeFunction({
        agentId: params.agentId,
        message: params.message,
        compactHistory,
        allowWriteActions,
        model: params.model,
        attachments: wireAttachments,
      });
    } catch (edgeErr) {
      if (edgeErr instanceof EdgeFunctionApplicationError) {
        throw edgeErr;
      }
      const edgeMsg =
        edgeErr instanceof Error
          ? edgeErr.message
          : 'Supabase Edge Function "agent-chat" is unavailable.';
      throw new Error(
        `${edgeMsg} Deploy the "agent-chat" Supabase Edge Function (with GEMINI_API_KEY secret) or enter a Hosted Backend Server URL below.`
      );
    }
  }

  const candidates = getApiCandidateUrls('/api/agent/chat');

  let res: Response | null = null;
  for (const endpoint of candidates) {
    try {
      const attempt = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          agentId: params.agentId,
          message: params.message,
          history: compactHistory,
          allowWriteActions,
          model: params.model,
          ...(wireAttachments.length > 0 ? { attachments: wireAttachments } : {}),
        }),
      });
      const ct = attempt.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        res = attempt;
        break;
      }
      res = attempt;
    } catch {
      // Network error; try next endpoint candidate
    }
  }

  const contentType = res?.headers.get('content-type') || '';
  if (!res || !contentType.includes('application/json')) {
    // Fall back to Supabase Edge Function "agent-chat" when /api/agent/chat is unavailable
    try {
      return await invokeAgentChatEdgeFunction({
        agentId: params.agentId,
        message: params.message,
        compactHistory,
        allowWriteActions,
        model: params.model,
        attachments: wireAttachments,
      });
    } catch (edgeErr) {
      if (edgeErr instanceof EdgeFunctionApplicationError) {
        throw edgeErr;
      }
      if (res && res.status >= 500) {
        throw new Error(
          `Agent chat server returned HTTP ${res.status}. Please retry in a moment.`
        );
      }
      const edgeMsg =
        edgeErr instanceof Error ? edgeErr.message : 'Edge Function unreachable.';
      throw new Error(
        `Agent chat endpoint (/api/agent/chat) is unavailable on this static host and Supabase Edge Function "agent-chat" failed (${edgeMsg}). Open the hosted server URL, deploy the "agent-chat" Edge Function, or enter your Hosted Backend Server URL below.`
      );
    }
  }

  const payload = (await res.json()) as AgentChatResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Agent chat failed (${res.status}).`);
  }
  const clientTotalMs = Math.max(1, Math.round(performance.now() - startedAt));
  return {
    ...payload,
    timing: {
      ...(payload.timing || {}),
      totalMs: clientTotalMs,
      serverTotalMs: payload.timing?.totalMs,
      transport: payload.timing?.transport || 'express',
    },
  };
}

export async function sendAgentChatMessageWithSelfRepair(params: {
  agentId: AgentChatId;
  message: string;
  history: AgentChatMessage[];
  allowWriteActions?: boolean;
  model?: AgentModelId;
  attachments?: AgentChatAttachment[];
  onRepairProgress?: (statusText: string) => void;
}): Promise<{ response?: AgentChatResponse; repairResult?: SelfRepairResult }> {
  const overallStartedAt = performance.now();
  try {
    const response = await sendAgentChatMessage(params);
    return { response };
  } catch (err) {
    const rawError =
      err instanceof Error ? err.message : 'Unable to reach agent chat right now.';
    const repairResult = await runAgentSelfRepair({
      rawError,
      currentModel: params.model,
      onProgress: params.onRepairProgress,
      retryOperation: (opts) =>
        sendAgentChatMessage({
          ...params,
          model: opts?.overrideModel ?? params.model,
          compactHistoryLimit: opts?.compactHistoryLimit,
        }),
    });
    if (repairResult.repaired && repairResult.response) {
      const totalWithRepairMs = Math.max(1, Math.round(performance.now() - overallStartedAt));
      return {
        response: {
          ...repairResult.response,
          timing: {
            ...(repairResult.response.timing || {}),
            totalMs: totalWithRepairMs,
          },
        },
        repairResult,
      };
    }
    return { repairResult };
  }
}
