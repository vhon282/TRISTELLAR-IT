import type {
  CmmsDelta,
  DeltaSeverity,
  DeltaStatus,
  MonitorState,
  MonitorStationSnapshot,
  MonitorSyncResponse,
  StationLiveStatus,
} from '../types/cmms';
import { getSupabaseClient } from './supabaseClient';

export interface MonitorStationDefinition {
  id: string;
  name: string;
  role: string;
  sourceTables: string[];
}

export const MONITOR_STATIONS: MonitorStationDefinition[] = [
  {
    id: 'assets-fleet',
    name: 'Asset & Fleet Agent',
    role: 'Hardware Registry & CMMS Snapshot',
    sourceTables: ['assets', 'cmms_state'],
  },
  {
    id: 'preventive-maint',
    name: 'Preventive Maint. Agent',
    role: 'Quarterly PM & Condition Audits',
    sourceTables: ['maintenance_tasks'],
  },
  {
    id: 'helpdesk-triage',
    name: 'Helpdesk Triage Agent',
    role: 'Branch Tickets & SLA Escalations',
    sourceTables: ['helpdesk_tickets'],
  },
  {
    id: 'parts-disposal',
    name: 'Parts & Disposal Agent',
    role: 'Urgent Spares & Asset Turnovers',
    sourceTables: ['spare_parts', 'disposal_items'],
  },
  {
    id: 'wifi-portal',
    name: 'Wi-Fi Portal Agent',
    role: 'Ruijie Voucher Check-Ins',
    sourceTables: ['wifi_voucher_submissions'],
  },
  {
    id: 'comms-handover',
    name: 'Comms & Handover Agent',
    role: 'Team Chat & Shared IT Notes',
    sourceTables: ['team_chat_messages', 'it_notes'],
  },
];

function normalizeSeverity(raw: unknown): DeltaSeverity {
  const val = String(raw || '').toLowerCase();
  if (val === 'critical' || val === 'warning') return val;
  return 'info';
}

function normalizeStatus(raw: unknown): DeltaStatus {
  const val = String(raw || '').toLowerCase();
  if (val === 'acknowledged' || val === 'resolved') return val;
  return 'unacknowledged';
}

function mapRowToDelta(row: Record<string, unknown>): CmmsDelta {
  return {
    id: String(row.id || ''),
    sourceKey: String(row.source_key || ''),
    sourceTable: String(row.source_table || ''),
    sourceId: String(row.source_id || ''),
    category: String(row.category || 'Operations'),
    severity: normalizeSeverity(row.severity),
    title: String(row.title || 'CMMS Change Detected'),
    summary: String(row.summary || ''),
    status: normalizeStatus(row.status),
    acknowledgedBy: row.acknowledged_by ? String(row.acknowledged_by) : undefined,
    acknowledgedAt: row.acknowledged_at ? String(row.acknowledged_at) : undefined,
    payload:
      row.payload && typeof row.payload === 'object'
        ? (row.payload as Record<string, unknown>)
        : undefined,
    detectedAt: row.detected_at ? String(row.detected_at) : new Date().toISOString(),
    updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
  };
}

function mapRowToMonitorState(row: Record<string, unknown>): MonitorState {
  return {
    id: String(row.id || 'cmms_default'),
    lastCheckedAt: row.last_checked_at
      ? String(row.last_checked_at)
      : new Date().toISOString(),
    lastSyncStatus: String(row.last_sync_status || 'idle'),
    lastDeltaCount: Number(row.last_delta_count ?? 0),
    lastError: row.last_error ? String(row.last_error) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
  };
}

export function buildStationSnapshots(
  deltas: CmmsDelta[],
  monitorState: MonitorState | null
): MonitorStationSnapshot[] {
  return MONITOR_STATIONS.map((station) => {
    const tableSet = new Set(station.sourceTables);
    const matching = deltas
      .filter((d) => tableSet.has(d.sourceTable))
      .sort(
        (a, b) =>
          new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime()
      );

    const unacknowledged = matching.filter((d) => d.status === 'unacknowledged');
    const criticalOrWarningCount = unacknowledged.filter(
      (d) => d.severity === 'critical' || d.severity === 'warning'
    ).length;
    const resolvedCount = matching.filter((d) => d.status === 'resolved').length;
    const latestDelta = matching[0] || null;

    let status: StationLiveStatus = 'Idle';
    if (criticalOrWarningCount > 0 || unacknowledged.length >= 3) {
      status = 'Needs Triage';
    } else if (unacknowledged.length > 0) {
      status = 'New Deltas';
    }

    return {
      id: station.id,
      name: station.name,
      role: station.role,
      sourceTables: station.sourceTables,
      status,
      unacknowledgedCount: unacknowledged.length,
      criticalOrWarningCount,
      resolvedCount,
      totalCount: matching.length,
      latestDelta,
      lastActivityAt: latestDelta?.detectedAt || monitorState?.lastCheckedAt || null,
    };
  });
}

