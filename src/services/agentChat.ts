import type {
  ActiveModule,
  AgentChatId,
  AgentChatMessage,
  AgentChatResponse,
} from '../types/cmms';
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
  {
    id: 'research-agent',
    name: 'Improvement Research Agent',
    shortName: 'AI Research',
    role: 'Reliability & Upgrade Advisor',
    starterPrompts: [
      'What are the top high-impact improvement proposals right now?',
      'How can we cut recurring helpdesk downtime at our branches?',
      'Suggest one practical workflow upgrade based on our current metrics.',
    ],
  },
];

export function getAgentChatProfile(agentId: AgentChatId): AgentChatProfile {
  return (
    AGENT_CHAT_PROFILES.find((profile) => profile.id === agentId) ||
    AGENT_CHAT_PROFILES[0]
  );
}

export async function sendAgentChatMessage(params: {
  agentId: AgentChatId;
  message: string;
  history: AgentChatMessage[];
  allowWriteActions?: boolean;
}): Promise<AgentChatResponse> {
  const supabase = getSupabaseClient();
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Sign in with a Supabase operator session to chat with agents.');
  }

  const baseEndpoint = `${import.meta.env.BASE_URL || '/'}api/agent/chat`.replace(
    /\/{2,}/g,
    '/'
  );
  const candidates =
    baseEndpoint === '/api/agent/chat'
      ? ['/api/agent/chat']
      : [baseEndpoint, '/api/agent/chat'];

  const compactHistory = params.history
    .filter((m) => !m.error && m.text.trim().length > 0)
    .slice(-12)
    .map((m) => ({ role: m.role, text: m.text }));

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
          allowWriteActions: params.allowWriteActions ?? true,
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
    if (res && res.status >= 500) {
      throw new Error(
        `Agent chat server returned HTTP ${res.status}. Please retry in a moment.`
      );
    }
    throw new Error(
      'Agent chat endpoint (/api/agent/chat) is unavailable on this static host. Open this app from the hosted server URL to chat with the AI agents.'
    );
  }

  const payload = (await res.json()) as AgentChatResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Agent chat failed (${res.status}).`);
  }
  return payload;
}
