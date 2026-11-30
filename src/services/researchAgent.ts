import type {
  ImprovementProposal,
  MonitorState,
  ResearchPriority,
  ResearchRunResponse,
  ResearchSource,
  ResearchStatus,
} from '../types/cmms';
import { getSupabaseClient } from './supabaseClient';

export const RESEARCH_FOCUS_AREAS = [
  'All Areas',
  'Helpdesk & SLA Reduction',
  'Fleet & Preventive Maintenance',
  'Ruijie Wi-Fi & Network Reliability',
  'CMMS Architecture & Automation',
] as const;

const AUTO_RESEARCH_PREF_KEY = 'tristellar_ai_research_auto_v1';

function normalizePriority(raw: unknown): ResearchPriority {
  const s = String(raw || '').toLowerCase();
  if (s === 'high' || s === 'low') return s;
  return 'medium';
}

function normalizeStatus(raw: unknown): ResearchStatus {
  const s = String(raw || '').toLowerCase();
  if (s === 'planned' || s === 'implemented' || s === 'dismissed') return s;
  return 'new';
}

function mapRowToProposal(row: Record<string, unknown>): ImprovementProposal {
  const steps = Array.isArray(row.implementation_steps)
    ? row.implementation_steps.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const sources: ResearchSource[] = Array.isArray(row.sources)
    ? row.sources
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => ({
          title: String(s.title || s.uri || '').trim(),
          uri: String(s.uri || '').trim(),
        }))
        .filter((s) => /^https?:\/\//i.test(s.uri))
    : [];

  return {
    id: String(row.id || ''),
    focusArea: String(row.focus_area || 'All Areas'),
    category: String(row.category || 'Operations'),
    priority: normalizePriority(row.priority),
    title: String(row.title || 'CMMS Improvement Proposal'),
    problemObserved: String(row.problem_observed || ''),
    recommendation: String(row.recommendation || ''),
    expectedImpact: String(row.expected_impact || ''),
    implementationSteps: steps,
    sources,
    status: normalizeStatus(row.status),
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : undefined,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : undefined,
    createdAt: row.created_at ? String(row.created_at) : new Date().toISOString(),
    updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
  };
}

function mapRowToResearchState(row: Record<string, unknown>): MonitorState {
  return {
    id: String(row.id || 'research_agent'),
    lastCheckedAt: row.last_checked_at
      ? String(row.last_checked_at)
      : new Date().toISOString(),
    lastSyncStatus: String(row.last_sync_status || 'idle'),
    lastDeltaCount: Number(row.last_delta_count ?? 0),
    lastError: row.last_error ? String(row.last_error) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
  };
}

export function loadAutoResearchPreference(): {
  enabled: boolean;
  intervalMinutes: number;
} {
  try {
    const raw = window.localStorage.getItem(AUTO_RESEARCH_PREF_KEY);
    if (!raw) return { enabled: true, intervalMinutes: 30 };
    const parsed = JSON.parse(raw) as { enabled?: boolean; intervalMinutes?: number };
    const mins = Number(parsed.intervalMinutes);
    return {
      enabled: parsed.enabled !== false,
      intervalMinutes: mins === 15 || mins === 30 || mins === 60 ? mins : 30,
    };
  } catch {
    return { enabled: true, intervalMinutes: 30 };
  }
}

export function saveAutoResearchPreference(pref: {
  enabled: boolean;
  intervalMinutes: number;
}): void {
  try {
    window.localStorage.setItem(AUTO_RESEARCH_PREF_KEY, JSON.stringify(pref));
  } catch {
    // ignore storage errors
  }
}

export function mergeImprovementProposals(
  existing: ImprovementProposal[],
  incoming: ImprovementProposal[]
): ImprovementProposal[] {
  const byId = new Map<string, ImprovementProposal>();
  for (const item of existing) {
    if (item?.id) byId.set(item.id, item);
  }
  for (const item of incoming) {
    if (item?.id) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function fetchImprovementProposals(
  limit = 50
): Promise<ImprovementProposal[]> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('improvement_research')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];
    return data
      .map((row) => mapRowToProposal(row as Record<string, unknown>))
      .filter((p) => Boolean(p.id && p.title));
  } catch {
    return [];
  }
}

export async function fetchResearchAgentState(): Promise<MonitorState | null> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('monitor_state')
      .select('*')
      .eq('id', 'research_agent')
      .maybeSingle();

    if (error || !data) return null;
    return mapRowToResearchState(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

export function subscribeImprovementResearch(handlers: {
  onInsert: (proposal: ImprovementProposal) => void;
  onUpdate: (proposal: ImprovementProposal) => void;
  onStateChange?: (state: MonitorState) => void;
}): () => void {
  try {
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel('tristellar-improvement-research')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'improvement_research' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || !row.id) return;
          handlers.onInsert(mapRowToProposal(row));
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'improvement_research' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || !row.id) return;
          handlers.onUpdate(mapRowToProposal(row));
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'monitor_state' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || row.id !== 'research_agent' || !handlers.onStateChange) return;
          handlers.onStateChange(mapRowToResearchState(row));
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel).catch(() => undefined);
    };
  } catch {
    return () => undefined;
  }
}

export async function updateProposalStatus(
  id: string,
  status: ResearchStatus,
  operatorName: string
): Promise<ImprovementProposal | null> {
  const supabase = getSupabaseClient();
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('improvement_research')
    .update({
      status,
      reviewed_by: operatorName || 'IT Operator',
      reviewed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to update improvement proposal status.');
  }
  return mapRowToProposal(data as Record<string, unknown>);
}

export async function runResearchAgentCycle(params: {
  focusArea: string;
  customTopic?: string;
}): Promise<ResearchRunResponse> {
  const supabase = getSupabaseClient();
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Sign in with a Supabase operator session to run AI Research.');
  }

  const baseEndpoint = `${import.meta.env.BASE_URL || '/'}api/research/run`.replace(
    /\/{2,}/g,
    '/'
  );
  const candidates =
    baseEndpoint === '/api/research/run'
      ? ['/api/research/run']
      : [baseEndpoint, '/api/research/run'];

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
          focusArea: params.focusArea,
          customTopic: params.customTopic || '',
        }),
      });
      const ct = attempt.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        res = attempt;
        break;
      }
      res = attempt;
    } catch {
      // Network error; continue to next candidate
    }
  }

  const contentType = res?.headers.get('content-type') || '';
  if (!res || !contentType.includes('application/json')) {
    if (res && res.status >= 500) {
      throw new Error(
        `AI Research server returned HTTP ${res.status}. Please retry in a moment or check server configuration.`
      );
    }
    throw new Error(
      'AI Research server endpoint (/api/research/run) is unavailable on this static host. Open this app from the hosted server URL to run AI Research.'
    );
  }

  const payload = (await res.json()) as ResearchRunResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `AI Research cycle failed (${res.status}).`);
  }
  return payload;
}