export function mergeCmmsDeltaLists(
  existing: CmmsDelta[],
  incoming: CmmsDelta[]
): CmmsDelta[] {
  const byId = new Map<string, CmmsDelta>();
  for (const item of existing) {
    if (item?.id) byId.set(item.id, item);
  }
  for (const item of incoming) {
    if (item?.id) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime()
  );
}

/** Loads recent unacknowledged & recent delta alerts from Supabase on mount. */
export async function fetchRecentDeltas(limit = 100): Promise<CmmsDelta[]> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('cmms_deltas')
      .select('*')
      .order('detected_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];
    return data
      .map((row) => mapRowToDelta(row as Record<string, unknown>))
      .filter((d) => Boolean(d.id && d.summary));
  } catch {
    return [];
  }
}

/** Loads current monitor_state watermark and sync status from Supabase. */
export async function fetchMonitorState(): Promise<MonitorState | null> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('monitor_state')
      .select('*')
      .eq('id', 'cmms_default')
      .maybeSingle();

    if (error || !data) return null;
    return mapRowToMonitorState(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

/**
 * Subscribes to INSERT and UPDATE Postgres changes on public.cmms_deltas
 * via Supabase Realtime. Returns a cleanup callback to remove the channel.
 */
export function subscribeCmmsDeltas(handlers: {
  onInsert: (delta: CmmsDelta) => void;
  onUpdate: (delta: CmmsDelta) => void;
}): () => void {
  try {
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel('tristellar-cmms-deltas')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'cmms_deltas' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || !row.id) return;
          handlers.onInsert(mapRowToDelta(row));
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'cmms_deltas' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || !row.id) return;
          handlers.onUpdate(mapRowToDelta(row));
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

/**
 * Subscribes to INSERT and UPDATE Postgres changes on public.monitor_state
 * so the Station Board watermark and sync status update live.
 */
export function subscribeMonitorState(
  onUpdate: (state: MonitorState) => void
): () => void {
  try {
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel('tristellar-monitor-state')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'monitor_state' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || row.id !== 'cmms_default') return;
          onUpdate(mapRowToMonitorState(row));
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'monitor_state' },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (!row || row.id !== 'cmms_default') return;
          onUpdate(mapRowToMonitorState(row));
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

export async function updateDeltaStatus(
  id: string,
  status: DeltaStatus,
  operatorName: string
): Promise<CmmsDelta | null> {
  const supabase = getSupabaseClient();
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('cmms_deltas')
    .update({
      status,
      acknowledged_by: operatorName || 'IT Operator',
      acknowledged_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Failed to update delta alert status.');
  }
  return mapRowToDelta(data as Record<string, unknown>);
}

export async function acknowledgeManyDeltas(
  ids: string[],
  status: DeltaStatus,
  operatorName: string
): Promise<void> {
  if (ids.length === 0) return;
  const supabase = getSupabaseClient();
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('cmms_deltas')
    .update({
      status,
      acknowledged_by: operatorName || 'IT Operator',
      acknowledged_at: nowIso,
      updated_at: nowIso,
    })
    .in('id', ids);

  if (error) {
    throw new Error(error.message || 'Failed to update delta alerts.');
  }
}

export async function triggerMonitorSync(): Promise<MonitorSyncResponse> {
  const supabase = getSupabaseClient();
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Sign in with a Supabase operator session to run Delta Monitor sync.');
  }

  const baseEndpoint = `${import.meta.env.BASE_URL || '/'}api/monitor/sync`.replace(
    /\/{2,}/g,
    '/'
  );
  const candidates =
    baseEndpoint === '/api/monitor/sync'
      ? ['/api/monitor/sync']
      : [baseEndpoint, '/api/monitor/sync'];

  let res: Response | null = null;
  for (const endpoint of candidates) {
    const attempt = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({}),
    });
    const ct = attempt.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      res = attempt;
      break;
    }
    res = attempt;
  }

  const contentType = res?.headers.get('content-type') || '';
  if (!res || !contentType.includes('application/json')) {
    if (res && res.status >= 500) {
      throw new Error(
        `Delta Monitor server returned HTTP ${res.status}. Please retry in a moment or check server configuration.`
      );
    }
    throw new Error(
      'Delta Monitor sync server endpoint (/api/monitor/sync) is unavailable on this static host. Open this app from the hosted server URL to run Delta Sync.'
    );
  }

  const payload = (await res.json()) as MonitorSyncResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Delta sync failed (${res.status}).`);
  }
  return payload;
}

