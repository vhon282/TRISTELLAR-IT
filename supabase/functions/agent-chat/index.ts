import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from 'npm:@google/genai@3';

let primaryModelCooldownUntil = 0;
const PRIMARY_MODEL_COOLDOWN_MS = 30 * 60 * 1000;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

type AgentChatId =
  | 'all'
  | 'assets-fleet'
  | 'preventive-maint'
  | 'helpdesk-triage'
  | 'parts-disposal'
  | 'wifi-portal'
  | 'comms-handover';

interface AgentExecutedAction {
  tool: string;
  summary: string;
  affectedCount: number;
  items?: string[];
}

const AGENT_PERSONAS: Record<
  AgentChatId,
  { name: string; role: string; guidance: string }
> = {
  all: {
    name: 'CMMS Operations Coordinator',
    role: 'Cross-Station Telemetry & IT Operations Lead',
    guidance:
      'Provide unified answers spanning assets, preventive maintenance, helpdesk tickets, spare parts, Ruijie Wi-Fi vouchers, team handover notes, and active delta alerts.',
  },
  'assets-fleet': {
    name: 'Asset & Fleet Agent',
    role: 'Hardware Registry & CMMS Snapshot Specialist',
    guidance:
      'Focus on hardware asset inventory, branch distribution, operational statuses (OPERATIONAL, MAINTENANCE, DEGRADED, DOWN, RETIRED), conditions, and assigned custodians.',
  },
  'preventive-maint': {
    name: 'Preventive Maint. Agent',
    role: 'Quarterly PM & Condition Audits Specialist',
    guidance:
      'Focus on preventive maintenance work orders, Q1-Q4 completion progress, Pending vs Done counts, technician workloads, scheduled dates, and upcoming inspections.',
  },
  'helpdesk-triage': {
    name: 'Helpdesk Triage Agent',
    role: 'Branch Tickets & SLA Escalations Specialist',
    guidance:
      'Focus on helpdesk ticket volume, recurring categories, open/pending tickets, resolution trends, and branch escalation bottlenecks.',
  },
  'parts-disposal': {
    name: 'Parts & Disposal Agent',
    role: 'Urgent Spares & Asset Turnovers Specialist',
    guidance:
      'Focus on spare parts stock levels, zero-stock or urgent procurement requests, and disposal/keep asset decisions.',
  },
  'wifi-portal': {
    name: 'Wi-Fi Portal Agent',
    role: 'Ruijie Voucher Check-Ins & Authorized Devices Specialist',
    guidance:
      'Focus on Ruijie Wi-Fi voucher inventory (Available vs Used), employee device authorizations, and recent captive portal voucher registrations.',
  },
  'comms-handover': {
    name: 'Comms & Handover Agent',
    role: 'Team Chat, IT Notes & Remote Comms Directory Specialist',
    guidance:
      'Focus on recent IT shift handover notes, team chat highlights, AnyDesk IDs, CCTV cameras, and two-way radio channels.',
  },
};

const AGENT_READ_TOOLS: FunctionDeclaration[] = [
  {
    name: 'search_pm_tasks',
    description:
      'Search all Preventive Maintenance work orders in the live CMMS database by year, quarter, status, branchLocation, seqPrefix, or keyword.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        year: { type: Type.NUMBER, description: 'Filter by PM year (e.g. 2026, 2030).' },
        quarter: { type: Type.STRING, description: 'Filter by quarter: Q1, Q2, Q3, or Q4.' },
        status: { type: Type.STRING, description: 'Filter by status: Pending or Done.' },
        branchLocation: { type: Type.STRING, description: 'Filter by branch.' },
        seqPrefix: { type: Type.STRING, description: 'Filter by seqNumber prefix.' },
        query: { type: Type.STRING, description: 'Keyword matching seqNumber, assetCode, equipmentName, or technician.' },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 60).' },
      },
    },
  },
  {
    name: 'search_assets',
    description: 'Search hardware assets in the live CMMS registry.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Keyword matching assetCode, equipmentName, serialNumber, or assignedTo.' },
        branchLocation: { type: Type.STRING, description: 'Filter by branch.' },
        operationalStatus: { type: Type.STRING, description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED.' },
        category: { type: Type.STRING, description: 'Computer, Printer, or Peripherals.' },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 40).' },
      },
    },
  },
  {
    name: 'search_spare_parts',
    description: 'Search spare parts inventory by keyword, urgent flag, or low stock.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Keyword matching part item, type, or description.' },
        isUrgent: { type: Type.BOOLEAN, description: 'Only return urgent spare parts if true.' },
        lowStockOnly: { type: Type.BOOLEAN, description: 'Only return parts with stockLeft <= 2 if true.' },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 40).' },
      },
    },
  },
  {
    name: 'inspect_cmms_health',
    description:
      'Analyze CMMS database, background monitor_state errors, orphaned PM links, date typos, and asset maintenance sync gaps without modifying records.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'check_telegram_bot',
    description:
      'Verify whether the Telegram bot integration (TELEGRAM_BOT_TOKEN and target chat ID) is configured and reachable.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];

const AGENT_WRITE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'delete_pm_tasks',
    description: 'Delete specific Preventive Maintenance work orders from the live CMMS database.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seqNumbers: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact PM work order sequence numbers to delete.' },
        taskIds: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact task IDs to delete.' },
        year: { type: Type.NUMBER, description: 'Optional year filter.' },
        quarter: { type: Type.STRING, description: 'Optional quarter filter (Q1..Q4).' },
        status: { type: Type.STRING, description: 'Optional status filter (Pending or Done).' },
      },
    },
  },
  {
    name: 'update_pm_tasks',
    description: 'Update status, scheduledDate, actualDate, technician, or remarks on specified PM work orders.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seqNumbers: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact PM sequence numbers.' },
        taskIds: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact task IDs.' },
        status: { type: Type.STRING, description: 'New status: Pending or Done.' },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD scheduled date.' },
        actualDate: { type: Type.STRING, description: 'YYYY-MM-DD completion date.' },
        technician: { type: Type.STRING, description: 'Technician name: Mac, Francis, or Vhon.' },
        remarks: { type: Type.STRING, description: 'Optional updated remarks.' },
      },
    },
  },
  {
    name: 'update_asset',
    description: 'Update operationalStatus, condition, assignedTo, lastMaintenanceDate, or notes for a specific CMMS asset.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        assetCode: { type: Type.STRING, description: 'Exact assetCode.' },
        assetId: { type: Type.STRING, description: 'Exact asset id.' },
        operationalStatus: { type: Type.STRING, description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED.' },
        condition: { type: Type.STRING, description: 'GOOD, FAIR, POOR, or BAD.' },
        assignedTo: { type: Type.STRING, description: 'Assigned custodian name.' },
        lastMaintenanceDate: { type: Type.STRING, description: 'YYYY-MM-DD date.' },
        notes: { type: Type.STRING, description: 'Updated asset notes.' },
      },
    },
  },
  {
    name: 'update_spare_part',
    description: 'Update stockLeft, requestQuantity, isUrgent, or notes for a spare part in CMMS.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        partId: { type: Type.STRING, description: 'Exact spare part id.' },
        item: { type: Type.STRING, description: 'Spare part item name to match.' },
        stockLeft: { type: Type.NUMBER, description: 'New stock count on hand.' },
        requestQuantity: { type: Type.NUMBER, description: 'New requested quantity.' },
        isUrgent: { type: Type.BOOLEAN, description: 'Mark urgent true/false.' },
        notes: { type: Type.STRING, description: 'Updated notes.' },
      },
    },
  },
  {
    name: 'create_it_note',
    description: 'Create a new IT team handover, incident, maintenance, or runbook note.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Concise note title.' },
        content: { type: Type.STRING, description: 'Detailed note body.' },
        category: { type: Type.STRING, description: 'Handover, Runbook, Incident, Maintenance, or Config.' },
        branchLocation: { type: Type.STRING, description: 'Branch name or All Branches.' },
        pinned: { type: Type.BOOLEAN, description: 'Pin note to top if true.' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'update_delta_alerts',
    description: 'Acknowledge or resolve unacknowledged CMMS delta monitor alerts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING, description: 'acknowledged or resolved.' },
        severity: { type: Type.STRING, description: 'Optional severity filter.' },
        category: { type: Type.STRING, description: 'Optional category filter.' },
      },
      required: ['status'],
    },
  },
  {
    name: 'diagnose_and_repair_cmms',
    description:
      'Analyze and automatically repair CMMS data & sync errors: relink orphaned PM tasks to assets, fix missing PM year/quarter or 20226 date typos, sync asset lastMaintenanceDate from Done PM logs, and clear stuck monitor_state error flags.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        focus: {
          type: Type.STRING,
          description: 'Optional area to repair: all, pm, assets, helpdesk, or monitor.',
        },
      },
    },
  },
  {
    name: 'send_telegram_message',
    description:
      'Send a message or CMMS alert update to the configured Telegram bot chat using TELEGRAM_BOT_TOKEN.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: 'Plain-text message to send to Telegram (max 3900 characters).',
        },
        chatId: {
          type: Type.STRING,
          description:
            'Optional numeric Telegram chat ID. Defaults to TELEGRAM_DEFAULT_CHAT_ID or first entry in TELEGRAM_ALLOWED_CHAT_IDS.',
        },
      },
      required: ['message'],
    },
  },
];

