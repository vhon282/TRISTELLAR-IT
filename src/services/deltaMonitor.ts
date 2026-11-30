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

interface FallbackDeltaCandidate {
  sourceKey: string;
  sourceTable: string;
  sourceId: string;
  category: string;
  severity: DeltaSeverity;
  title: string;
  summary: string;
  changedAt: string;
  payload: Record<string, unknown>;
}

function isMissingRelationErr(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

async function hashIdFromSourceKey(sourceKey: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(sourceKey);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .slice(0, 8)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fall through to deterministic FNV-1a hash
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < sourceKey.length; i += 1) {
    const ch = sourceKey.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function buildFallbackCandidatesFromCmmsState(
  row: Record<string, unknown>,
  changedAt: string
): FallbackDeltaCandidate[] {
  const payload = (row.payload && typeof row.payload === 'object'
    ? row.payload
    : {}) as Record<string, unknown>;
  const assets = Array.isArray(payload.assets)
    ? (payload.assets as Record<string, unknown>[])
    : [];
  const tasks = Array.isArray(payload.maintenanceTasks)
    ? (payload.maintenanceTasks as Record<string, unknown>[])
    : [];
  const parts = Array.isArray(payload.spareParts)
    ? (payload.spareParts as Record<string, unknown>[])
    : [];
  const tickets = Array.isArray(payload.helpdeskTickets)
    ? (payload.helpdeskTickets as Record<string, unknown>[])
    : [];

  const downAssets = assets.filter((a) => {
    const st = String(a.operationalStatus || '');
    return st === 'DOWN' || st === 'DEGRADED' || st === 'MAINTENANCE';
  });
  const pendingPm = tasks.filter((t) => String(t.status || '') === 'Pending');
  const urgentParts = parts.filter(
    (p) => Boolean(p.isUrgent) || Number(p.stockLeft ?? 0) === 0
  );
  const openTickets = tickets.filter((t) => {
    const st = String(t.status || '').toLowerCase();
    return Boolean(st) && st !== 'done' && st !== 'resolved' && st !== 'closed';
  });

  const candidates: FallbackDeltaCandidate[] = [
    {
      sourceKey: `cmms_state:1:${changedAt}`,
      sourceTable: 'cmms_state',
      sourceId: '1',
      category: 'Assets & Fleet',
      severity: downAssets.length > 0 ? 'warning' : 'info',
      title: `CMMS Workspace Updated (${assets.length} assets)`,
      summary: `Snapshot updated with ${downAssets.length} down/degraded asset(s), ${pendingPm.length} pending PM task(s), ${urgentParts.length} urgent spare(s), and ${openTickets.length} open helpdesk ticket(s).`,
      changedAt,
      payload: {
        snapshotUpdatedAt: changedAt,
        totalAssets: assets.length,
        downOrDegradedCount: downAssets.length,
        pendingPmCount: pendingPm.length,
        urgentPartsCount: urgentParts.length,
        openHelpdeskCount: openTickets.length,
      },
    },
  ];

  if (tasks.length > 0) {
    const upcoming = pendingPm
      .filter((t) => Boolean(t.scheduledDate))
      .sort((a, b) =>
        String(a.scheduledDate || '').localeCompare(String(b.scheduledDate || ''))
      )
      .slice(0, 3)
      .map((t) => `${String(t.assetCode || t.equipmentName || 'Unit')} (${String(t.scheduledDate)})`);

    candidates.push({
      sourceKey: `maintenance_tasks:snapshot:${changedAt}`,
      sourceTable: 'maintenance_tasks',
      sourceId: 'pm-snapshot',
      category: 'Preventive Maintenance',
      severity: pendingPm.length > 0 ? 'warning' : 'info',
      title: `PM Schedule Synced (${pendingPm.length} pending / ${tasks.length} total)`,
      summary:
        upcoming.length > 0
          ? `Upcoming scheduled PM: ${upcoming.join(', ')}.`
          : `All ${tasks.length} preventive maintenance work orders are currently marked Done.`,
      changedAt,
      payload: {
        totalTasks: tasks.length,
        pendingCount: pendingPm.length,
        upcoming,
      },
    });
  }

  return candidates;
}

async function runStaticHostSupabaseDeltaSync(): Promise<MonitorSyncResponse> {
  const supabase = getSupabaseClient();
  const syncStartedAt = new Date().toISOString();

  const { data: watermarkRow, error: watermarkErr } = await supabase
    .from('monitor_state')
    .select('id, last_checked_at')
    .eq('id', 'cmms_default')
    .maybeSingle();

  if (watermarkErr) {
    if (isMissingRelationErr(watermarkErr)) {
      throw new Error(
        'Delta Monitor tables (monitor_state / cmms_deltas) are not set up yet in Supabase. Run the Delta Monitor migration SQL first.'
      );
    }
    throw new Error(`Unable to read monitor_state: ${watermarkErr.message}`);
  }

  const fallbackWatermark = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const previousWatermark = watermarkRow?.last_checked_at
    ? String(watermarkRow.last_checked_at)
    : fallbackWatermark;

  const specs: Array<{
    table: string;
    timestampCol: string;
    selectCols: string;
    limit: number;
  }> = [
    {
      table: 'wifi_voucher_submissions',
      timestampCol: 'submitted_at',
      selectCols:
        'id, voucher_code, full_name, branch_location, device_type, user_group, submitted_at',
      limit: 10,
    },
    {
      table: 'team_chat_messages',
      timestampCol: 'created_at',
      selectCols: 'id, channel, sender, content, branch_location, created_at',
      limit: 10,
    },
    {
      table: 'it_notes',
      timestampCol: 'updated_at',
      selectCols: 'id, title, category, branch_location, author, updated_at',
      limit: 10,
    },
    {
      table: 'assets',
      timestampCol: 'updated_at',
      selectCols:
        'id, asset_code, equipment_name, branch_location, operational_status, condition, updated_at',
      limit: 10,
    },
    {
      table: 'maintenance_tasks',
      timestampCol: 'updated_at',
      selectCols:
        'id, asset_code, equipment_name, branch_location, quarter, year, technician, scheduled_date, status, updated_at',
      limit: 10,
    },
    {
      table: 'helpdesk_tickets',
      timestampCol: 'updated_at',
      selectCols:
        'id, ticket_no, branch_location, category, description, attended_by, status, updated_at',
      limit: 10,
    },
    {
      table: 'spare_parts',
      timestampCol: 'updated_at',
      selectCols: 'id, item, type, stock_left, request_quantity, is_urgent, updated_at',
      limit: 10,
    },
    {
      table: 'disposal_items',
      timestampCol: 'updated_at',
      selectCols: 'id, model, brand, status, from_branch, asset_tag, updated_at',
      limit: 10,
    },
    {
      table: 'cmms_state',
      timestampCol: 'updated_at',
      selectCols: 'id, payload, updated_at',
      limit: 1,
    },
  ];

  const collectedNested = await Promise.all(
    specs.map(async (spec) => {
      const { data, error } = await supabase
        .from(spec.table)
        .select(spec.selectCols)
        .gt(spec.timestampCol, previousWatermark)
        .order(spec.timestampCol, { ascending: false })
        .limit(spec.limit);

      if (error) {
        if (isMissingRelationErr(error)) return [] as FallbackDeltaCandidate[];
        throw new Error(`Failed querying ${spec.table}: ${error.message}`);
      }
      if (!Array.isArray(data) || data.length === 0) {
        return [] as FallbackDeltaCandidate[];
      }

      const out: FallbackDeltaCandidate[] = [];
      for (const rawRow of data) {
        const row = rawRow as unknown as Record<string, unknown>;
        const changedAt = String(row[spec.timestampCol] || syncStartedAt);
        if (spec.table === 'cmms_state') {
          out.push(...buildFallbackCandidatesFromCmmsState(row, changedAt));
          continue;
        }
        const sourceId = String(row.id || '');
        const sourceKey = `${spec.table}:${sourceId}:${changedAt}`;

        if (spec.table === 'maintenance_tasks') {
          const code = String(row.asset_code || '');
          const name = String(row.equipment_name || 'Equipment');
          const status = String(row.status || 'Pending');
          const sched = String(row.scheduled_date || 'Unscheduled');
          const tech = String(row.technician || 'IT');
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'Preventive Maintenance',
            severity: status === 'Pending' ? 'warning' : 'info',
            title: `PM ${status}: ${name}${code ? ` (${code})` : ''}`,
            summary: `${String(row.quarter || '')} ${String(row.year || '')} · Scheduled ${sched} · Technician: ${tech} (${String(row.branch_location || 'Main')}).`,
            changedAt,
            payload: row,
          });
        } else if (spec.table === 'assets') {
          const op = String(row.operational_status || 'OPERATIONAL');
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'Assets & Fleet',
            severity: op === 'DOWN' ? 'critical' : op === 'DEGRADED' || op === 'MAINTENANCE' ? 'warning' : 'info',
            title: `Asset ${op}: ${String(row.equipment_name || row.asset_code || sourceId)}`,
            summary: `Asset ${String(row.asset_code || '')} at ${String(row.branch_location || 'Main')} updated (${op}, ${String(row.condition || 'GOOD')}).`,
            changedAt,
            payload: row,
          });
        } else if (spec.table === 'helpdesk_tickets') {
          const st = String(row.status || 'Pending');
          const isOpen = !['done', 'resolved', 'closed'].includes(st.toLowerCase());
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'Helpdesk',
            severity: isOpen ? 'warning' : 'info',
            title: `Ticket #${String(row.ticket_no || sourceId)} (${st})`,
            summary: `${String(row.branch_location || '')} · ${String(row.description || '').slice(0, 160)}`,
            changedAt,
            payload: row,
          });
        } else if (spec.table === 'spare_parts') {
          const urgent = Boolean(row.is_urgent) || Number(row.stock_left ?? 0) === 0;
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'Parts & Disposal',
            severity: Number(row.stock_left ?? 0) === 0 ? 'critical' : urgent ? 'warning' : 'info',
            title: `Spare Part: ${String(row.item || sourceId)}`,
            summary: `Stock left: ${Number(row.stock_left ?? 0)} · Requested: ${Number(row.request_quantity ?? 0)}.`,
            changedAt,
            payload: row,
          });
        } else if (spec.table === 'disposal_items') {
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'Parts & Disposal',
            severity: 'info',
            title: `Turnover / Disposal: ${String(row.brand || '')} ${String(row.model || sourceId)}`.trim(),
            summary: `Status: ${String(row.status || '')} · Branch: ${String(row.from_branch || '')}.`,
            changedAt,
            payload: row,
          });
        } else if (spec.table === 'wifi_voucher_submissions') {
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'Wi-Fi Portal',
            severity: 'info',
            title: `Wi-Fi Check-In: ${String(row.full_name || 'Guest')}`,
            summary: `Voucher ${String(row.voucher_code || '')} · ${String(row.device_type || '')} at ${String(row.branch_location || 'Main')}.`,
            changedAt,
            payload: row,
          });
        } else if (spec.table === 'it_notes') {
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'IT Comms & Notes',
            severity: 'info',
            title: `IT Note: ${String(row.title || 'Updated Note')}`,
            summary: `${String(row.category || 'Handover')} by ${String(row.author || 'IT')} (${String(row.branch_location || 'All Branches')}).`,
            changedAt,
            payload: row,
          });
        } else {
          out.push({
            sourceKey,
            sourceTable: spec.table,
            sourceId,
            category: 'IT Comms & Notes',
            severity: 'info',
            title: `Team Chat (#${String(row.channel || 'general-it')})`,
            summary: `${String(row.sender || 'IT')}: ${String(row.content || '').slice(0, 160)}`,
            changedAt,
            payload: row,
          });
        }
      }
      return out;
    })
  );

  const candidates = collectedNested
    .flat()
    .sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime())
    .slice(0, 25);

  if (candidates.length === 0) {
    const { error: idleErr } = await supabase.from('monitor_state').upsert(
      {
        id: 'cmms_default',
        last_checked_at: syncStartedAt,
        last_sync_status: 'no_deltas',
        last_delta_count: 0,
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (idleErr) {
      throw new Error(`Failed to update monitor_state: ${idleErr.message}`);
    }
    return {
      synced: true,
      skippedGemini: true,
      deltasFound: 0,
      upserted: 0,
      previousWatermark,
      lastCheckedAt: syncStartedAt,
      message: 'No new or updated CMMS records since last check (Supabase direct scan).',
    };
  }

  const nowIso = new Date().toISOString();
  const rowsToUpsert = await Promise.all(
    candidates.map(async (item) => {
      const idHash = await hashIdFromSourceKey(item.sourceKey);
      return {
        id: `delta-${idHash}`,
        source_key: item.sourceKey,
        source_table: item.sourceTable,
        source_id: item.sourceId,
        category: item.category,
        severity: item.severity,
        title: item.title,
        summary: item.summary,
        status: 'unacknowledged',
        payload: item.payload,
        detected_at: item.changedAt,
        updated_at: nowIso,
      };
    })
  );

  const { error: upsertErr } = await supabase
    .from('cmms_deltas')
    .upsert(rowsToUpsert, { onConflict: 'source_key' });

  if (upsertErr) {
    throw new Error(`Failed to save delta alerts to Supabase: ${upsertErr.message}`);
  }

  const { error: stateErr } = await supabase.from('monitor_state').upsert(
    {
      id: 'cmms_default',
      last_checked_at: syncStartedAt,
      last_sync_status: 'ok',
      last_delta_count: rowsToUpsert.length,
      last_error: null,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (stateErr) {
    throw new Error(`Failed to update monitor_state: ${stateErr.message}`);
  }

  return {
    synced: true,
    skippedGemini: true,
    deltasFound: candidates.length,
    upserted: rowsToUpsert.length,
    previousWatermark,
    lastCheckedAt: syncStartedAt,
    message: `Detected ${rowsToUpsert.length} change(s) via direct Supabase scan (static host mode).`,
  };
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
    try {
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
    } catch {
      // Network error or unavailable static endpoint; continue to next candidate / fallback
    }
  }

  const contentType = res?.headers.get('content-type') || '';
  if (!res || !contentType.includes('application/json')) {
    if (res && res.status >= 500) {
      throw new Error(
        `Delta Monitor server returned HTTP ${res.status}. Please retry in a moment or check server configuration.`
      );
    }
    return runStaticHostSupabaseDeltaSync();
  }

  const payload = (await res.json()) as MonitorSyncResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Delta sync failed (${res.status}).`);
  }
  return payload;
}