async function loadCmmsPayload(
  client: ReturnType<typeof createClient>
): Promise<Record<string, unknown>> {
  const { data, error } = await client
    .from('cmms_state')
    .select('payload')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error(`Failed to read cmms_state: ${error.message}`);
  return data?.payload && typeof data.payload === 'object'
    ? (data.payload as Record<string, unknown>)
    : {};
}

async function saveCmmsPayload(
  client: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
  operatorUserId: string
): Promise<void> {
  const { error } = await client.from('cmms_state').upsert({
    id: 1,
    payload: { ...payload, updatedAt: new Date().toISOString() },
    updated_by: operatorUserId,
  });
  if (error) throw new Error(`Failed to save cmms_state: ${error.message}`);
}

async function executeTool(params: {
  client: ReturnType<typeof createClient>;
  operatorUserId: string;
  operatorName: string;
  allowWriteActions: boolean;
  toolName: string;
  args: Record<string, unknown>;
  executedActions: AgentExecutedAction[];
}): Promise<Record<string, unknown>> {
  const {
    client,
    operatorUserId,
    operatorName,
    allowWriteActions,
    toolName,
    args,
    executedActions,
  } = params;

  const writeTools = new Set([
    'delete_pm_tasks',
    'update_pm_tasks',
    'update_asset',
    'update_spare_part',
    'create_it_note',
    'update_delta_alerts',
    'diagnose_and_repair_cmms',
    'send_telegram_message',
  ]);
  if (writeTools.has(toolName) && !allowWriteActions) {
    return {
      ok: false,
      error: 'Write authorization is off (Read-Only mode). Enable Edits Authorized to modify CMMS records.',
    };
  }

  if (toolName === 'search_pm_tasks') {
    const payload = await loadCmmsPayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const yearFilter = args.year !== undefined ? Number(args.year) : null;
    const quarterFilter = typeof args.quarter === 'string' ? args.quarter.trim().toUpperCase() : '';
    const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';
    const branchFilter = typeof args.branchLocation === 'string' ? args.branchLocation.trim().toLowerCase() : '';
    const seqPrefix = typeof args.seqPrefix === 'string' ? args.seqPrefix.trim().toUpperCase() : '';
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 60));

    const matched = tasks.filter((t) => {
      if (yearFilter !== null && Number.isFinite(yearFilter) && Number(t.year) !== yearFilter) return false;
      if (quarterFilter && String(t.quarter || '').toUpperCase() !== quarterFilter) return false;
      if (statusFilter && String(t.status || '').toLowerCase() !== statusFilter) return false;
      if (branchFilter && !String(t.branchLocation || '').toLowerCase().includes(branchFilter)) return false;
      if (seqPrefix && !String(t.seqNumber || '').toUpperCase().startsWith(seqPrefix)) return false;
      if (query) {
        const hay = [t.seqNumber, t.assetCode, t.equipmentName, t.branchLocation, t.technician, t.remarks]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return {
      totalMatching: matched.length,
      tasks: matched.slice(0, limit).map((t) => ({
        id: t.id,
        seqNumber: t.seqNumber,
        assetCode: t.assetCode,
        equipmentName: t.equipmentName,
        branchLocation: t.branchLocation,
        year: t.year,
        quarter: t.quarter,
        status: t.status,
        scheduledDate: t.scheduledDate,
        actualDate: t.actualDate,
        technician: t.technician,
      })),
    };
  }

  if (toolName === 'search_assets') {
    const payload = await loadCmmsPayload(client);
    const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const branch = typeof args.branchLocation === 'string' ? args.branchLocation.trim().toLowerCase() : '';
    const opStatus = typeof args.operationalStatus === 'string' ? args.operationalStatus.trim().toUpperCase() : '';
    const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));

    const matched = assets.filter((a) => {
      if (branch && !String(a.branchLocation || '').toLowerCase().includes(branch)) return false;
      if (opStatus && String(a.operationalStatus || '').toUpperCase() !== opStatus) return false;
      if (category && String(a.category || '').toLowerCase() !== category) return false;
      if (query) {
        const hay = [a.assetCode, a.equipmentName, a.serialNumber, a.assignedTo, a.brand, a.model]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return { totalMatching: matched.length, assets: matched.slice(0, limit) };
  }

  if (toolName === 'search_spare_parts') {
    const payload = await loadCmmsPayload(client);
    const parts = Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [];
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const isUrgent = args.isUrgent === true;
    const lowStockOnly = args.lowStockOnly === true;
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));

    const matched = parts.filter((p) => {
      if (isUrgent && !p.isUrgent) return false;
      if (lowStockOnly && Number(p.stockLeft ?? 0) > 2) return false;
      if (query) {
        const hay = [p.item, p.type, p.description, p.notes]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return { totalMatching: matched.length, parts: matched.slice(0, limit) };
  }

  if (toolName === 'delete_pm_tasks') {
    const seqSet = new Set(
      Array.isArray(args.seqNumbers)
        ? args.seqNumbers.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean)
        : []
    );
    const idSet = new Set(
      Array.isArray(args.taskIds)
        ? args.taskIds.map((s) => String(s || '').trim()).filter(Boolean)
        : []
    );
    const yearFilter = args.year !== undefined ? Number(args.year) : null;
    const quarterFilter = typeof args.quarter === 'string' ? args.quarter.trim().toUpperCase() : '';
    const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';

    if (seqSet.size === 0 && idSet.size === 0 && !(yearFilter !== null && Number.isFinite(yearFilter))) {
      return { ok: false, error: 'Specify seqNumbers, taskIds, or year before deleting PM work orders.' };
    }

    const payload = await loadCmmsPayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];

    const deletedLabels: string[] = [];
    const remaining = tasks.filter((t) => {
      const seq = String(t.seqNumber || '').trim().toUpperCase();
      const id = String(t.id || '').trim();
      let match =
        seqSet.size > 0 || idSet.size > 0
          ? seqSet.has(seq) || idSet.has(id)
          : yearFilter !== null && Number(t.year) === yearFilter;
      if (match && yearFilter !== null && Number.isFinite(yearFilter) && Number(t.year) !== yearFilter) match = false;
      if (match && quarterFilter && String(t.quarter || '').toUpperCase() !== quarterFilter) match = false;
      if (match && statusFilter && String(t.status || '').toLowerCase() !== statusFilter) match = false;

      if (match) {
        deletedLabels.push(String(t.seqNumber || t.assetCode || t.id));
        return false;
      }
      return true;
    });

    if (deletedLabels.length === 0) {
      const sampleSeqs = tasks
        .slice(0, 10)
        .map((t) => String(t.seqNumber || t.assetCode || ''))
        .filter(Boolean);
      return {
        ok: false,
        deletedCount: 0,
        deletedSeqNumbers: [],
        error: 'No matching PM work orders found to delete.',
        diagnosticHint:
          'Call search_pm_tasks to inspect actual seqNumber, year, quarter, or task id values before retrying delete_pm_tasks.',
        sampleSeqNumbers: sampleSeqs,
      };
    }

    payload.maintenanceTasks = remaining;
    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'delete_pm_tasks',
      summary: `Deleted ${deletedLabels.length} PM work order(s)`,
      affectedCount: deletedLabels.length,
      items: deletedLabels.slice(0, 12),
    });
    return { ok: true, deletedCount: deletedLabels.length, deletedSeqNumbers: deletedLabels };
  }

  if (toolName === 'update_pm_tasks') {
    const seqSet = new Set(
      Array.isArray(args.seqNumbers)
        ? args.seqNumbers.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean)
        : []
    );
    const idSet = new Set(
      Array.isArray(args.taskIds)
        ? args.taskIds.map((s) => String(s || '').trim()).filter(Boolean)
        : []
    );
    if (seqSet.size === 0 && idSet.size === 0) {
      return { ok: false, error: 'Provide seqNumbers or taskIds to update PM work orders.' };
    }

    const payload = await loadCmmsPayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const todayIso = new Date().toISOString().slice(0, 10);
    const updatedLabels: string[] = [];

    payload.maintenanceTasks = tasks.map((t) => {
      const seq = String(t.seqNumber || '').trim().toUpperCase();
      const id = String(t.id || '').trim();
      if (!seqSet.has(seq) && !idSet.has(id)) return t;
      const next = { ...t };
      if (args.status === 'Done' || args.status === 'Pending') {
        next.status = args.status;
        if (args.status === 'Done' && !next.actualDate && typeof args.actualDate !== 'string') {
          next.actualDate = todayIso;
        }
        if (args.status === 'Pending') next.actualDate = '';
      }
      if (typeof args.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate.trim())) {
        next.scheduledDate = args.scheduledDate.trim();
      }
      if (typeof args.actualDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.actualDate.trim())) {
        next.actualDate = args.actualDate.trim();
      }
      if (args.technician === 'Mac' || args.technician === 'Francis' || args.technician === 'Vhon') {
        next.technician = args.technician;
      }
      if (typeof args.remarks === 'string') {
        next.remarks = args.remarks.trim();
      }
      updatedLabels.push(String(next.seqNumber || next.assetCode || next.id));
      return next;
    });

    if (updatedLabels.length === 0) {
      const sampleSeqs = tasks
        .slice(0, 10)
        .map((t) => String(t.seqNumber || t.assetCode || ''))
        .filter(Boolean);
      return {
        ok: false,
        updatedCount: 0,
        error: 'No matching PM work orders found.',
        diagnosticHint:
          'Call search_pm_tasks to verify exact seqNumbers or taskIds and retry update_pm_tasks.',
        sampleSeqNumbers: sampleSeqs,
      };
    }

    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'update_pm_tasks',
      summary: `Updated ${updatedLabels.length} PM work order(s)`,
      affectedCount: updatedLabels.length,
      items: updatedLabels.slice(0, 12),
    });
    return { ok: true, updatedCount: updatedLabels.length, updatedSeqNumbers: updatedLabels };
  }

  if (toolName === 'update_asset') {
    const code = typeof args.assetCode === 'string' ? args.assetCode.trim().toUpperCase() : '';
    const id = typeof args.assetId === 'string' ? args.assetId.trim() : '';
    if (!code && !id) return { ok: false, error: 'Provide assetCode or assetId.' };

    const payload = await loadCmmsPayload(client);
    const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
    const updatedItems: string[] = [];

    payload.assets = assets.map((a) => {
      const matches = (code && String(a.assetCode || '').trim().toUpperCase() === code) || (id && String(a.id || '').trim() === id);
      if (!matches) return a;
      const next = { ...a };
      if (typeof args.operationalStatus === 'string') next.operationalStatus = args.operationalStatus.trim().toUpperCase();
      if (typeof args.condition === 'string') next.condition = args.condition.trim().toUpperCase();
      if (typeof args.assignedTo === 'string') next.assignedTo = args.assignedTo.trim();
      if (typeof args.lastMaintenanceDate === 'string') next.lastMaintenanceDate = args.lastMaintenanceDate.trim();
      if (typeof args.notes === 'string') next.notes = args.notes.trim();
      updatedItems.push(`${String(next.assetCode || next.id)} (${String(next.operationalStatus || '')})`);
      return next;
    });

    if (updatedItems.length === 0) {
      const closestAssets = assets
        .filter((a) => {
          const hay = `${String(a.assetCode || '')} ${String(a.equipmentName || '')}`.toLowerCase();
          return code ? hay.includes(code.toLowerCase().slice(0, 4)) : false;
        })
        .slice(0, 6)
        .map((a) => ({ id: a.id, assetCode: a.assetCode, equipmentName: a.equipmentName }));
      return {
        ok: false,
        updatedCount: 0,
        error: 'Matching asset not found.',
        diagnosticHint:
          'Call search_assets to find the exact assetCode or assetId and retry update_asset.',
        closestAssets,
      };
    }
    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'update_asset',
      summary: `Updated asset ${updatedItems[0]}`,
      affectedCount: updatedItems.length,
      items: updatedItems,
    });
    return { ok: true, updatedCount: updatedItems.length, items: updatedItems };
  }

  if (toolName === 'update_spare_part') {
    const partId = typeof args.partId === 'string' ? args.partId.trim() : '';
    const itemName = typeof args.item === 'string' ? args.item.trim().toLowerCase() : '';
    if (!partId && !itemName) return { ok: false, error: 'Provide partId or item name.' };

    const payload = await loadCmmsPayload(client);
    const parts = Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [];
    const updatedItems: string[] = [];

    payload.spareParts = parts.map((p) => {
      const matches = (partId && String(p.id || '') === partId) || (itemName && String(p.item || '').toLowerCase().includes(itemName));
      if (!matches) return p;
      const next = { ...p };
      if (args.stockLeft !== undefined && Number.isFinite(Number(args.stockLeft))) next.stockLeft = Math.max(0, Number(args.stockLeft));
      if (args.requestQuantity !== undefined && Number.isFinite(Number(args.requestQuantity))) next.requestQuantity = Math.max(0, Number(args.requestQuantity));
      if (typeof args.isUrgent === 'boolean') next.isUrgent = args.isUrgent;
      if (typeof args.notes === 'string') next.notes = args.notes.trim();
      updatedItems.push(String(next.item || next.id));
      return next;
    });

    if (updatedItems.length === 0) {
      const sampleParts = parts.slice(0, 8).map((p) => ({ id: p.id, item: p.item }));
      return {
        ok: false,
        updatedCount: 0,
        error: 'Matching spare part not found.',
        diagnosticHint:
          'Call search_spare_parts to get the exact partId or item name and retry update_spare_part.',
        sampleParts,
      };
    }
    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'update_spare_part',
      summary: `Updated spare part ${updatedItems[0]}`,
      affectedCount: updatedItems.length,
      items: updatedItems,
    });
    return { ok: true, updatedCount: updatedItems.length, items: updatedItems };
  }

  if (toolName === 'create_it_note') {
    const title = typeof args.title === 'string' ? args.title.trim().slice(0, 140) : '';
    const content = typeof args.content === 'string' ? args.content.trim().slice(0, 4000) : '';
    if (!title || !content) return { ok: false, error: 'Both title and content are required.' };

    const nowIso = new Date().toISOString();
    const noteId = `note-agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const category = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : 'Handover';
    const branchLocation = typeof args.branchLocation === 'string' && args.branchLocation.trim() ? args.branchLocation.trim() : 'All Branches';

    const { error } = await client.from('it_notes').insert({
      id: noteId,
      title,
      content,
      category,
      branch_location: branchLocation,
      asset_code: null,
      author: operatorName || 'IT Operator',
      pinned: args.pinned === true,
      created_at: nowIso,
      updated_at: nowIso,
    });
    if (error) return { ok: false, error: `Failed to save IT note: ${error.message}` };

    executedActions.push({
      tool: 'create_it_note',
      summary: `Created ${category} note "${title}"`,
      affectedCount: 1,
      items: [title],
    });
    return { ok: true, id: noteId, title, category, branchLocation };
  }

  if (toolName === 'update_delta_alerts') {
    const targetStatus = args.status === 'resolved' ? 'resolved' : 'acknowledged';
    const severityFilter = typeof args.severity === 'string' ? args.severity.trim().toLowerCase() : '';
    const categoryFilter = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';

    let q = client.from('cmms_deltas').select('id, severity, category').eq('status', 'unacknowledged');
    if (severityFilter) q = q.eq('severity', severityFilter);
    const { data: rows, error: fetchErr } = await q.limit(100);
    if (fetchErr) return { ok: false, error: `Failed to load delta alerts: ${fetchErr.message}` };

    const targetIds = (rows ?? [])
      .filter((r) => (categoryFilter ? String(r.category || '').toLowerCase().includes(categoryFilter) : true))
      .map((r) => String(r.id));

    if (targetIds.length === 0) return { ok: true, updatedCount: 0, message: 'No matching unacknowledged alerts.' };

    const nowIso = new Date().toISOString();
    const { error: updateErr } = await client
      .from('cmms_deltas')
      .update({
        status: targetStatus,
        acknowledged_by: operatorName || 'IT Operator',
        acknowledged_at: nowIso,
        updated_at: nowIso,
      })
      .in('id', targetIds);
    if (updateErr) return { ok: false, error: `Failed to update delta alerts: ${updateErr.message}` };

    executedActions.push({
      tool: 'update_delta_alerts',
      summary: `Marked ${targetIds.length} delta alert(s) as ${targetStatus}`,
      affectedCount: targetIds.length,
    });
    return { ok: true, updatedCount: targetIds.length, status: targetStatus };
  }

  if (toolName === 'inspect_cmms_health' || toolName === 'diagnose_and_repair_cmms') {
    const isRepair = toolName === 'diagnose_and_repair_cmms';
    const focus = typeof args.focus === 'string' ? args.focus.trim().toLowerCase() : 'all';
    const payload = await loadCmmsPayload(client);
    const assets = Array.isArray(payload.assets)
      ? (payload.assets as Record<string, unknown>[])
      : [];
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const tickets = Array.isArray(payload.helpdeskTickets)
      ? (payload.helpdeskTickets as Record<string, unknown>[])
      : [];

    const assetByCode = new Map<string, Record<string, unknown>>();
    for (const a of assets) {
      if (a.assetCode) assetByCode.set(String(a.assetCode).trim().toUpperCase(), a);
    }

    const findings: string[] = [];
    const fixesApplied: string[] = [];
    let stateMutated = false;

    const deriveQuarter = (dateStr: string): string => {
      const m = Number(dateStr.split('-')[1]);
      if (!Number.isFinite(m) || m < 1 || m > 12) return 'Q4';
      if (m <= 3) return 'Q1';
      if (m <= 6) return 'Q2';
      if (m <= 9) return 'Q3';
      return 'Q4';
    };

    let relinkedTasks = 0;
    let normalizedPmMeta = 0;
    const latestDoneDateByAssetKey = new Map<string, string>();
    const nextTasks = tasks.map((t) => {
      const copy = { ...t };
      const code = String(copy.assetCode || '').trim().toUpperCase();
      const matchedAsset = assetByCode.get(code);
      if (matchedAsset && String(copy.assetId || '') !== String(matchedAsset.id || '')) {
        relinkedTasks += 1;
        if (isRepair) {
          copy.assetId = matchedAsset.id;
          stateMutated = true;
        }
      }

      const rawSched = String(copy.scheduledDate || '').replace(/\b20226\b/g, '2026');
      const rawActual = String(copy.actualDate || '').replace(/\b20226\b/g, '2026');
      if (rawSched !== String(copy.scheduledDate || '') || rawActual !== String(copy.actualDate || '')) {
        normalizedPmMeta += 1;
        if (isRepair) {
          copy.scheduledDate = rawSched;
          copy.actualDate = rawActual;
          stateMutated = true;
        }
      }

      const refDate = rawActual || rawSched;
      const derivedYear = Number(refDate.slice(0, 4));
      if ((!copy.year || Number(copy.year) < 1990) && Number.isFinite(derivedYear) && derivedYear > 1990) {
        normalizedPmMeta += 1;
        if (isRepair) {
          copy.year = derivedYear;
          stateMutated = true;
        }
      }
      if (!['Q1', 'Q2', 'Q3', 'Q4'].includes(String(copy.quarter || '')) && /^\d{4}-\d{2}-\d{2}$/.test(refDate)) {
        normalizedPmMeta += 1;
        if (isRepair) {
          copy.quarter = deriveQuarter(refDate);
          stateMutated = true;
        }
      }

      if (copy.status === 'Done' && /^\d{4}-\d{2}-\d{2}$/.test(rawActual)) {
        const key = String(copy.assetId || code);
        const prev = latestDoneDateByAssetKey.get(key) || '';
        if (rawActual > prev) latestDoneDateByAssetKey.set(key, rawActual);
      }

      return copy;
    });

    if (relinkedTasks > 0) {
      findings.push(`${relinkedTasks} PM task(s) had outdated assetId references.`);
      if (isRepair && (focus === 'all' || focus === 'pm')) {
        fixesApplied.push(`Relinked ${relinkedTasks} PM task(s) to their matching asset IDs.`);
      }
    }
    if (normalizedPmMeta > 0) {
      findings.push(`${normalizedPmMeta} PM field(s) had missing year/quarter or malformed date.`);
      if (isRepair && (focus === 'all' || focus === 'pm')) {
        fixesApplied.push(`Normalized ${normalizedPmMeta} PM date/year/quarter metadata field(s).`);
      }
    }

    let syncedAssets = 0;
    const nextAssets = assets.map((a) => {
      const copy = { ...a };
      const keyById = String(copy.id || '');
      const keyByCode = String(copy.assetCode || '').trim().toUpperCase();
      const newestPm =
        latestDoneDateByAssetKey.get(keyById) || latestDoneDateByAssetKey.get(keyByCode) || '';
      const currentLast = String(copy.lastMaintenanceDate || '');
      if (newestPm && (!/^\d{4}-\d{2}-\d{2}$/.test(currentLast) || newestPm > currentLast)) {
        syncedAssets += 1;
        if (isRepair && (focus === 'all' || focus === 'assets')) {
          copy.lastMaintenanceDate = newestPm;
          stateMutated = true;
        }
      }
      if (!copy.operationalStatus) {
        syncedAssets += 1;
        if (isRepair && (focus === 'all' || focus === 'assets')) {
          copy.operationalStatus = 'OPERATIONAL';
          stateMutated = true;
        }
      }
      return copy;
    });

    if (syncedAssets > 0) {
      findings.push(`${syncedAssets} asset(s) had stale lastMaintenanceDate or missing status.`);
      if (isRepair && (focus === 'all' || focus === 'assets')) {
        fixesApplied.push(`Synced lastMaintenanceDate/status on ${syncedAssets} asset(s).`);
      }
    }

    let fixedTicketDates = 0;
    const nextTickets = tickets.map((tk) => {
      const d = String(tk.date || '');
      const ds = String(tk.dateStart || '');
      const df = String(tk.dateFinish || '');
      if (/\b20226\b/.test(d) || /\b20226\b/.test(ds) || /\b20226\b/.test(df)) {
        fixedTicketDates += 1;
        if (isRepair && (focus === 'all' || focus === 'helpdesk')) {
          stateMutated = true;
          return {
            ...tk,
            date: d.replace(/\b20226\b/g, '2026'),
            dateStart: ds.replace(/\b20226\b/g, '2026'),
            dateFinish: df.replace(/\b20226\b/g, '2026'),
          };
        }
      }
      return tk;
    });
    if (fixedTicketDates > 0) {
      findings.push(`${fixedTicketDates} helpdesk ticket(s) contained a 20226 year typo.`);
      if (isRepair && (focus === 'all' || focus === 'helpdesk')) {
        fixesApplied.push(`Fixed year typo on ${fixedTicketDates} helpdesk ticket(s).`);
      }
    }

    if (isRepair && stateMutated) {
      if (focus === 'all' || focus === 'pm') payload.maintenanceTasks = nextTasks;
      if (focus === 'all' || focus === 'assets') payload.assets = nextAssets;
      if (focus === 'all' || focus === 'helpdesk') payload.helpdeskTickets = nextTickets;
      await saveCmmsPayload(client, payload, operatorUserId);
    }

    const { data: monitorRows } = await client
      .from('monitor_state')
      .select('id, last_sync_status, last_error');
    const errorMonitors = (monitorRows ?? []).filter(
      (r) => String(r.last_sync_status || '').toLowerCase() === 'error' || Boolean(r.last_error)
    );
    if (errorMonitors.length > 0) {
      findings.push(
        `${errorMonitors.length} background monitor worker(s) recorded an error state (${errorMonitors.map((r) => r.id).join(', ')}).`
      );
      if (isRepair && (focus === 'all' || focus === 'monitor')) {
        await client
          .from('monitor_state')
          .update({
            last_sync_status: 'idle',
            last_error: null,
            updated_at: new Date().toISOString(),
          })
          .in(
            'id',
            errorMonitors.map((r) => String(r.id))
          );
        fixesApplied.push(
          `Cleared stuck error state on ${errorMonitors.map((r) => r.id).join(', ')}.`
        );
      }
    }

    if (isRepair && fixesApplied.length > 0) {
      executedActions.push({
        tool: 'diagnose_and_repair_cmms',
        summary: `Repaired ${fixesApplied.length} CMMS issue group(s)`,
        affectedCount: fixesApplied.length,
        items: fixesApplied,
      });
    }

    return {
      ok: true,
      mode: isRepair ? 'repair' : 'inspect',
      healthy: findings.length === 0 || (isRepair && fixesApplied.length >= findings.length),
      findingsCount: findings.length,
      findings,
      fixesApplied,
      summary:
        findings.length === 0
          ? 'All CMMS tables, PM links, asset dates, and monitor states are healthy.'
          : isRepair
          ? `Analyzed ${findings.length} issue(s) and applied ${fixesApplied.length} repair(s).`
          : `Detected ${findings.length} issue(s) ready for repair.`,
    };
  }

  if (toolName === 'check_telegram_bot') {
    const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
    const defaultChatId = (Deno.env.get('TELEGRAM_DEFAULT_CHAT_ID') || '').trim();
    const allowedRaw = (Deno.env.get('TELEGRAM_ALLOWED_CHAT_IDS') || '').trim();
    const allowedIds = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!botToken) {
      return {
        ok: false,
        configured: false,
        error: 'TELEGRAM_BOT_TOKEN is not set in Supabase Edge Function Secrets.',
        setupHint:
          'Run `supabase secrets set TELEGRAM_BOT_TOKEN="<token>" TELEGRAM_DEFAULT_CHAT_ID="<chat_id>"` and redeploy.',
      };
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { username?: string; first_name?: string };
      description?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        configured: true,
        reachable: false,
        error: data.description || `Telegram API returned HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      configured: true,
      reachable: true,
      botUsername: data.result?.username ? `@${data.result.username}` : data.result?.first_name || 'Telegram Bot',
      hasTargetChatId: Boolean(defaultChatId || allowedIds.length > 0),
      allowedChatCount: allowedIds.length,
    };
  }

  if (toolName === 'send_telegram_message') {
    const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
    if (!botToken) {
      return {
        ok: false,
        error: 'TELEGRAM_BOT_TOKEN is not configured in Supabase Edge Function Secrets.',
      };
    }

    const allowedRaw = (Deno.env.get('TELEGRAM_ALLOWED_CHAT_IDS') || '').trim();
    const allowedIds = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const defaultChatId = (Deno.env.get('TELEGRAM_DEFAULT_CHAT_ID') || '').trim() || allowedIds[0] || '';
    const requestedChatId = typeof args.chatId === 'string' ? args.chatId.trim() : '';
    const targetChatId = requestedChatId || defaultChatId;

    if (!targetChatId) {
      return {
        ok: false,
        error:
          'No target Telegram chat ID is configured. Set TELEGRAM_DEFAULT_CHAT_ID or TELEGRAM_ALLOWED_CHAT_IDS in Supabase Edge Function Secrets (send /id to your bot in Telegram to get your chat ID).',
      };
    }
    if (!/^-?\d+$/.test(targetChatId)) {
      return { ok: false, error: 'Telegram chatId must be a valid numeric ID.' };
    }
    if (allowedIds.length > 0 && !allowedIds.includes(targetChatId)) {
      return {
        ok: false,
        error: 'Target chatId is not in TELEGRAM_ALLOWED_CHAT_IDS.',
      };
    }

    const text = typeof args.message === 'string' ? args.message.trim().slice(0, 3900) : '';
    if (!text) {
      return { ok: false, error: 'Message text cannot be empty.' };
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: targetChatId,
        text,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.description || `Telegram sendMessage failed (HTTP ${res.status}).`,
      };
    }

    executedActions.push({
      tool: 'send_telegram_message',
      summary: `Sent message to Telegram chat ${targetChatId}`,
      affectedCount: 1,
      items: [text.slice(0, 80)],
    });
    return {
      ok: true,
      chatId: targetChatId,
      messageId: data.result?.message_id ?? null,
    };
  }

  return { ok: false, error: `Unknown tool: ${toolName}` };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  const reqStartedAt = Date.now();
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY') || '').trim();

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: 'Supabase environment variables are missing in Edge Function.' }, 500);
    }
    if (!geminiApiKey) {
      return jsonResponse({ error: 'GEMINI_API_KEY secret is not configured in Supabase Edge Function Secrets.' }, 500);
    }

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.toLowerCase().startsWith('bearer ')) {
      return jsonResponse({ error: 'Unauthorized: missing Supabase session token.' }, 401);
    }

    const dbClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const authStartedAt = Date.now();
    const { data: userData, error: authErr } = await dbClient.auth.getUser();
    const authMs = Date.now() - authStartedAt;
    if (authErr || !userData.user) {
      return jsonResponse({ error: 'Unauthorized: invalid or expired Supabase session.' }, 401);
    }

    const operatorUserId = userData.user.id;
    const metaName =
      typeof userData.user.user_metadata?.full_name === 'string'
        ? userData.user.user_metadata.full_name.trim()
        : '';
    const operatorName = metaName || userData.user.email || 'IT Operator';

    const body = (await req.json().catch(() => ({}))) as {
      agentId?: unknown;
      agent?: unknown;
      message?: unknown;
      history?: unknown;
      allowWriteActions?: unknown;
      model?: unknown;
      attachments?: unknown;
    };

    const ALLOWED_CHAT_MODELS = [
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
    ] as const;
    const requestedModelRaw = typeof body.model === 'string' ? body.model.trim() : '';
    const selectedModel = ALLOWED_CHAT_MODELS.includes(
      requestedModelRaw as (typeof ALLOWED_CHAT_MODELS)[number]
    )
      ? requestedModelRaw
      : 'gemini-3.1-flash-lite';

    const rawAgent = String(body.agentId || body.agent || 'all').trim() as AgentChatId;
    const agentId: AgentChatId = Object.prototype.hasOwnProperty.call(AGENT_PERSONAS, rawAgent)
      ? rawAgent
      : 'all';
    const persona = AGENT_PERSONAS[agentId];
    const allowWriteActions = body.allowWriteActions !== false;

    const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 3) : [];
    const validatedAttachments: Array<{ mimeType: string; dataBase64: string }> = [];
    for (const item of rawAttachments) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { mimeType?: unknown; dataBase64?: unknown };
      const mime = typeof rec.mimeType === 'string' ? rec.mimeType.trim().toLowerCase() : '';
      let b64 = typeof rec.dataBase64 === 'string' ? rec.dataBase64.trim() : '';
      if (b64.startsWith('data:')) {
        const commaIdx = b64.indexOf(',');
        b64 = commaIdx >= 0 ? b64.slice(commaIdx + 1) : '';
      }
      if (
        !ALLOWED_IMAGE_MIMES.has(mime) ||
        !b64 ||
        b64.length > 4_500_000 ||
        !/^[A-Za-z0-9+/=]+$/.test(b64)
      ) {
        return jsonResponse(
          { error: 'Invalid image attachment. Upload a valid JPEG, PNG, WEBP, or GIF photo under 3 MB.' },
          400
        );
      }
      validatedAttachments.push({ mimeType: mime, dataBase64: b64 });
    }

    const rawUserMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';
    if (!rawUserMessage && validatedAttachments.length === 0) {
      return jsonResponse({ error: 'Message or photo attachment is required.' }, 400);
    }
    const userMessage =
      rawUserMessage ||
      'Analyze the attached photo(s) in the context of TRISTELLAR IT CMMS (hardware condition, asset tags, error screens, parts, or maintenance).';

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const formattedHistory: Content[] = rawHistory
      .filter((item): item is { role?: unknown; text?: unknown } => Boolean(item && typeof item === 'object'))
      .slice(-12)
      .map((item) => {
        const role: 'user' | 'model' = item.role === 'model' ? 'model' : 'user';
        const text = typeof item.text === 'string' ? item.text.trim().slice(0, 2000) : '';
        return { role, parts: [{ text }] };
      })
      .filter((item) => Boolean(item.parts?.[0]?.text));

    const contextStartedAt = Date.now();
    const [stateRes, deltasRes] = await Promise.all([
      dbClient.from('cmms_state').select('payload, updated_at').eq('id', 1).maybeSingle(),
      dbClient
        .from('cmms_deltas')
        .select('source_table, category, severity, title, summary, status, detected_at')
        .order('detected_at', { ascending: false })
        .limit(15),
    ]);
    const contextMs = Date.now() - contextStartedAt;

    const payload =
      stateRes.data?.payload && typeof stateRes.data.payload === 'object'
        ? (stateRes.data.payload as Record<string, unknown>)
        : {};
    const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
    const tasks = Array.isArray(payload.maintenanceTasks) ? (payload.maintenanceTasks as Record<string, unknown>[]) : [];
    const parts = Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [];
    const vouchers = Array.isArray(payload.wifiVouchers) ? (payload.wifiVouchers as Record<string, unknown>[]) : [];
    const tickets = Array.isArray(payload.helpdeskTickets) ? (payload.helpdeskTickets as Record<string, unknown>[]) : [];

    const contextSnapshot = {
      snapshotUpdatedAt: stateRes.data?.updated_at || payload.updatedAt || null,
      counts: {
        assets: assets.length,
        pmTasks: tasks.length,
        pmPending: tasks.filter((t) => t.status === 'Pending').length,
        pmDone: tasks.filter((t) => t.status === 'Done').length,
        spareParts: parts.length,
        helpdeskTickets: tickets.length,
        wifiVouchers: vouchers.length,
      },
      pendingPmSample: tasks
        .filter((t) => t.status === 'Pending')
        .slice(0, 15)
        .map((t) => ({
          seqNumber: t.seqNumber,
          assetCode: t.assetCode,
          equipmentName: t.equipmentName,
          branchLocation: t.branchLocation,
          quarter: t.quarter,
          year: t.year,
          scheduledDate: t.scheduledDate,
          technician: t.technician,
        })),
      attentionAssets: assets
        .filter((a) => a.operationalStatus !== 'OPERATIONAL')
        .slice(0, 15)
        .map((a) => ({
          assetCode: a.assetCode,
          equipmentName: a.equipmentName,
          branchLocation: a.branchLocation,
          operationalStatus: a.operationalStatus,
          condition: a.condition,
          assignedTo: a.assignedTo,
        })),
      urgentParts: parts
        .filter((p) => p.isUrgent || Number(p.stockLeft ?? 0) <= 2)
        .slice(0, 12)
        .map((p) => ({
          item: p.item,
          type: p.type,
          stockLeft: p.stockLeft,
          isUrgent: Boolean(p.isUrgent),
        })),
      recentTickets: tickets.slice(0, 10).map((tk) => ({
        ticketNo: tk.ticketNo,
        date: tk.date,
        branchLocation: tk.branchLocation,
        category: tk.category,
        description: tk.description,
        status: tk.status,
      })),
      recentDeltas: deltasRes.data ?? [],
    };

    const ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const authInstruction = allowWriteActions
      ? [
          `Operator Write Authorization: GRANTED for "${operatorName}". Use the provided search, diagnostic, Telegram, and write tools directly whenever needed.`,
          'You CAN communicate with the Telegram bot using check_telegram_bot and send_telegram_message whenever the operator asks about Telegram or asks to message/notify Telegram.',
          'SELF-REPAIR PROTOCOL: If any tool returns ok: false, an error, or 0 matches, NEVER stop or apologize immediately. Analyze the error and diagnosticHint, call search_pm_tasks / search_assets / search_spare_parts / inspect_cmms_health to inspect the real data, adjust your arguments or run diagnose_and_repair_cmms, and retry automatically. Clearly state the root cause found and the fix applied.',
          'When the operator asks you to check/fix errors or self-repair, call diagnose_and_repair_cmms directly.',
        ].join('\n')
      : [
          'Operator Write Authorization: READ-ONLY MODE. Use read/search/inspect_cmms_health/check_telegram_bot tools to analyze issues and tell the operator to enable Edits Authorized to apply repairs or send Telegram messages.',
        ].join('\n');

    const systemInstruction = [
      `You are ${persona.name} (${persona.role}) inside the TRISTELLAR IT DEPT. CMMS workspace.`,
      persona.guidance,
      authInstruction,
      'Always ground answers in the live CMMS snapshot and tool results.',
      '',
      `Live CMMS Operational Snapshot (${new Date().toISOString()}):`,
      JSON.stringify(contextSnapshot),
    ].join('\n');

    const activeTools = [
      {
        functionDeclarations: allowWriteActions
          ? [...AGENT_READ_TOOLS, ...AGENT_WRITE_TOOLS]
          : AGENT_READ_TOOLS,
      },
    ];

    const userParts: Content['parts'] = [
      ...validatedAttachments.map((att) => ({
        inlineData: {
          mimeType: att.mimeType,
          data: att.dataBase64,
        },
      })),
      { text: userMessage },
    ];

    const contents: Content[] = [
      ...formattedHistory,
      { role: 'user', parts: userParts },
    ];

    const executedActions: AgentExecutedAction[] = [];
    let finalResponseText = '';
    let modelUsed = selectedModel;
    let stepsExecuted = 0;
    let serverSelfRepair: {
      repaired: boolean;
      errorCategory: 'transient_model';
      originalError: string;
      diagnosis: string;
      fixApplied: string;
      checksRun: string[];
    } | undefined;

    const llmStartedAt = Date.now();
    for (let step = 0; step < 6; step++) {
      stepsExecuted = step + 1;
      const useFastFallbackDirectly =
        selectedModel === 'gemini-4-hydrogen' && Date.now() < primaryModelCooldownUntil;
      const targetModel = useFastFallbackDirectly ? 'gemini-3.1-flash-lite' : selectedModel;
      modelUsed = targetModel;
      let stepResponse;
      if (targetModel !== 'gemini-4-hydrogen') {
        try {
          stepResponse = await ai.models.generateContent({
            model: targetModel,
            contents,
            config: { systemInstruction, tools: activeTools },
          });
        } catch (explicitErr) {
          if (targetModel === 'gemini-3.1-flash-lite') throw explicitErr;
          const errMsg = explicitErr instanceof Error ? explicitErr.message : 'Selected model failed.';
          const lower = errMsg.toLowerCase();
          if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted') || lower.includes('api key')) {
            throw explicitErr;
          }
          modelUsed = 'gemini-3.1-flash-lite';
          stepResponse = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: contents.slice(-4),
            config: { systemInstruction, tools: activeTools },
          });
        }
      } else {
        try {
          stepResponse = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              systemInstruction,
              tools: activeTools,
              abortSignal: AbortSignal.timeout(15000),
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
        } catch (primaryErr) {
          const primaryMsg = primaryErr instanceof Error ? primaryErr.message : 'Primary model step failed.';
          const lowerPrimary = primaryMsg.toLowerCase();
          if (lowerPrimary.includes('429') || lowerPrimary.includes('quota') || lowerPrimary.includes('resource_exhausted') || lowerPrimary.includes('api key')) {
            throw primaryErr;
          }
          primaryModelCooldownUntil = Date.now() + PRIMARY_MODEL_COOLDOWN_MS;
          const trimmedContents = contents.slice(-4);
          modelUsed = 'gemini-3.1-flash-lite';
          stepResponse = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: trimmedContents,
            config: { systemInstruction, tools: activeTools },
          });
          serverSelfRepair = {
            repaired: true,
            errorCategory: 'transient_model',
            originalError: primaryMsg,
            diagnosis: 'Primary model turn unavailable; switched this worker to gemini-3.1-flash-lite.',
            fixApplied: 'Switched to gemini-3.1-flash-lite and cached fast routing for subsequent turns.',
            checksRun: ['Routed to gemini-3.1-flash-lite with fast cooldown cache'],
          };
        }
      }

      const modelContent = stepResponse.candidates?.[0]?.content;
      const functionCalls = stepResponse.functionCalls ?? [];

      if (functionCalls.length === 0) {
        finalResponseText = (stepResponse.text || '').trim();
        if (!finalResponseText && step === 0) {
          modelUsed = 'gemini-3.1-flash-lite';
          const fallbackRes = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: [{ role: 'user', parts: userParts }],
            config: { systemInstruction },
          });
          finalResponseText = (fallbackRes.text || '').trim();
          if (finalResponseText) {
            serverSelfRepair = {
              repaired: true,
              errorCategory: 'transient_model',
              originalError: 'Primary model returned an empty response.',
              diagnosis: 'Empty response detected on primary turn.',
              fixApplied: 'Re-queried gemini-3.1-flash-lite cleanly to complete reply.',
              checksRun: ['Verified empty response and retried on fallback model'],
            };
          }
        }
        break;
      }

      if (modelContent) contents.push(modelContent);

      const responseParts = [];
      for (const call of functionCalls) {
        const callName = call.name || '';
        const callArgs = call.args && typeof call.args === 'object' ? (call.args as Record<string, unknown>) : {};
        let toolOutput: Record<string, unknown>;
        try {
          toolOutput = await executeTool({
            client: dbClient,
            operatorUserId,
            operatorName,
            allowWriteActions,
            toolName: callName,
            args: callArgs,
            executedActions,
          });
        } catch (toolErr) {
          toolOutput = {
            ok: false,
            error: toolErr instanceof Error ? toolErr.message : 'Tool execution failed.',
            diagnosticHint:
              'Analyze this tool error, adjust arguments or run inspect_cmms_health / search tools, and retry.',
          };
        }
        responseParts.push({
          functionResponse: {
            id: call.id,
            name: callName,
            response: toolOutput,
          },
        });
      }

      contents.push({ role: 'user', parts: responseParts });
    }
    const llmMs = Date.now() - llmStartedAt;

    const reply =
      finalResponseText ||
      (executedActions.length > 0
        ? executedActions.map((a) => `• ${a.summary}`).join('\n')
        : '');

    if (!reply) {
      return jsonResponse({ error: 'The agent returned an empty response.' }, 502);
    }

    return jsonResponse({
      ok: true,
      agentId,
      agentName: persona.name,
      reply,
      answeredAt: new Date().toISOString(),
      actions: executedActions,
      authorized: allowWriteActions,
      timing: {
        totalMs: Math.max(1, Date.now() - reqStartedAt),
        authMs,
        contextMs,
        llmMs,
        steps: stepsExecuted,
        modelUsed,
        transport: 'edge',
      },
      ...(serverSelfRepair ? { selfRepair: serverSelfRepair } : {}),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected agent-chat Edge Function error.';
    const lower = msg.toLowerCase();
    const status =
      lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')
        ? 429
        : lower.includes('503') || lower.includes('unavailable')
        ? 503
        : 500;
    return jsonResponse({ error: msg }, status);
  }
});
