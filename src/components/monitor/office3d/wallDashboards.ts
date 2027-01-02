import * as THREE from 'three';
import type {
  ActiveModule,
  CmmsDatabase,
  CmmsDelta,
  ItNote,
  MonitorState,
  MonitorStationSnapshot,
  WifiVoucherSubmission,
} from '../../../types/cmms';
import {
  CALENDAR_CATEGORIES,
  CALENDAR_CATEGORY_HEX,
  type CalendarCategoryId,
  type UnifiedCalendarEvent,
  buildUnifiedCalendarEvents,
  getLocalIsoDate,
} from '../../../utils/calendarEvents';

export interface OfficeWallMetrics {
  hasDb: boolean;
  totalAssets: number;
  operationalAssets: number;
  attentionAssets: number;
  retiredAssets: number;
  branchRows: Array<{
    name: string;
    total: number;
    operational: number;
    attention: number;
  }>;
  pmTotal: number;
  pmDone: number;
  pmPending: number;
  pmCompletionPct: number;
  pmQuarters: Array<{ quarter: string; done: number; pending: number }>;
  openTickets: number;
  resolvedTickets: number;
  totalTickets: number;
  totalParts: number;
  urgentParts: number;
  totalDisposal: number;
  forDisposal: number;
  availableVouchers: number;
  usedVouchers: number;
  totalVouchers: number;
  anydeskCount: number;
  cctvCount: number;
  radioCount: number;
  unacknowledgedAlerts: number;
  latestAlerts: Array<{
    title: string;
    severity: string;
    stationName: string;
  }>;
  lastSyncAt: string | null;
  syncStatus: string;
  snapshots: MonitorStationSnapshot[];
  calendarEvents: UnifiedCalendarEvent[];
  monthlyPriorities: MonthlyPrioritySummary;
}

export interface MonthlyPriorityEntry {
  title: string;
  meta: string;
  tag: string;
  accent: string;
}

export interface MonthlyPrioritySummary {
  monthLabel: string;
  quarterLabel: string;
  daysRemaining: number;
  urgentTotal: number;
  urgentItems: MonthlyPriorityEntry[];
  pmDueTotal: number;
  pmScopeLabel: string;
  monthPmDone: number;
  monthPmTotal: number;
  pmItems: MonthlyPriorityEntry[];
  notesAndTicketsTotal: number;
  ticketAndNoteItems: MonthlyPriorityEntry[];
}

const EMPTY_CMMS_FALLBACK: CmmsDatabase = {
  version: 1,
  updatedAt: '',
  assets: [],
  maintenanceTasks: [],
  spareParts: [],
  disposalItems: [],
  anydeskEntries: [],
  cctvEntries: [],
  radioEntries: [],
  wifiAuthorizedDevices: [],
  wifiVouchers: [],
  helpdeskReports: [],
  helpdeskTickets: [],
  googleSheetLinks: [],
  assetBundles: [],
};

export function computeOfficeWallMetrics(
  db: CmmsDatabase | null | undefined,
  deltas: CmmsDelta[],
  monitorState: MonitorState | null,
  snapshots: MonitorStationSnapshot[],
  voucherSubmissions: WifiVoucherSubmission[] = [],
  itNotes: ItNote[] = []
): OfficeWallMetrics {
  const hasDb = Boolean(db);
  const assets = db?.assets ?? [];
  const tasks = db?.maintenanceTasks ?? [];
  const tickets = db?.helpdeskTickets ?? [];
  const parts = db?.spareParts ?? [];
  const disposals = db?.disposalItems ?? [];
  const vouchers = db?.wifiVouchers ?? [];

  let operationalAssets = 0;
  let attentionAssets = 0;
  let retiredAssets = 0;
  const branchMap = new Map<
    string,
    { name: string; total: number; operational: number; attention: number }
  >();

  for (const a of assets) {
    const status = a.operationalStatus || 'OPERATIONAL';
    if (status === 'OPERATIONAL') operationalAssets += 1;
    else if (status === 'RETIRED') retiredAssets += 1;
    else attentionAssets += 1;

    const branchName = (a.branchLocation || 'Unassigned').trim() || 'Unassigned';
    const entry = branchMap.get(branchName) || {
      name: branchName,
      total: 0,
      operational: 0,
      attention: 0,
    };
    entry.total += 1;
    if (status === 'OPERATIONAL') entry.operational += 1;
    else if (status !== 'RETIRED') entry.attention += 1;
    branchMap.set(branchName, entry);
  }

  const branchRows = Array.from(branchMap.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  let pmDone = 0;
  let pmPending = 0;
  const quarterOrder = ['Q1', 'Q2', 'Q3', 'Q4'];
  const qMap = new Map<string, { done: number; pending: number }>();
  for (const q of quarterOrder) qMap.set(q, { done: 0, pending: 0 });

  for (const t of tasks) {
    const done = t.status === 'Done';
    if (done) pmDone += 1;
    else pmPending += 1;
    const qKey = quarterOrder.includes(t.quarter) ? t.quarter : 'Q1';
    const bucket = qMap.get(qKey)!;
    if (done) bucket.done += 1;
    else bucket.pending += 1;
  }

  const pmTotal = pmDone + pmPending;
  const pmCompletionPct = pmTotal > 0 ? Math.round((pmDone / pmTotal) * 100) : 0;
  const pmQuarters = quarterOrder.map((quarter) => ({
    quarter,
    ...(qMap.get(quarter) || { done: 0, pending: 0 }),
  }));

  let openTickets = 0;
  let resolvedTickets = 0;
  for (const tk of tickets) {
    const st = String(tk.status || '').toLowerCase();
    if (st === 'done' || st === 'resolved' || st === 'closed') resolvedTickets += 1;
    else openTickets += 1;
  }

  const urgentParts = parts.filter(
    (p) => Boolean(p.isUrgent) || Number(p.stockLeft ?? 0) <= 2
  ).length;
  const forDisposal = disposals.filter(
    (d) => d.status === 'For Disposal' || d.status === 'Defective'
  ).length;

  const availableVouchers = vouchers.filter((v) => v.status === 'Available').length;
  const usedVouchers = vouchers.filter((v) => v.status === 'Used').length;

  const unackDeltas = deltas.filter((d) => d.status === 'unacknowledged');
  const latestSource = unackDeltas.length > 0 ? unackDeltas : deltas;
  const latestAlerts = latestSource.slice(0, 4).map((d) => ({
    title: d.title,
    severity: d.severity,
    stationName: (d.category || d.sourceTable || 'CMMS').replace(/[_-]+/g, ' ').toUpperCase(),
  }));

  const calendarEvents = buildUnifiedCalendarEvents({
    db: db ?? EMPTY_CMMS_FALLBACK,
    voucherSubmissions,
    itNotes,
    cmmsDeltas: deltas,
  });

  // Build live Monthly Priority Wall data strictly from current CMMS records
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonthIdx = now.getMonth();
  const curMonthPrefix = `${curYear}-${String(curMonthIdx + 1).padStart(2, '0')}`;
  const todayIso = getLocalIsoDate(now);
  const fullMonthName = now.toLocaleString('en-US', { month: 'long' });
  const shortMonthName = now.toLocaleString('en-US', { month: 'short' });
  const monthRegex = new RegExp(`\\b(${fullMonthName}|${shortMonthName})\\b`, 'i');
  const currentQuarter = `Q${Math.floor(curMonthIdx / 3) + 1}`;
  const daysInMonth = new Date(curYear, curMonthIdx + 1, 0).getDate();
  const daysRemaining = Math.max(0, daysInMonth - now.getDate());

  const severityRank: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  const urgentPool: MonthlyPriorityEntry[] = [];

  for (const d of [...unackDeltas].sort(
    (a, b) => (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3)
  )) {
    if (d.severity !== 'critical' && d.severity !== 'warning') continue;
    const isCrit = d.severity === 'critical';
    urgentPool.push({
      title: d.title || 'Unacknowledged Alert',
      meta: `${(d.category || d.sourceTable || 'CMMS').replace(/[_-]+/g, ' ')} · Pending review`,
      tag: isCrit ? 'CRIT' : 'ALERT',
      accent: isCrit ? '#f87171' : '#fb923c',
    });
  }

  const assetStatusRank: Record<string, number> = { DOWN: 0, MAINTENANCE: 1, DEGRADED: 2 };
  const flaggedAssets = assets
    .filter((a) => a.operationalStatus && a.operationalStatus !== 'OPERATIONAL' && a.operationalStatus !== 'RETIRED')
    .sort(
      (a, b) =>
        (assetStatusRank[a.operationalStatus] ?? 9) -
        (assetStatusRank[b.operationalStatus] ?? 9)
    );
  for (const a of flaggedAssets) {
    const isDown = a.operationalStatus === 'DOWN';
    const isMaint = a.operationalStatus === 'MAINTENANCE';
    urgentPool.push({
      title: (a.equipmentName || a.model || a.assetCode || 'Unnamed Asset').trim(),
      meta: `${a.assetCode || 'No code'} · ${(a.branchLocation || 'Unassigned').trim()}${
        a.assignedTo ? ` · ${a.assignedTo.trim()}` : ''
      }`,
      tag: isDown ? 'DOWN' : isMaint ? 'MAINT' : 'DEGR',
      accent: isDown ? '#f87171' : isMaint ? '#fbbf24' : '#fb923c',
    });
  }

  const lowParts = parts
    .filter((p) => Boolean(p.isUrgent) || Number(p.stockLeft ?? 0) <= 2)
    .sort((a, b) => Number(b.isUrgent) - Number(a.isUrgent) || (a.stockLeft ?? 0) - (b.stockLeft ?? 0));
  for (const p of lowParts) {
    const out = Number(p.stockLeft ?? 0) <= 0;
    urgentPool.push({
      title: (p.item || p.description || 'Spare Part').trim(),
      meta: `Stock ${p.stockLeft ?? 0} · Req ${p.requestQuantity ?? 1}${p.type ? ` · ${p.type}` : ''}`,
      tag: out ? 'OUT' : 'PART',
      accent: out ? '#f87171' : '#fbbf24',
    });
  }

  const isDateInMonth = (val?: string) => Boolean(val && val.trim().startsWith(curMonthPrefix));
  const isOverdueDate = (val?: string) =>
    Boolean(val && /^\d{4}-\d{2}-\d{2}/.test(val.trim()) && val.trim().slice(0, 10) < todayIso);

  const pendingTasks = tasks
    .filter((t) => t.status !== 'Done')
    .sort((a, b) => {
      const rank = (t: typeof a) => {
        if (isOverdueDate(t.scheduledDate)) return 0;
        if (isDateInMonth(t.scheduledDate)) return 1;
        if (t.quarter === currentQuarter && (!t.year || t.year === curYear)) return 2;
        return 3;
      };
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      return (a.scheduledDate || '9999-99-99').localeCompare(b.scheduledDate || '9999-99-99');
    });

  const pmPool: MonthlyPriorityEntry[] = pendingTasks.map((t) => {
    const overdue = isOverdueDate(t.scheduledDate);
    const inMonth = isDateInMonth(t.scheduledDate);
    return {
      title: (t.equipmentName || t.assetCode || 'Scheduled PM').trim(),
      meta: `${(t.branchLocation || 'Unassigned').trim()} · ${
        t.scheduledDate ? t.scheduledDate.slice(0, 10) : `${t.quarter} ${t.year || curYear}`
      } · ${t.technician || 'IT'}`,
      tag: overdue ? 'LATE' : inMonth ? 'DUE' : t.quarter || 'PM',
      accent: overdue ? '#f87171' : inMonth ? '#fbbf24' : '#38bdf8',
    };
  });

  const monthScopedTasks = tasks.filter(
    (t) => isDateInMonth(t.scheduledDate) || isDateInMonth(t.actualDate)
  );
  const quarterScopedTasks = tasks.filter(
    (t) => t.quarter === currentQuarter && (!t.year || t.year === curYear)
  );
  let pmScopeLabel = 'MONTH';
  let scopedTasks = monthScopedTasks;
  if (monthScopedTasks.length === 0 && quarterScopedTasks.length > 0) {
    pmScopeLabel = currentQuarter;
    scopedTasks = quarterScopedTasks;
  } else if (monthScopedTasks.length === 0) {
    pmScopeLabel = 'OVERALL';
    scopedTasks = tasks;
  }
  const monthPmTotal = scopedTasks.length;
  const monthPmDone = scopedTasks.filter((t) => t.status === 'Done').length;
  const monthOrOverduePending = pendingTasks.filter(
    (t) => isOverdueDate(t.scheduledDate) || isDateInMonth(t.scheduledDate)
  ).length;
  const pmDueTotal =
    monthOrOverduePending > 0
      ? monthOrOverduePending
      : Math.max(0, monthPmTotal - monthPmDone) || pendingTasks.length;

  const sortedNotes = [...itNotes].sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    const aMonthHit = monthRegex.test(`${a.title} ${a.content}`) ? 1 : 0;
    const bMonthHit = monthRegex.test(`${b.title} ${b.content}`) ? 1 : 0;
    if (bMonthHit !== aMonthHit) return bMonthHit - aMonthHit;
    const aCur = isDateInMonth(a.updatedAt) || isDateInMonth(a.createdAt) ? 1 : 0;
    const bCur = isDateInMonth(b.updatedAt) || isDateInMonth(b.createdAt) ? 1 : 0;
    if (bCur !== aCur) return bCur - aCur;
    return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
  });

  const noteEntries: MonthlyPriorityEntry[] = sortedNotes.map((n) => {
    const mentionsMonth = monthRegex.test(`${n.title} ${n.content}`);
    return {
      title: (n.title || n.content || 'IT Note').trim(),
      meta: `${(n.branchLocation || 'All Branches').trim()} · ${n.category}${
        n.author ? ` · ${n.author}` : ''
      }`,
      tag: n.pinned ? 'PIN' : mentionsMonth ? shortMonthName.toUpperCase() : 'NOTE',
      accent: n.pinned ? '#fbbf24' : mentionsMonth ? '#34d399' : '#c084fc',
    };
  });

  const openTicketEntries: MonthlyPriorityEntry[] = tickets
    .filter((tk) => {
      const st = String(tk.status || '').toLowerCase();
      return st !== 'done' && st !== 'resolved' && st !== 'closed';
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.ticketNo ?? 0) - (a.ticketNo ?? 0))
    .map((tk) => ({
      title: (tk.description || tk.natureOfWork || `Ticket #${tk.ticketNo}`).trim(),
      meta: `#${tk.ticketNo} · ${(tk.branchLocation || 'Unassigned').trim()} · ${
        tk.attendedBy || tk.status || 'Open'
      }`,
      tag: 'TKT',
      accent: '#38bdf8',
    }));

  // Surface top pinned/monthly notes alongside active open tickets
  const primaryNotes = noteEntries.slice(0, 3);
  const primaryTickets = openTicketEntries.slice(0, 3);
  const combinedNotesTickets = [
    ...primaryNotes,
    ...primaryTickets,
    ...noteEntries.slice(3),
    ...openTicketEntries.slice(3),
  ].slice(0, 5);

  const monthlyPriorities: MonthlyPrioritySummary = {
    monthLabel: `${fullMonthName.toUpperCase()} ${curYear}`,
    quarterLabel: `${currentQuarter} ${curYear}`,
    daysRemaining,
    urgentTotal: urgentPool.length,
    urgentItems: urgentPool.slice(0, 5),
    pmDueTotal,
    pmScopeLabel,
    monthPmDone,
    monthPmTotal,
    pmItems: pmPool.slice(0, 5),
    notesAndTicketsTotal: noteEntries.length + openTicketEntries.length,
    ticketAndNoteItems: combinedNotesTickets,
  };

  return {
    hasDb,
    totalAssets: assets.length,
    operationalAssets,
    attentionAssets,
    retiredAssets,
    branchRows,
    pmTotal,
    pmDone,
    pmPending,
    pmCompletionPct,
    pmQuarters,
    openTickets,
    resolvedTickets,
    totalTickets: tickets.length,
    totalParts: parts.length,
    urgentParts,
    totalDisposal: disposals.length,
    forDisposal,
    availableVouchers,
    usedVouchers,
    totalVouchers: vouchers.length,
    anydeskCount: db?.anydeskEntries.length ?? 0,
    cctvCount: db?.cctvEntries.length ?? 0,
    radioCount: db?.radioEntries.length ?? 0,
    unacknowledgedAlerts: unackDeltas.length,
    latestAlerts,
    lastSyncAt: monitorState?.lastCheckedAt ?? null,
    syncStatus: monitorState?.lastSyncStatus ?? 'idle',
    snapshots,
    calendarEvents,
    monthlyPriorities,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawScreenBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  accentHex: string
) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#070e1c');
  grad.addColorStop(1, '#0b1528');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural telemetry grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < w; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 0; gy < h; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Top accent bar
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, w, 5);
}

function drawMainOpsWallboard(
  canvas: HTMLCanvasElement,
  m: OfficeWallMetrics,
  _nowMs?: number,
  christmasMode = true
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  drawScreenBackdrop(ctx, w, h, christmasMode ? '#dc2626' : '#0ea5e9');

  // Header
  ctx.fillStyle = christmasMode ? '#fca5a5' : '#38bdf8';
  ctx.font = '700 16px monospace';
  ctx.fillText(christmasMode ? 'TRISTELLAR CMMS · ❄ HOLIDAY EDITION' : 'TRISTELLAR CMMS', 28, 36);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('OPERATIONS COMMAND DASHBOARD', 28, 66);

  if (christmasMode) {
    drawRoundedRect(ctx, w - 350, 24, 158, 34, 8);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
    ctx.fill();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fecaca';
    ctx.font = '700 13px monospace';
    ctx.fillText('❄ MERRY XMAS', w - 336, 46);
  }

  const timeLabel = new Date().toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  const liveLabel = `LIVE · ${timeLabel}`;
  drawRoundedRect(ctx, w - 180, 24, 152, 34, 8);
  ctx.fillStyle = m.unacknowledgedAlerts > 0 ? 'rgba(249, 115, 22, 0.2)' : 'rgba(16, 185, 129, 0.2)';
  ctx.fill();
  ctx.strokeStyle = m.unacknowledgedAlerts > 0 ? '#f97316' : '#10b981';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = m.unacknowledgedAlerts > 0 ? '#fdba74' : '#6ee7b7';
  ctx.font = '700 15px monospace';
  ctx.fillText(liveLabel, w - 162, 46);

  // 4 Top KPI Cards
  const kpis = [
    {
      label: 'TOTAL ASSETS',
      value: m.hasDb ? String(m.totalAssets) : '--',
      sub: m.hasDb ? `${m.operationalAssets} OK · ${m.attentionAssets} ATTN` : 'SYNCING DB',
      accent: '#38bdf8',
    },
    {
      label: 'PM SCHEDULE',
      value: m.hasDb ? `${m.pmCompletionPct}%` : '--',
      sub: m.hasDb ? `${m.pmDone}/${m.pmTotal} COMPLETED` : 'SYNCING PM',
      accent: '#f97316',
    },
    {
      label: 'HELPDESK',
      value: m.hasDb ? String(m.openTickets) : '--',
      sub: m.hasDb ? `OPEN · ${m.resolvedTickets} RESOLVED` : 'SYNCING TICKETS',
      accent: '#10b981',
    },
    {
      label: 'DELTA ALERTS',
      value: String(m.unacknowledgedAlerts),
      sub: m.unacknowledgedAlerts > 0 ? 'NEEDS TRIAGE' : 'ALL STATIONS CLEAR',
      accent: m.unacknowledgedAlerts > 0 ? '#f43f5e' : '#34d399',
    },
  ];

  const cardY = 88;
  const cardH = 122;
  const gap = 16;
  const cardW = (w - 56 - gap * 3) / 4;

  kpis.forEach((kpi, idx) => {
    const cx = 28 + idx * (cardW + gap);
    drawRoundedRect(ctx, cx, cardY, cardW, cardH, 10);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = kpi.accent;
    ctx.fillRect(cx + 12, cardY + 14, 4, 20);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px monospace';
    ctx.fillText(kpi.label, cx + 24, cardY + 29);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 40px system-ui, -apple-system, sans-serif';
    ctx.fillText(kpi.value, cx + 16, cardY + 80);

    ctx.fillStyle = kpi.accent;
    ctx.font = '600 13px monospace';
    ctx.fillText(fitText(ctx, kpi.sub, cardW - 28), cx + 16, cardY + 106);
  });

  // Bottom Left Panel: Fleet by Branch
  const panelY = 230;
  const panelH = h - panelY - 24;
  const leftW = 492;
  drawRoundedRect(ctx, 28, panelY, leftW, panelH, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 15px monospace';
  ctx.fillText('FLEET HEALTH BY BRANCH', 46, panelY + 30);

  const branches =
    m.branchRows.length > 0
      ? m.branchRows
      : [
          { name: 'Main Office', total: 1, operational: 1, attention: 0 },
          { name: 'Awaiting Data', total: 0, operational: 0, attention: 0 },
        ];
  const maxBranchTotal = Math.max(1, ...branches.map((b) => b.total));

  branches.slice(0, 5).forEach((branch, idx) => {
    const rowY = panelY + 54 + idx * 40;
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 14px system-ui, -apple-system, sans-serif';
    ctx.fillText(fitText(ctx, branch.name, 140), 46, rowY + 16);

    const barX = 196;
    const barW = 236;
    drawRoundedRect(ctx, barX, rowY + 3, barW, 16, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fill();

    if (branch.total > 0) {
      const opW = Math.round((branch.operational / maxBranchTotal) * barW);
      const attW = Math.round((branch.attention / maxBranchTotal) * barW);
      if (opW > 0) {
        ctx.fillStyle = '#0ea5e9';
        ctx.fillRect(barX, rowY + 3, opW, 16);
      }
      if (attW > 0) {
        ctx.fillStyle = '#f97316';
        ctx.fillRect(barX + opW, rowY + 3, attW, 16);
      }
    }

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 14px monospace';
    ctx.fillText(String(branch.total), barX + barW + 14, rowY + 16);
  });

  // Bottom Right Panel: Quarterly PM Schedule
  const rightX = 28 + leftW + 18;
  const rightW = w - rightX - 28;
  drawRoundedRect(ctx, rightX, panelY, rightW, panelH, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 15px monospace';
  ctx.fillText('QUARTERLY PM COMPLETION', rightX + 18, panelY + 30);

  m.pmQuarters.forEach((q, idx) => {
    const rowY = panelY + 60 + idx * 46;
    const total = q.done + q.pending;
    const pct = total > 0 ? Math.round((q.done / total) * 100) : 0;

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 16px monospace';
    ctx.fillText(q.quarter, rightX + 18, rowY + 18);

    const barX = rightX + 66;
    const barW = rightW - 180;
    drawRoundedRect(ctx, barX, rowY + 4, barW, 18, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fill();

    if (total > 0) {
      const doneW = Math.max(pct > 0 ? 6 : 0, Math.round((q.done / total) * barW));
      ctx.fillStyle = pct >= 80 ? '#10b981' : '#f97316';
      ctx.fillRect(barX, rowY + 4, doneW, 18);
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 14px monospace';
    ctx.fillText(`${q.done}/${total} (${pct}%)`, barX + barW + 12, rowY + 18);
  });
}

function drawInfraWifiWallboard(canvas: HTMLCanvasElement, m: OfficeWallMetrics) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  drawScreenBackdrop(ctx, w, h, '#22d3ee');

  ctx.fillStyle = '#22d3ee';
  ctx.font = '700 15px monospace';
  ctx.fillText('INFRASTRUCTURE & INVENTORY', 24, 34);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('WI-FI, SPARES & COMMS', 24, 64);

  // Wi-Fi Voucher Card
  drawRoundedRect(ctx, 24, 84, w - 48, 148, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 14px monospace';
  ctx.fillText('GUEST WI-FI PORTAL VOUCHERS', 42, 112);

  ctx.fillStyle = '#22d3ee';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(m.hasDb ? `${m.availableVouchers}` : '--', 42, 162);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px monospace';
  ctx.fillText('AVAILABLE', 42, 184);

  ctx.fillStyle = '#f97316';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(m.hasDb ? `${m.usedVouchers}` : '--', 250, 162);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px monospace';
  ctx.fillText('USED', 250, 184);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(m.hasDb ? `${m.totalVouchers}` : '--', 450, 162);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px monospace';
  ctx.fillText('TOTAL POOL', 450, 184);

  // Segmented bar for vouchers
  const barX = 42;
  const barW = w - 84;
  drawRoundedRect(ctx, barX, 200, barW, 16, 5);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  if (m.totalVouchers > 0) {
    const availW = Math.round((m.availableVouchers / m.totalVouchers) * barW);
    const usedW = Math.max(0, barW - availW);
    ctx.fillStyle = '#06b6d4';
    ctx.fillRect(barX, 200, availW, 16);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(barX + availW, 200, usedW, 16);
  }

  // Middle row: Spare Parts & Disposal
  const midY = 250;
  const halfW = (w - 64) / 2;

  drawRoundedRect(ctx, 24, midY, halfW, 118, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = m.urgentParts > 0 ? 'rgba(245, 158, 11, 0.65)' : 'rgba(51, 65, 85, 0.95)';
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 14px monospace';
  ctx.fillText('SPARE PARTS STOCK', 42, midY + 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(m.hasDb ? String(m.totalParts) : '--', 42, midY + 76);
  ctx.fillStyle = m.urgentParts > 0 ? '#fbbf24' : '#34d399';
  ctx.font = '700 14px monospace';
  ctx.fillText(
    m.urgentParts > 0 ? `${m.urgentParts} URGENT RESTOCK` : 'STOCK LEVELS OK',
    42,
    midY + 102
  );

  const rightBoxX = 24 + halfW + 16;
  drawRoundedRect(ctx, rightBoxX, midY, halfW, 118, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 14px monospace';
  ctx.fillText('DISPOSAL & RETIREMENT', rightBoxX + 18, midY + 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px system-ui, -apple-system, sans-serif';
  ctx.fillText(m.hasDb ? String(m.forDisposal) : '--', rightBoxX + 18, midY + 76);
  ctx.fillStyle = '#fb923c';
  ctx.font = '700 14px monospace';
  ctx.fillText(`FOR DISPOSAL (${m.totalDisposal} LOGGED)`, rightBoxX + 18, midY + 102);

  // Bottom row: Comms tiles
  const botY = 386;
  const tileW = (w - 80) / 3;
  const comms = [
    { label: 'ANYDESK', val: m.anydeskCount, color: '#a78bfa' },
    { label: 'CCTV NODES', val: m.cctvCount, color: '#38bdf8' },
    { label: 'RADIOS', val: m.radioCount, color: '#34d399' },
  ];
  comms.forEach((c, idx) => {
    const tx = 24 + idx * (tileW + 16);
    drawRoundedRect(ctx, tx, botY, tileW, 102, 10);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
    ctx.stroke();

    ctx.fillStyle = c.color;
    ctx.font = '700 14px monospace';
    ctx.fillText(c.label, tx + 16, botY + 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 34px system-ui, -apple-system, sans-serif';
    ctx.fillText(m.hasDb ? String(c.val) : '--', tx + 16, botY + 78);
  });
}

function drawTriageAlertsWallboard(canvas: HTMLCanvasElement, m: OfficeWallMetrics) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  drawScreenBackdrop(ctx, w, h, m.unacknowledgedAlerts > 0 ? '#f97316' : '#10b981');

  ctx.fillStyle = '#fb923c';
  ctx.font = '700 15px monospace';
  ctx.fillText('AI MONITOR & HELPDESK TELEMETRY', 26, 34);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('AGENT HEALTH & LIVE TRIAGE', 26, 64);

  // Agent Status 3x2 Matrix
  const cardW = (w - 52 - 24) / 3;
  const cardH = 82;
  const stations = m.snapshots.slice(0, 6);
  stations.forEach((st, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const sx = 26 + col * (cardW + 12);
    const sy = 84 + row * (cardH + 12);

    const statusColor =
      st.status === 'Needs Triage'
        ? '#f43f5e'
        : st.status === 'New Deltas'
        ? '#f97316'
        : '#10b981';

    drawRoundedRect(ctx, sx, sy, cardW, cardH, 8);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fill();
    ctx.strokeStyle = st.unacknowledgedCount > 0 ? statusColor : 'rgba(51, 65, 85, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Status dot
    ctx.fillStyle = statusColor;
    ctx.beginPath();
    ctx.arc(sx + 18, sy + 24, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(fitText(ctx, st.name, cardW - 40), sx + 32, sy + 29);

    ctx.fillStyle = statusColor;
    ctx.font = '700 13px monospace';
    ctx.fillText(
      st.unacknowledgedCount > 0 ? `${st.unacknowledgedCount} ALERTS · ${st.status.toUpperCase()}` : 'IDLE · NOMINAL',
      sx + 14,
      sy + 60
    );
  });

  // Live Alert Stream Panel
  const feedY = 276;
  const feedH = h - feedY - 22;
  drawRoundedRect(ctx, 26, feedY, w - 52, feedH, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 14px monospace';
  ctx.fillText(
    `LIVE DELTA STREAM (${m.unacknowledgedAlerts} UNACKNOWLEDGED · ${m.openTickets} OPEN TICKETS)`,
    44,
    feedY + 28
  );

  if (m.latestAlerts.length === 0) {
    ctx.fillStyle = '#34d399';
    ctx.font = '600 16px system-ui, -apple-system, sans-serif';
    ctx.fillText('All CMMS stations synchronized — zero pending deltas.', 44, feedY + 78);
  } else {
    m.latestAlerts.slice(0, 4).forEach((al, idx) => {
      const ly = feedY + 56 + idx * 38;
      const sevColor =
        al.severity === 'critical'
          ? '#f43f5e'
          : al.severity === 'warning'
          ? '#f97316'
          : '#38bdf8';

      ctx.fillStyle = sevColor;
      ctx.fillRect(44, ly - 10, 8, 16);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 12px monospace';
      ctx.fillText(fitText(ctx, al.stationName, 145), 62, ly + 3);

      ctx.fillStyle = '#f1f5f9';
      ctx.font = '600 14px system-ui, -apple-system, sans-serif';
      ctx.fillText(fitText(ctx, al.title, w - 280), 216, ly + 3);
    });
  }
}

function drawOperationsCalendarWallboard(
  canvas: HTMLCanvasElement,
  m: OfficeWallMetrics,
  nowMs = performance.now(),
  christmasMode = true
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  drawScreenBackdrop(ctx, w, h, christmasMode ? '#dc2626' : '#6366f1');

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const todayStr = getLocalIsoDate(now);
  const todayMidnightMs = new Date(year, month, now.getDate()).getTime();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const monthName = now
    .toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    .toUpperCase();
  const timeWithSec = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  // Group events by YYYY-MM-DD and tally month categories
  const byDate = new Map<string, UnifiedCalendarEvent[]>();
  const monthCounts: Record<CalendarCategoryId, number> = {
    pm_done: 0,
    pm_pending: 0,
    activity: 0,
    helpdesk: 0,
    assets: 0,
    disposal: 0,
    wifi: 0,
    notes: 0,
    alerts: 0,
  };
  let monthEventTotal = 0;

  for (const ev of m.calendarEvents) {
    const arr = byDate.get(ev.date);
    if (arr) arr.push(ev);
    else byDate.set(ev.date, [ev]);

    if (ev.date.startsWith(monthPrefix)) {
      monthCounts[ev.category] = (monthCounts[ev.category] ?? 0) + 1;
      monthEventTotal += 1;
    }
  }

  // Header
  ctx.fillStyle = christmasMode ? '#fca5a5' : '#818cf8';
  ctx.font = '700 15px monospace';
  ctx.fillText(
    christmasMode
      ? `SYNCED CMMS TIMELINE · ❄ HOLIDAY OPS · ${timeWithSec}`
      : `SYNCED CMMS TIMELINE · LIVE ${timeWithSec}`,
    26,
    34
  );

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(`LIVE CALENDAR · ${monthName}`, 26, 64);

  const pulseAlpha = 0.55 + 0.45 * Math.sin(nowMs * 0.005);
  const badgeText = `${monthEventTotal} THIS MO · ${m.calendarEvents.length} TOTAL`;
  drawRoundedRect(ctx, w - 310, 24, 284, 36, 8);
  ctx.fillStyle = 'rgba(99, 102, 241, 0.22)';
  ctx.fill();
  ctx.strokeStyle = '#818cf8';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Live indicator dot on badge
  ctx.fillStyle = `rgba(52, 211, 153, ${pulseAlpha.toFixed(2)})`;
  ctx.beginPath();
  ctx.arc(w - 292, 42, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#c7d2fe';
  ctx.font = '700 14px monospace';
  ctx.fillText(fitText(ctx, badgeText, 244), w - 278, 47);

  // Left Calendar Grid Panel
  const gridX = 26;
  const gridY = 82;
  const gridW = 582;
  const gridH = h - gridY - 22;
  drawRoundedRect(ctx, gridX, gridY, gridW, gridH, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const colW = (gridW - 24) / 7;
  weekdays.forEach((wd, idx) => {
    ctx.fillStyle = idx === 0 || idx === 6 ? '#94a3b8' : '#cbd5e1';
    ctx.font = '700 12px monospace';
    ctx.fillText(wd, gridX + 18 + idx * colW + 18, gridY + 24);
  });

  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();
  const pad = (n: number) => String(n).padStart(2, '0');

  const cells: Array<{ dateStr: string; dayNum: number; inMonth: boolean }> = [];
  for (let i = startWeekday - 1; i >= 0; i -= 1) {
    const d = daysInPrevMonth - i;
    const prevM = month === 0 ? 12 : month;
    const prevY = month === 0 ? year - 1 : year;
    cells.push({ dateStr: `${prevY}-${pad(prevM)}-${pad(d)}`, dayNum: d, inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      dateStr: `${year}-${pad(month + 1)}-${pad(d)}`,
      dayNum: d,
      inMonth: true,
    });
  }
  let nextDay = 1;
  while (cells.length < 42) {
    const nextM = month === 11 ? 1 : month + 2;
    const nextY = month === 11 ? year + 1 : year;
    cells.push({
      dateStr: `${nextY}-${pad(nextM)}-${pad(nextDay)}`,
      dayNum: nextDay,
      inMonth: false,
    });
    nextDay += 1;
  }

  const rowH = (gridH - 42) / 6;
  cells.forEach((cell, idx) => {
    const r = Math.floor(idx / 7);
    const c = idx % 7;
    const cx = gridX + 12 + c * colW;
    const cy = gridY + 34 + r * rowH;
    const isToday = cell.dateStr === todayStr;
    const dayEvents = byDate.get(cell.dateStr) || [];

    drawRoundedRect(ctx, cx + 2, cy + 2, colW - 4, rowH - 4, 6);
    ctx.fillStyle = isToday
      ? `rgba(14, 165, 233, ${(0.18 + 0.1 * Math.sin(nowMs * 0.004)).toFixed(2)})`
      : cell.inMonth
      ? 'rgba(30, 41, 59, 0.72)'
      : 'rgba(15, 23, 42, 0.45)';
    ctx.fill();
    ctx.strokeStyle = isToday
      ? '#38bdf8'
      : dayEvents.length > 0 && cell.inMonth
      ? 'rgba(100, 116, 139, 0.7)'
      : 'rgba(30, 41, 59, 0.9)';
    ctx.lineWidth = isToday ? 2 : 1;
    ctx.stroke();

    ctx.fillStyle = isToday ? '#38bdf8' : cell.inMonth ? '#f1f5f9' : '#475569';
    ctx.font = isToday ? '800 13px monospace' : '700 13px monospace';
    ctx.fillText(String(cell.dayNum), cx + 8, cy + 19);

    if (isToday) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 9px monospace';
      ctx.fillText('NOW', cx + colW - 28, cy + 16);
    } else if (dayEvents.length > 0) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 11px monospace';
      ctx.fillText(String(dayEvents.length), cx + colW - 20, cy + 18);
    }

    if (dayEvents.length > 0) {
      const seenCats: CalendarCategoryId[] = [];
      for (const ev of dayEvents) {
        if (!seenCats.includes(ev.category)) seenCats.push(ev.category);
        if (seenCats.length >= 4) break;
      }
      const barW = Math.min(15, Math.floor((colW - 18) / seenCats.length) - 2);
      seenCats.forEach((cat, bIdx) => {
        ctx.fillStyle = CALENDAR_CATEGORY_HEX[cat] || '#38bdf8';
        ctx.fillRect(cx + 8 + bIdx * (barW + 3), cy + rowH - 13, barW, 6);
      });
    }
  });

  // Right Panel: Category Legend + Live Scrolling Upcoming PM & Team Events
  const rightX = gridX + gridW + 16;
  const rightW = w - rightX - 26;

  // Legend box
  drawRoundedRect(ctx, rightX, gridY, rightW, 126, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 13px monospace';
  ctx.fillText('SYNCED MONTH LAYERS', rightX + 16, gridY + 23);

  const halfCol = (rightW - 36) / 2;
  CALENDAR_CATEGORIES.forEach((cat, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const lx = rightX + 16 + col * (halfCol + 6);
    const ly = gridY + 44 + row * 21;

    ctx.fillStyle = CALENDAR_CATEGORY_HEX[cat.id];
    ctx.fillRect(lx, ly - 9, 10, 10);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 12px monospace';
    ctx.fillText(fitText(ctx, cat.shortTag, 44), lx + 16, ly);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 12px monospace';
    ctx.fillText(String(monthCounts[cat.id] ?? 0), lx + halfCol - 28, ly);
  });

  // Live Scrolling Upcoming PM & Team Events Viewport
  const agendaY = gridY + 138;
  const agendaH = h - agendaY - 22;
  drawRoundedRect(ctx, rightX, agendaY, rightW, agendaH, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 13px monospace';
  ctx.fillText('UPCOMING PM & TEAM FEED', rightX + 16, agendaY + 23);

  // Live ticker label on header right
  ctx.fillStyle = '#34d399';
  ctx.font = '700 11px monospace';
  ctx.fillText('LIVE SCROLL', rightX + rightW - 94, agendaY + 23);

  // Prioritize upcoming/today PM tasks and team events; backfill recent events so list stays informative
  const upcomingOrToday = [...m.calendarEvents]
    .filter((ev) => ev.date >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date));
  const recentPast = [...m.calendarEvents]
    .filter((ev) => ev.date < todayStr)
    .sort((a, b) => b.date.localeCompare(a.date));

  const combinedFeed = [
    ...upcomingOrToday.slice(0, 18),
    ...recentPast.slice(0, Math.max(0, 12 - upcomingOrToday.length)),
  ];

  const listTop = agendaY + 34;
  const listH = agendaH - 42;

  if (combinedFeed.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '600 14px system-ui, -apple-system, sans-serif';
    ctx.fillText('No dated PM tasks or team events synced yet.', rightX + 16, listTop + 34);
    return;
  }

  const rowStep = 44;
  const totalHeight = combinedFeed.length * rowStep;
  const shouldScroll = totalHeight > listH;
  const scrollOffset = shouldScroll ? ((nowMs / 1000) * 22) % totalHeight : 0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rightX + 8, listTop, rightW - 22, listH);
  ctx.clip();

  const renderPass = (baseY: number) => {
    combinedFeed.forEach((ev, idx) => {
      const iy = baseY + idx * rowStep;
      if (iy + rowStep < listTop - 6 || iy > listTop + listH + 6) return;

      const colorHex = CALENDAR_CATEGORY_HEX[ev.category] || '#38bdf8';
      const isEvToday = ev.date === todayStr;
      const [evY, evM, evD] = ev.date.split('-').map(Number);
      const evMs = new Date(evY || year, (evM || 1) - 1, evD || 1).getTime();
      const diffDays = Math.round((evMs - todayMidnightMs) / 86400000);
      const relTag =
        diffDays === 0
          ? 'TODAY'
          : diffDays > 0
          ? `+${diffDays}D`
          : `${diffDays}D`;

      drawRoundedRect(ctx, rightX + 12, iy + 2, rightW - 34, rowStep - 6, 6);
      ctx.fillStyle = isEvToday
        ? 'rgba(14, 165, 233, 0.16)'
        : 'rgba(30, 41, 59, 0.55)';
      ctx.fill();

      ctx.fillStyle = colorHex;
      ctx.fillRect(rightX + 12, iy + 4, 4, rowStep - 10);

      ctx.fillStyle = isEvToday ? '#38bdf8' : diffDays > 0 ? '#a5b4fc' : '#94a3b8';
      ctx.font = '700 11px monospace';
      ctx.fillText(`${ev.date.slice(5)} (${relTag})`, rightX + 22, iy + 15);

      ctx.fillStyle = colorHex;
      ctx.font = '700 10px monospace';
      ctx.fillText(fitText(ctx, ev.badgeText, 76), rightX + 132, iy + 15);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      ctx.fillText(fitText(ctx, ev.title, rightW - 56), rightX + 22, iy + 32);
    });
  };

  renderPass(listTop - scrollOffset);
  if (shouldScroll) {
    renderPass(listTop - scrollOffset + totalHeight);
  }

  // Subtle top/bottom fade masks inside viewport
  const topFade = ctx.createLinearGradient(0, listTop, 0, listTop + 14);
  topFade.addColorStop(0, 'rgba(15, 23, 42, 0.92)');
  topFade.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(rightX + 8, listTop, rightW - 22, 14);

  const botFade = ctx.createLinearGradient(0, listTop + listH - 16, 0, listTop + listH);
  botFade.addColorStop(0, 'rgba(15, 23, 42, 0)');
  botFade.addColorStop(1, 'rgba(15, 23, 42, 0.95)');
  ctx.fillStyle = botFade;
  ctx.fillRect(rightX + 8, listTop + listH - 16, rightW - 22, 16);

  ctx.restore();

  // Right scrollbar track & animated thumb
  if (shouldScroll) {
    const trackX = rightX + rightW - 11;
    const trackH = listH - 4;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fillRect(trackX, listTop + 2, 4, trackH);
    const thumbH = Math.max(22, Math.round((listH / totalHeight) * trackH));
    const thumbY =
      listTop + 2 + Math.round((scrollOffset / totalHeight) * (trackH - thumbH));
    ctx.fillStyle = '#818cf8';
    ctx.fillRect(trackX, thumbY, 4, thumbH);
  }
}

interface TopologyNodeSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  model: string;
  kind: 'wan' | 'router' | 'switch' | 'ap' | 'bridge';
  countBadge?: string;
  offline?: boolean;
}

interface TopologyEdgeSpec {
  points: Array<[number, number]>;
  portStart: string;
  portEnd?: string;
  tagPos?: [number, number];
  mode: 'wired' | 'wireless' | 'standby';
  speed: number;
  phase: number;
}

function samplePolyline(
  pts: Array<[number, number]>,
  t: number
): [number, number] {
  if (pts.length < 2) return pts[0] ?? [0, 0];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(len);
    total += len;
  }
  if (total <= 0.001) return pts[0];
  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < segLens.length; i += 1) {
    const sl = segLens[i];
    if (target <= sl || i === segLens.length - 1) {
      const localT = sl > 0 ? target / sl : 0;
      return [
        pts[i][0] + (pts[i + 1][0] - pts[i][0]) * localT,
        pts[i][1] + (pts[i + 1][1] - pts[i][1]) * localT,
      ];
    }
    target -= sl;
  }
  return pts[pts.length - 1];
}

function drawTopologyEdgeAndPackets(
  ctx: CanvasRenderingContext2D,
  edge: TopologyEdgeSpec,
  timeSec: number,
  hasNetWarning: boolean
) {
  const { points, mode, speed, phase, portStart, portEnd } = edge;
  if (points.length < 2) return;

  const lineColor =
    mode === 'standby'
      ? 'rgba(148, 163, 184, 0.45)'
      : mode === 'wireless'
      ? '#22d3ee'
      : hasNetWarning
      ? '#34d399'
      : '#10b981';

  // Soft outer glow trace
  if (mode !== 'standby') {
    ctx.save();
    ctx.strokeStyle =
      mode === 'wireless' ? 'rgba(34, 211, 238, 0.28)' : 'rgba(16, 185, 129, 0.28)';
    ctx.lineWidth = 8.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i][0], points[i][1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Main link trace
  ctx.save();
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = mode === 'standby' ? 1.5 : 3.0;
  ctx.lineJoin = 'round';
  if (mode === 'wireless' || mode === 'standby') {
    ctx.setLineDash([7, 5]);
    if (mode === 'wireless') {
      ctx.lineDashOffset = -(timeSec * 36);
    }
  }
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i][0], points[i][1]);
  }
  ctx.stroke();
  ctx.restore();

  // Animated bi-directional data packets traveling along the link (visible even at isometric distance)
  if (mode !== 'standby') {
    const packetColor = mode === 'wireless' ? '#67e8f9' : '#38bdf8';
    const upstreamColor = '#34d399';

    for (let p = 0; p < 3; p += 1) {
      const fwdT = (timeSec * speed + phase + p / 3) % 1;
      const [px, py] = samplePolyline(points, fwdT);
      const [tx, ty] = samplePolyline(points, Math.max(0, fwdT - 0.08));

      ctx.strokeStyle =
        mode === 'wireless' ? 'rgba(103, 232, 249, 0.72)' : 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 4.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(px, py);
      ctx.stroke();

      // Outer energy halo
      ctx.fillStyle =
        mode === 'wireless' ? 'rgba(103, 232, 249, 0.35)' : 'rgba(56, 189, 248, 0.35)';
      ctx.beginPath();
      ctx.arc(px, py, 7.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = packetColor;
      ctx.beginPath();
      ctx.arc(px, py, 4.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Reverse ACK packets
    for (let r = 0; r < 2; r += 1) {
      const revT = 1 - ((timeSec * (speed * 0.8) + phase + r * 0.5 + 0.2) % 1);
      const [rx, ry] = samplePolyline(points, revT);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.32)';
      ctx.beginPath();
      ctx.arc(rx, ry, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = upstreamColor;
      ctx.beginPath();
      ctx.arc(rx, ry, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Port Labels along link ends or custom anchor
  const drawPortTagAt = (text: string, lx: number, ly: number) => {
    if (!text) return;
    ctx.font = '700 9.5px monospace';
    const tw = Math.min(78, ctx.measureText(text).width + 8);
    drawRoundedRect(ctx, lx - tw / 2, ly - 8, tw, 15, 3);
    ctx.fillStyle = 'rgba(7, 14, 28, 0.94)';
    ctx.fill();
    ctx.strokeStyle =
      mode === 'standby' ? 'rgba(100, 116, 139, 0.7)' : 'rgba(51, 65, 85, 0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = mode === 'standby' ? '#94a3b8' : '#cbd5e1';
    ctx.fillText(fitText(ctx, text, 72), lx - tw / 2 + 4, ly + 3);
  };

  if (edge.tagPos) {
    drawPortTagAt(portStart, edge.tagPos[0], edge.tagPos[1]);
  } else {
    const [sx, sy] = samplePolyline(points, portEnd ? 0.25 : 0.5);
    drawPortTagAt(portStart, sx, sy);
    if (portEnd) {
      const [ex, ey] = samplePolyline(points, 0.75);
      drawPortTagAt(portEnd, ex, ey);
    }
  }
}

function drawTopologyNode(
  ctx: CanvasRenderingContext2D,
  node: TopologyNodeSpec,
  timeSec: number,
  idx: number
) {
  const cx = node.x;
  const cy = node.y;

  if (node.kind === 'wan') {
    const pulseR = 18 + Math.sin(timeSec * 3.5 + idx) * 3;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(14, 165, 233, 0.2)';
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Globe latitude/longitude arcs
    ctx.beginPath();
    ctx.ellipse(cx, cy, 6.5, 13, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy);
    ctx.lineTo(cx + 13, cy);
    ctx.stroke();
    return;
  }

  const left = cx - node.w / 2;
  const top = cy - node.h / 2;

  drawRoundedRect(ctx, left, top, node.w, node.h, 7);
  ctx.fillStyle = node.offline ? 'rgba(15, 23, 42, 0.82)' : 'rgba(15, 23, 42, 0.96)';
  ctx.fill();
  ctx.strokeStyle = node.offline
    ? 'rgba(148, 163, 184, 0.5)'
    : node.kind === 'router'
    ? 'rgba(56, 189, 248, 0.75)'
    : node.kind === 'switch'
    ? 'rgba(16, 185, 129, 0.75)'
    : node.kind === 'bridge'
    ? 'rgba(34, 211, 238, 0.75)'
    : 'rgba(129, 140, 248, 0.75)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Miniature device chassis bar & live blinking LEDs
  const padX = node.w <= 92 ? 5 : 7;
  const chassisX = left + padX;
  const chassisY = top + 5;
  const chassisW = node.w - padX * 2;
  drawRoundedRect(ctx, chassisX, chassisY, chassisW, 14, 4);
  ctx.fillStyle = '#1e293b';
  ctx.fill();

  const tag =
    node.kind === 'router'
      ? 'R'
      : node.kind === 'switch'
      ? 'SW'
      : node.kind === 'bridge'
      ? 'BRG'
      : 'AP';
  ctx.fillStyle = node.offline
    ? '#94a3b8'
    : node.kind === 'router'
    ? '#38bdf8'
    : node.kind === 'switch'
    ? '#34d399'
    : node.kind === 'bridge'
    ? '#22d3ee'
    : '#a5b4fc';
  ctx.font = '800 8.5px monospace';
  ctx.fillText(tag, chassisX + 4, chassisY + 10);

  // Blinking RJ45 / activity LEDs
  const ledCount = node.kind === 'switch' ? (node.w <= 112 ? 5 : 7) : node.w <= 92 ? 3 : 4;
  for (let l = 0; l < ledCount; l += 1) {
    const blink = !node.offline && Math.sin(timeSec * 8 + idx * 1.9 + l * 1.4) > -0.25;
    ctx.fillStyle = blink
      ? l % 3 === 0
        ? '#38bdf8'
        : '#10b981'
      : '#334155';
    ctx.fillRect(chassisX + chassisW - 7 - l * 6.5, chassisY + 4.5, 4, 5);
  }

  // Device Name + Model
  ctx.fillStyle = node.offline ? '#cbd5e1' : '#f8fafc';
  ctx.font =
    node.w <= 92
      ? '700 9.5px system-ui, -apple-system, sans-serif'
      : '700 11.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(fitText(ctx, node.name, node.w - padX * 2), left + padX, top + 32);

  ctx.fillStyle = node.offline ? '#64748b' : '#94a3b8';
  ctx.font = node.w <= 92 ? '600 8.5px monospace' : '600 9.5px monospace';
  ctx.fillText(fitText(ctx, node.model, node.w - padX * 2), left + padX, top + 43);

  // Optional APGroup badge count (like blue circle "2")
  if (node.countBadge) {
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.arc(left + node.w - 4, top + 4, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 10px monospace';
    ctx.fillText(node.countBadge, left + node.w - 7, top + 7);
  }
}

function drawNetworkTopologyWallboard(
  canvas: HTMLCanvasElement,
  m: OfficeWallMetrics,
  nowMs = performance.now()
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const timeSec = nowMs / 1000;

  drawScreenBackdrop(ctx, w, h, '#10b981');

  const wifiSnap = m.snapshots.find((s) => s.id === 'wifi-portal');
  const hasNetWarn =
    wifiSnap?.status === 'Needs Triage' || wifiSnap?.status === 'New Deltas';

  // Header
  ctx.fillStyle = '#34d399';
  ctx.font = '700 15px monospace';
  ctx.fillText('RUIJIE / REYEE CLOUD NOC · LIVE PACKET FLOW', 26, 32);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('MULTI-BRANCH NETWORK TOPOLOGY', 26, 62);

  const nowStr = new Date().toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const totalMbps = Math.round(
    330 + Math.sin(timeSec * 1.4) * 24 + Math.cos(timeSec * 2.3) * 14
  );

  drawRoundedRect(ctx, w - 344, 20, 318, 40, 8);
  ctx.fillStyle = hasNetWarn ? 'rgba(249, 115, 22, 0.2)' : 'rgba(16, 185, 129, 0.18)';
  ctx.fill();
  ctx.strokeStyle = hasNetWarn ? '#f97316' : '#10b981';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const dotAlpha = 0.55 + 0.45 * Math.sin(timeSec * 6);
  ctx.fillStyle = `rgba(52, 211, 153, ${dotAlpha.toFixed(2)})`;
  ctx.beginPath();
  ctx.arc(w - 325, 40, 5.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 14px monospace';
  ctx.fillText(`3 SITES · ${totalMbps} Mbps · ${nowStr}`, w - 310, 45);

  const panelY = 78;
  const panelH = h - panelY - 56;

  // 1. PANEL A: JACK SITE (3F / 1F)
  const col1X = 24;
  const col1W = 354;
  drawRoundedRect(ctx, col1X, panelY, col1W, panelH, 10);
  ctx.fillStyle = 'rgba(11, 19, 36, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 13px monospace';
  ctx.fillText('SITE 01 · JACK HQ (3F / GF)', col1X + 14, panelY + 24);

  const jackMbps = Math.round(138 + Math.sin(timeSec * 2.1) * 14);
  ctx.fillStyle = '#34d399';
  ctx.font = '700 12px monospace';
  ctx.fillText(`${jackMbps} Mbps`, col1X + col1W - 76, panelY + 24);

  const jackNodes: TopologyNodeSpec[] = [
    { id: 'j-wan', x: col1X + 177, y: panelY + 46, w: 28, h: 28, name: 'ISP', model: '', kind: 'wan' },
    { id: 'j-r', x: col1X + 177, y: panelY + 106, w: 144, h: 50, name: 'H1QC0R9002681', model: 'EG2100-P', kind: 'router' },
    { id: 'j-sw3f', x: col1X + 177, y: panelY + 188, w: 144, h: 50, name: 'Switch_3F_1', model: 'ES224GC', kind: 'switch' },
    { id: 'j-gf', x: col1X + 92, y: panelY + 282, w: 138, h: 50, name: 'groundfloor', model: 'ES216GC', kind: 'switch' },
    { id: 'j-poe3', x: col1X + 262, y: panelY + 282, w: 138, h: 50, name: 'POE_3F_AP', model: 'ES205GC-P', kind: 'switch' },
    { id: 'j-poe1', x: col1X + 92, y: panelY + 372, w: 138, h: 50, name: 'POE_AP_1F', model: 'ES205GC-P', kind: 'switch' },
    { id: 'j-ap3', x: col1X + 262, y: panelY + 372, w: 130, h: 50, name: 'APGroup (3F)', model: 'Reyee AP', kind: 'ap', countBadge: '2' },
    { id: 'j-ap1', x: col1X + 92, y: panelY + 462, w: 130, h: 50, name: 'APGroup (1F)', model: 'Reyee AP', kind: 'ap', countBadge: '2' },
  ];
  const jackEdges: TopologyEdgeSpec[] = [
    { points: [[col1X + 177, panelY + 60], [col1X + 177, panelY + 81]], portStart: 'Gi0/0-0', mode: 'wired', speed: 0.78, phase: 0.1 },
    { points: [[col1X + 177, panelY + 131], [col1X + 177, panelY + 163]], portStart: 'Gi0/2-4', portEnd: 'P24', mode: 'wired', speed: 0.72, phase: 0.4 },
    { points: [[col1X + 177, panelY + 213], [col1X + 177, panelY + 235], [col1X + 92, panelY + 235], [col1X + 92, panelY + 257]], portStart: 'P9', portEnd: 'P13', mode: 'wired', speed: 0.62, phase: 0.2 },
    { points: [[col1X + 177, panelY + 213], [col1X + 177, panelY + 235], [col1X + 262, panelY + 235], [col1X + 262, panelY + 257]], portStart: 'P23', portEnd: 'P5', mode: 'wired', speed: 0.68, phase: 0.7 },
    { points: [[col1X + 92, panelY + 307], [col1X + 92, panelY + 347]], portStart: 'P15', portEnd: 'P5', mode: 'wired', speed: 0.74, phase: 0.3 },
    { points: [[col1X + 262, panelY + 307], [col1X + 262, panelY + 347]], portStart: 'P2-3', portEnd: 'WAN', mode: 'wired', speed: 0.8, phase: 0.8 },
    { points: [[col1X + 92, panelY + 397], [col1X + 92, panelY + 437]], portStart: 'P1-2', portEnd: 'WAN', mode: 'wired', speed: 0.76, phase: 0.5 },
  ];
  jackEdges.forEach((ed) => drawTopologyEdgeAndPackets(ctx, ed, timeSec, hasNetWarn));
  jackNodes.forEach((nd, i) => drawTopologyNode(ctx, nd, timeSec, i));

  // 2. PANEL B: TANZA MAIN
  const col2X = col1X + col1W + 12;
  const col2W = 304;
  drawRoundedRect(ctx, col2X, panelY, col2W, panelH, 10);
  ctx.fillStyle = 'rgba(11, 19, 36, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 13px monospace';
  ctx.fillText('SITE 02 · TANZA MAIN', col2X + 14, panelY + 24);

  const tanzaMbps = Math.round(92 + Math.cos(timeSec * 1.8) * 11);
  ctx.fillStyle = '#34d399';
  ctx.font = '700 12px monospace';
  ctx.fillText(`${tanzaMbps} Mbps`, col2X + col2W - 72, panelY + 24);

  const tanzaNodes: TopologyNodeSpec[] = [
    { id: 't-wan', x: col2X + 152, y: panelY + 48, w: 28, h: 28, name: 'ISP', model: '', kind: 'wan' },
    { id: 't-gw', x: col2X + 152, y: panelY + 124, w: 148, h: 50, name: 'Gateway_Main', model: 'EG2100-P', kind: 'router' },
    { id: 't-r2', x: col2X + 80, y: panelY + 272, w: 132, h: 50, name: 'H1V41DQ00250C', model: 'EG210G-P-V3', kind: 'router' },
    { id: 't-ap2', x: col2X + 224, y: panelY + 272, w: 132, h: 50, name: 'AP 2nd Floor', model: 'RAP2260(G)', kind: 'ap' },
    { id: 't-ap1', x: col2X + 80, y: panelY + 414, w: 132, h: 50, name: 'AP 1st Floor', model: 'RAP2260(G)', kind: 'ap' },
  ];
  const tanzaEdges: TopologyEdgeSpec[] = [
    { points: [[col2X + 152, panelY + 62], [col2X + 152, panelY + 99]], portStart: 'Gi0/0-0', mode: 'wired', speed: 0.72, phase: 0.2 },
    { points: [[col2X + 152, panelY + 149], [col2X + 152, panelY + 198], [col2X + 80, panelY + 198], [col2X + 80, panelY + 247]], portStart: 'Gi0/2-2', portEnd: 'LAN7/W', mode: 'wired', speed: 0.64, phase: 0.5 },
    { points: [[col2X + 152, panelY + 149], [col2X + 152, panelY + 198], [col2X + 224, panelY + 198], [col2X + 224, panelY + 247]], portStart: 'Gi0/2-6', portEnd: 'WAN', mode: 'wired', speed: 0.7, phase: 0.1 },
    { points: [[col2X + 80, panelY + 297], [col2X + 80, panelY + 389]], portStart: 'LAN1', portEnd: 'WAN', mode: 'wired', speed: 0.78, phase: 0.6 },
  ];
  tanzaEdges.forEach((ed) => drawTopologyEdgeAndPackets(ctx, ed, timeSec, hasNetWarn));
  tanzaNodes.forEach((nd, i) => drawTopologyNode(ctx, nd, timeSec, i + 10));

  // 3. PANEL C: CATTALEYA WAREHOUSE (EXPANDED 6-BRANCH AP_MANAGER TREE)
  const col3X = col2X + col2W + 12;
  const col3W = w - col3X - 24;
  drawRoundedRect(ctx, col3X, panelY, col3W, panelH, 10);
  ctx.fillStyle = 'rgba(11, 19, 36, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 13px monospace';
  ctx.fillText('SITE 03 · CATTALEYA WAREHOUSE', col3X + 14, panelY + 24);

  const catMbps = Math.round(112 + Math.sin(timeSec * 2.5) * 16);
  ctx.fillStyle = '#34d399';
  ctx.font = '700 12px monospace';
  ctx.fillText(`${catMbps} Mbps`, col3X + col3W - 84, panelY + 24);

  const catNodes: TopologyNodeSpec[] = [
    { id: 'c-wan', x: col3X + 275, y: panelY + 46, w: 28, h: 28, name: 'ISP', model: '', kind: 'wan' },
    { id: 'c-apmgr', x: col3X + 275, y: panelY + 110, w: 150, h: 48, name: 'AP_Manager', model: 'EG210G-P', kind: 'router' },
    { id: 'c-sw1', x: col3X + 61, y: panelY + 226, w: 104, h: 48, name: 'G1S0A13018853', model: 'NBS3100-24GT', kind: 'switch' },
    { id: 'c-ap-srv', x: col3X + 161, y: panelY + 226, w: 82, h: 48, name: 'APnearServerRoom', model: 'RAP2260(G)', kind: 'ap' },
    { id: 'c-ap2', x: col3X + 249, y: panelY + 226, w: 78, h: 48, name: 'AP2', model: 'RAP2260(G)', kind: 'ap', offline: true },
    { id: 'c-ap4', x: col3X + 333, y: panelY + 226, w: 78, h: 48, name: 'AP4', model: 'RAP2260(G)', kind: 'ap' },
    { id: 'c-ap001', x: col3X + 417, y: panelY + 226, w: 78, h: 48, name: 'Ap001', model: 'RAP2260(G)', kind: 'ap' },
    { id: 'c-ap-disp', x: col3X + 502, y: panelY + 226, w: 80, h: 48, name: 'AP Dispatch', model: 'RAP2260(G)', kind: 'ap' },
    { id: 'c-g1', x: col3X + 74, y: panelY + 336, w: 126, h: 48, name: 'G1', model: 'EW3000GX-PRO', kind: 'router' },
    { id: 'c-sw2', x: col3X + 244, y: panelY + 336, w: 148, h: 48, name: 'G1T06U3006528', model: 'ES224GC-V2', kind: 'switch' },
    { id: 'c-br1', x: col3X + 194, y: panelY + 450, w: 144, h: 48, name: 'G1UA1JL027004', model: 'EST100-E (TX)', kind: 'bridge' },
    { id: 'c-br2', x: col3X + 446, y: panelY + 450, w: 144, h: 48, name: 'G1UA1JN009589', model: 'EST100-E (RX)', kind: 'bridge' },
  ];
  const catEdges: TopologyEdgeSpec[] = [
    { points: [[col3X + 275, panelY + 60], [col3X + 275, panelY + 86]], portStart: 'WAN', mode: 'wired', speed: 0.78, phase: 0.15 },
    { points: [[col3X + 275, panelY + 134], [col3X + 275, panelY + 154], [col3X + 61, panelY + 154], [col3X + 61, panelY + 202]], portStart: 'LAN7/W→Gi15', tagPos: [col3X + 61, panelY + 178], mode: 'wired', speed: 0.68, phase: 0.35 },
    { points: [[col3X + 275, panelY + 134], [col3X + 275, panelY + 154], [col3X + 161, panelY + 154], [col3X + 161, panelY + 202]], portStart: 'LAN3→WAN', tagPos: [col3X + 161, panelY + 178], mode: 'wired', speed: 0.74, phase: 0.1 },
    { points: [[col3X + 275, panelY + 134], [col3X + 275, panelY + 154], [col3X + 249, panelY + 154], [col3X + 249, panelY + 202]], portStart: 'LAN4→WAN', tagPos: [col3X + 249, panelY + 178], mode: 'standby', speed: 0.4, phase: 0.0 },
    { points: [[col3X + 275, panelY + 134], [col3X + 275, panelY + 154], [col3X + 333, panelY + 154], [col3X + 333, panelY + 202]], portStart: 'LAN0→WAN', tagPos: [col3X + 333, panelY + 178], mode: 'wired', speed: 0.72, phase: 0.55 },
    { points: [[col3X + 275, panelY + 134], [col3X + 275, panelY + 154], [col3X + 417, panelY + 154], [col3X + 417, panelY + 202]], portStart: 'LAN2→WAN', tagPos: [col3X + 417, panelY + 178], mode: 'wired', speed: 0.76, phase: 0.25 },
    { points: [[col3X + 275, panelY + 134], [col3X + 275, panelY + 154], [col3X + 502, panelY + 154], [col3X + 502, panelY + 202]], portStart: 'LAN1→WAN', tagPos: [col3X + 502, panelY + 178], mode: 'wired', speed: 0.7, phase: 0.8 },
    { points: [[col3X + 61, panelY + 250], [col3X + 61, panelY + 278], [col3X + 74, panelY + 278], [col3X + 74, panelY + 312]], portStart: 'Gi4→WAN', tagPos: [col3X + 68, panelY + 292], mode: 'wired', speed: 0.74, phase: 0.8 },
    { points: [[col3X + 61, panelY + 250], [col3X + 61, panelY + 278], [col3X + 244, panelY + 278], [col3X + 244, panelY + 312]], portStart: 'Gi22→Port 1', tagPos: [col3X + 244, panelY + 292], mode: 'wired', speed: 0.64, phase: 0.25 },
    { points: [[col3X + 244, panelY + 360], [col3X + 244, panelY + 390], [col3X + 194, panelY + 390], [col3X + 194, panelY + 426]], portStart: 'P15→LAN2', tagPos: [col3X + 218, panelY + 390], mode: 'wired', speed: 0.7, phase: 0.55 },
    { points: [[col3X + 266, panelY + 450], [col3X + 374, panelY + 450]], portStart: 'BRIDGE RF', tagPos: [col3X + 320, panelY + 432], mode: 'wireless', speed: 0.95, phase: 0.1 },
  ];
  catEdges.forEach((ed) => drawTopologyEdgeAndPackets(ctx, ed, timeSec, hasNetWarn));
  catNodes.forEach((nd, i) => drawTopologyNode(ctx, nd, timeSec, i + 20));

  // Bottom Live Telemetry Strip
  const footY = h - 40;
  drawRoundedRect(ctx, 24, footY, w - 48, 26, 6);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.9)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#34d399';
  ctx.font = '700 12px monospace';
  ctx.fillText('● UPLINK HEALTHY · 22 DEVICES · 3 WAN UPLINKS', 38, footY + 17);

  ctx.fillStyle = '#22d3ee';
  ctx.fillText(
    `WI-FI VOUCHERS: ${m.availableVouchers} AVAIL / ${m.usedVouchers} USED`,
    420,
    footY + 17
  );

  ctx.fillStyle = hasNetWarn ? '#fbbf24' : '#94a3b8';
  ctx.fillText(
    hasNetWarn ? 'BRIDGE TELEMETRY: CHECK ALERTS' : 'PACKET LOSS: 0.00% · EST100-E BRIDGE 300Mbps',
    w - 390,
    footY + 17
  );
}

function drawMonthlyPriorityWallboard(
  canvas: HTMLCanvasElement,
  m: OfficeWallMetrics
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const mp = m.monthlyPriorities;
  const headerAccent = mp.urgentTotal > 0 ? '#f59e0b' : '#10b981';

  drawScreenBackdrop(ctx, w, h, headerAccent);

  // Header band
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 11px monospace';
  ctx.fillText('TRISTELLAR IT OPS · MONTHLY PRIORITY WALL', 28, 38);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(mp.monthLabel, 28, 70);
  const monthWidth = ctx.measureText(mp.monthLabel).width;

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 13px monospace';
  ctx.fillText(
    `·  ${mp.quarterLabel}  ·  ${mp.daysRemaining}D LEFT`,
    40 + monthWidth,
    68
  );

  // Unboxed right-aligned KPI summary with subtle hairline separators
  const stats = [
    {
      label: 'URGENT',
      value: String(mp.urgentTotal),
      color: mp.urgentTotal > 0 ? '#f87171' : '#34d399',
      x: w - 270,
    },
    {
      label: 'PM OPEN',
      value: String(mp.pmDueTotal),
      color: mp.pmDueTotal > 0 ? '#fbbf24' : '#34d399',
      x: w - 166,
    },
    {
      label: 'NOTES & TKTS',
      value: String(mp.notesAndTicketsTotal),
      color: '#38bdf8',
      x: w - 28,
    },
  ];
  for (let i = 0; i < stats.length; i += 1) {
    const s = stats[i];
    ctx.textAlign = 'right';
    ctx.fillStyle = s.color;
    ctx.font = '800 24px monospace';
    ctx.fillText(s.value, s.x, 58);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 10px monospace';
    ctx.fillText(s.label, s.x, 73);
    if (i < stats.length - 1) {
      ctx.fillStyle = 'rgba(71, 85, 105, 0.55)';
      ctx.fillRect(s.x + 16, 36, 1, 38);
    }
  }
  ctx.textAlign = 'left';

  // Header divider hairline
  ctx.fillStyle = 'rgba(71, 85, 105, 0.7)';
  ctx.fillRect(26, 88, w - 52, 1);

  // Three equal priority columns
  const cols: Array<{
    index: string;
    title: string;
    total: number;
    accent: string;
    items: MonthlyPriorityEntry[];
    emptyText: string;
  }> = [
    {
      index: '01',
      title: 'URGENT & BLOCKERS',
      total: mp.urgentTotal,
      accent: mp.urgentTotal > 0 ? '#f87171' : '#34d399',
      items: mp.urgentItems,
      emptyText: 'All clear — no urgent outages or low stock',
    },
    {
      index: '02',
      title: 'MONTHLY PM & AUDITS',
      total: mp.pmDueTotal,
      accent: '#fbbf24',
      items: mp.pmItems,
      emptyText: 'All scheduled maintenance completed',
    },
    {
      index: '03',
      title: 'NOTES & OPEN TICKETS',
      total: mp.notesAndTicketsTotal,
      accent: '#38bdf8',
      items: mp.ticketAndNoteItems,
      emptyText: 'No pinned IT notes or open tickets',
    },
  ];

  const padX = 26;
  const colGap = 16;
  const colW = (w - padX * 2 - colGap * 2) / 3;
  const colY = 104;
  const colH = 400;
  const headerH = 44;

  cols.forEach((col, cIdx) => {
    const cx = padX + cIdx * (colW + colGap);

    drawRoundedRect(ctx, cx, colY, colW, colH, 10);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Fine top edge indicator inside column
    ctx.fillStyle = col.accent;
    ctx.fillRect(cx + 12, colY, colW - 24, 2);

    // Column heading
    ctx.fillStyle = col.accent;
    ctx.font = '800 12px monospace';
    ctx.fillText(col.index, cx + 14, colY + 28);

    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 12px monospace';
    ctx.fillText(col.title, cx + 38, colY + 28);

    ctx.textAlign = 'right';
    ctx.fillStyle = col.total > 0 ? col.accent : '#64748b';
    ctx.font = '700 13px monospace';
    ctx.fillText(String(col.total), cx + colW - 14, colY + 28);
    ctx.textAlign = 'left';

    ctx.fillStyle = 'rgba(51, 65, 85, 0.75)';
    ctx.fillRect(cx + 12, colY + headerH, colW - 24, 1);

    if (col.items.length === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748b';
      ctx.font = '500 12px system-ui, -apple-system, sans-serif';
      ctx.fillText(fitText(ctx, col.emptyText, colW - 36), cx + colW / 2, colY + headerH + 150);
      ctx.textAlign = 'left';
      return;
    }

    const rowH = 65;
    col.items.forEach((item, rIdx) => {
      const ry = colY + headerH + 8 + rIdx * rowH;

      // Right-aligned inline priority tag
      ctx.font = '700 10px monospace';
      const tagW = ctx.measureText(item.tag).width;
      ctx.textAlign = 'right';
      ctx.fillStyle = item.accent;
      ctx.fillText(item.tag, cx + colW - 14, ry + 21);
      ctx.textAlign = 'left';

      // Item title
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      const maxTitleW = colW - 36 - tagW;
      ctx.fillText(fitText(ctx, item.title, maxTitleW), cx + 14, ry + 22);

      // Quiet metadata line
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 11px system-ui, -apple-system, sans-serif';
      ctx.fillText(fitText(ctx, item.meta, colW - 28), cx + 14, ry + 42);

      if (rIdx < col.items.length - 1) {
        ctx.fillStyle = 'rgba(51, 65, 85, 0.45)';
        ctx.fillRect(cx + 14, ry + rowH - 3, colW - 28, 1);
      }
    });

    if (col.total > col.items.length) {
      ctx.fillStyle = '#64748b';
      ctx.font = '600 10px monospace';
      ctx.fillText(
        `+${col.total - col.items.length} MORE IN CMMS`,
        cx + 14,
        colY + colH - 12
      );
    }
  });

  // Footer progress strip
  const footY = 518;
  const footH = 34;
  drawRoundedRect(ctx, padX, footY, w - padX * 2, footH, 7);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const pmPct =
    mp.monthPmTotal > 0 ? Math.round((mp.monthPmDone / mp.monthPmTotal) * 100) : 0;

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 11px monospace';
  ctx.fillText(
    `${mp.pmScopeLabel} PM PROGRESS  ${pmPct}%  (${mp.monthPmDone}/${mp.monthPmTotal})`,
    padX + 14,
    footY + 21
  );

  const barX = 326;
  const barY = footY + 13;
  const barW = 310;
  const barH = 8;
  drawRoundedRect(ctx, barX, barY, barW, barH, 4);
  ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
  ctx.fill();

  const fillW = Math.round((barW * Math.min(100, Math.max(0, pmPct))) / 100);
  if (fillW > 0) {
    drawRoundedRect(ctx, barX, barY, Math.max(8, fillW), barH, 4);
    const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    barGrad.addColorStop(0, '#f59e0b');
    barGrad.addColorStop(1, '#10b981');
    ctx.fillStyle = barGrad;
    ctx.fill();
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 10px monospace';
  ctx.fillText(
    'CLICK TO INSPECT · PIN IT NOTES TO FEATURE HERE',
    w - padX - 14,
    footY + 21
  );
  ctx.textAlign = 'left';
}

export type WallboardScreenId =
  | 'north-main'
  | 'north-infra'
  | 'north-topology'
  | 'west-priority'
  | 'west-triage'
  | 'west-calendar';

export type WallboardCameraPresetId =
  | 'wallmain'
  | 'wallinfra'
  | 'wallnetwork'
  | 'wallpriority'
  | 'walltriage'
  | 'wallcalendar';

export interface WallboardViewMeta {
  id: WallboardScreenId;
  presetId: WallboardCameraPresetId;
  shortLabel: string;
  title: string;
  subtitle: string;
  canvasWidth: number;
  canvasHeight: number;
  moduleTarget: ActiveModule;
  moduleSubTab?: string;
}

export const WALLBOARD_VIEWS: WallboardViewMeta[] = [
  {
    id: 'north-main',
    presetId: 'wallmain',
    shortLabel: 'Main Ops',
    title: 'Main Operations Telemetry',
    subtitle: 'Fleet, branch inventory, PM progress, helpdesk, and voucher stock',
    canvasWidth: 1024,
    canvasHeight: 512,
    moduleTarget: 'dashboard',
  },
  {
    id: 'north-infra',
    presetId: 'wallinfra',
    shortLabel: 'Infra & Wi-Fi',
    title: 'Infrastructure & Wi-Fi Portal',
    subtitle: 'AnyDesk remotes, radios, and Wi-Fi voucher pool',
    canvasWidth: 768,
    canvasHeight: 512,
    moduleTarget: 'comms',
    moduleSubTab: 'wifi',
  },
  {
    id: 'north-topology',
    presetId: 'wallnetwork',
    shortLabel: 'Network Wall',
    title: 'Live Network Topology',
    subtitle: 'Tanza Main, Cattaleya Warehouse & Conchu branch links with live packet flow',
    canvasWidth: 1280,
    canvasHeight: 640,
    moduleTarget: 'comms',
    moduleSubTab: 'wifi',
  },
  {
    id: 'west-priority',
    presetId: 'wallpriority',
    shortLabel: 'Priority Wall',
    title: 'Monthly Priority Wall',
    subtitle: 'Urgent blockers, pending monthly PM tasks, pinned IT notes, and open tickets',
    canvasWidth: 1024,
    canvasHeight: 576,
    moduleTarget: 'calendar',
  },
  {
    id: 'west-triage',
    presetId: 'walltriage',
    shortLabel: 'Triage Alerts',
    title: 'Agent Triage & Delta Queue',
    subtitle: 'Active CMMS delta stream across all 6 AI monitoring stations',
    canvasWidth: 896,
    canvasHeight: 512,
    moduleTarget: 'helpdesk',
  },
  {
    id: 'west-calendar',
    presetId: 'wallcalendar',
    shortLabel: 'Ops Calendar',
    title: 'Operations Calendar & Schedule',
    subtitle: 'Live monthly PM tasks, ticket deadlines, and team schedule',
    canvasWidth: 1024,
    canvasHeight: 512,
    moduleTarget: 'calendar',
  },
];

export function renderWallboardCanvas(
  id: WallboardScreenId,
  canvas: HTMLCanvasElement,
  metrics: OfficeWallMetrics,
  nowMs = performance.now(),
  christmasMode = true
): void {
  if (id === 'north-main') {
    drawMainOpsWallboard(canvas, metrics, nowMs, christmasMode);
  } else if (id === 'north-infra') {
    drawInfraWifiWallboard(canvas, metrics);
  } else if (id === 'north-topology') {
    drawNetworkTopologyWallboard(canvas, metrics, nowMs);
  } else if (id === 'west-priority') {
    drawMonthlyPriorityWallboard(canvas, metrics);
  } else if (id === 'west-triage') {
    drawTriageAlertsWallboard(canvas, metrics);
  } else {
    drawOperationsCalendarWallboard(canvas, metrics, nowMs, christmasMode);
  }
}

export interface WallDashboardAssembly {
  group: THREE.Group;
  updateMetrics: (metrics: OfficeWallMetrics) => void;
  animate: (nowMs: number, isSoftwareGl?: boolean) => void;
  setGlowIntensity: (intensity: number) => void;
  setChristmasMode: (enabled: boolean) => void;
  dispose: () => void;
}

interface WallMonitorScreenSpec {
  id: WallboardScreenId;
  width: number;
  height: number;
  canvasWidth: number;
  canvasHeight: number;
  position: [number, number, number];
  rotationY: number;
  accentHex: number;
  animated?: boolean;
  draw: (
    canvas: HTMLCanvasElement,
    metrics: OfficeWallMetrics,
    nowMs?: number,
    christmasMode?: boolean
  ) => void;
}

export function createWallDashboardAssembly(
  maxAnisotropy: number
): WallDashboardAssembly {
  const group = new THREE.Group();
  group.name = 'wall-dashboards';

  const specs: WallMonitorScreenSpec[] = [
    {
      id: 'north-main',
      width: 4.55,
      height: 2.15,
      canvasWidth: 1024,
      canvasHeight: 512,
      position: [-2.55, 2.02, -6.92],
      rotationY: 0,
      accentHex: 0x38bdf8,
      draw: drawMainOpsWallboard,
    },
    {
      id: 'north-infra',
      width: 2.65,
      height: 1.72,
      canvasWidth: 768,
      canvasHeight: 512,
      position: [-7.85, 1.98, -6.92],
      rotationY: 0,
      accentHex: 0x22d3ee,
      draw: drawInfraWifiWallboard,
    },
    {
      id: 'north-topology',
      width: 3.4,
      height: 1.68,
      canvasWidth: 1280,
      canvasHeight: 640,
      position: [1.72, 1.62, -6.92],
      rotationY: 0,
      accentHex: 0x10b981,
      animated: true,
      draw: drawNetworkTopologyWallboard,
    },
    {
      id: 'west-priority',
      width: 2.94,
      height: 1.66,
      canvasWidth: 1024,
      canvasHeight: 576,
      position: [-9.92, 2.34, -5.12],
      rotationY: Math.PI / 2,
      accentHex: 0xf59e0b,
      draw: drawMonthlyPriorityWallboard,
    },
    {
      id: 'west-triage',
      width: 3.45,
      height: 1.88,
      canvasWidth: 896,
      canvasHeight: 512,
      position: [-9.92, 2.08, -1.45],
      rotationY: Math.PI / 2,
      accentHex: 0xf97316,
      draw: drawTriageAlertsWallboard,
    },
    {
      id: 'west-calendar',
      width: 4.35,
      height: 2.08,
      canvasWidth: 1024,
      canvasHeight: 512,
      position: [-9.92, 2.08, 3.35],
      rotationY: Math.PI / 2,
      accentHex: 0x6366f1,
      animated: true,
      draw: drawOperationsCalendarWallboard,
    },
  ];

  const bezelMat = new THREE.MeshStandardMaterial({
    color: '#0f172a',
    roughness: 0.38,
    metalness: 0.72,
  });
  const innerRimMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.48,
    metalness: 0.55,
  });
  const bracketMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    roughness: 0.45,
    metalness: 0.65,
  });

  const activeMonitors: Array<{
    spec: WallMonitorScreenSpec;
    canvas: HTMLCanvasElement;
    texture: THREE.CanvasTexture;
    screenMat: THREE.MeshStandardMaterial;
    ledMat: THREE.MeshBasicMaterial;
  }> = [];

  for (const spec of specs) {
    const monitorGroup = new THREE.Group();
    monitorGroup.position.set(...spec.position);
    monitorGroup.rotation.y = spec.rotationY;
    monitorGroup.userData = {
      interactiveProp: 'wallboard',
      wallboardId: spec.id,
    };

    // 1. Rear wall mount bracket plate
    const mountPlate = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width * 0.6, spec.height * 0.45, 0.05),
      bracketMat
    );
    mountPlate.position.z = -0.04;
    monitorGroup.add(mountPlate);

    // 2. Outer metallic bezel frame
    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + 0.18, spec.height + 0.18, 0.08),
      bezelMat
    );
    bezel.castShadow = true;
    bezel.receiveShadow = true;
    monitorGroup.add(bezel);

    // 3. Recessed dark inner rim
    const innerRim = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width + 0.04, spec.height + 0.04, 0.03),
      innerRimMat
    );
    innerRim.position.z = 0.035;
    monitorGroup.add(innerRim);

    // 4. Live CanvasTexture Screen
    const canvas = document.createElement('canvas');
    canvas.width = spec.canvasWidth;
    canvas.height = spec.canvasHeight;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));

    const screenMat = new THREE.MeshStandardMaterial({
      map: texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: texture,
      emissiveIntensity: 0.55,
      roughness: 0.24,
      metalness: 0.06,
    });
    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.width, spec.height),
      screenMat
    );
    screenMesh.position.z = 0.055;
    monitorGroup.add(screenMesh);

    // 5. Top LED status bar & bottom slim soundbar trim
    const ledMat = new THREE.MeshBasicMaterial({ color: spec.accentHex });
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width * 0.32, 0.028, 0.03),
      ledMat
    );
    ledStrip.position.set(0, spec.height / 2 + 0.06, 0.04);
    monitorGroup.add(ledStrip);

    const soundBar = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width * 0.58, 0.055, 0.075),
      bracketMat
    );
    soundBar.position.set(0, -spec.height / 2 - 0.115, 0.03);
    monitorGroup.add(soundBar);

    group.add(monitorGroup);
    activeMonitors.push({ spec, canvas, texture, screenMat, ledMat });
  }

  // Physical 3D North-Wall Fiber Optic Conduit running from Network Topology monitor into Server Rack A
  const fiberCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(3.46, 1.56, -6.92),
    new THREE.Vector3(3.85, 1.56, -6.92),
    new THREE.Vector3(5.8, 1.56, -6.92),
    new THREE.Vector3(5.8, 1.56, -6.08),
  ]);
  const fiberConduitMat = new THREE.MeshStandardMaterial({
    color: '#064e3b',
    emissive: '#10b981',
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.4,
  });
  const fiberConduit = new THREE.Mesh(
    new THREE.TubeGeometry(fiberCurve, 28, 0.024, 8, false),
    fiberConduitMat
  );
  group.add(fiberConduit);

  const packetGeo = new THREE.SphereGeometry(0.048, 10, 10);
  const packetCyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const packetGreenMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
  const packetBeads: Array<{ mesh: THREE.Mesh; offset: number; speed: number; reverse: boolean }> = [];
  for (let i = 0; i < 6; i += 1) {
    const reverse = i % 2 === 1;
    const mesh = new THREE.Mesh(packetGeo, reverse ? packetGreenMat : packetCyanMat);
    group.add(mesh);
    packetBeads.push({
      mesh,
      offset: i / 6,
      speed: reverse ? 0.34 : 0.42,
      reverse,
    });
  }
  const _fiberPoint = new THREE.Vector3();

  let latestMetrics: OfficeWallMetrics | null = null;
  let lastAnimRedrawAt = 0;
  let christmasMode = true;

  return {
    group,
    updateMetrics(metrics: OfficeWallMetrics) {
      latestMetrics = metrics;
      const nowMs = performance.now();
      for (const mon of activeMonitors) {
        mon.spec.draw(mon.canvas, metrics, nowMs, christmasMode);
        mon.texture.needsUpdate = true;
        if (mon.spec.id === 'west-triage') {
          mon.ledMat.color.setHex(
            metrics.unacknowledgedAlerts > 0 ? 0xf97316 : 0x10b981
          );
        } else if (mon.spec.id === 'west-priority') {
          const mp = metrics.monthlyPriorities;
          mon.ledMat.color.setHex(
            mp.urgentTotal > 0
              ? 0xef4444
              : mp.pmDueTotal > 0 || mp.notesAndTicketsTotal > 0
              ? 0xf59e0b
              : 0x10b981
          );
        }
      }
    },
    animate(nowMs: number, isSoftwareGl = false) {
      const timeSec = nowMs / 1000;
      for (const bead of packetBeads) {
        const rawT = (timeSec * bead.speed + bead.offset) % 1;
        const t = bead.reverse ? 1 - rawT : rawT;
        fiberCurve.getPointAt(t, _fiberPoint);
        bead.mesh.position.copy(_fiberPoint);
      }

      if (!latestMetrics) return;
      const minInterval = isSoftwareGl ? 150 : 50; // ~20 FPS on GPU, ~6.5 FPS on software GL
      if (nowMs - lastAnimRedrawAt < minInterval) return;
      lastAnimRedrawAt = nowMs;

      for (const mon of activeMonitors) {
        if (!mon.spec.animated) continue;
        mon.spec.draw(mon.canvas, latestMetrics, nowMs, christmasMode);
        mon.texture.needsUpdate = true;
      }
    },
    setGlowIntensity(intensity: number) {
      for (const mon of activeMonitors) {
        mon.screenMat.emissiveIntensity = intensity;
      }
    },
    setChristmasMode(enabled: boolean) {
      if (christmasMode === enabled) return;
      christmasMode = enabled;
      if (latestMetrics) {
        const nowMs = performance.now();
        for (const mon of activeMonitors) {
          mon.spec.draw(mon.canvas, latestMetrics, nowMs, christmasMode);
          mon.texture.needsUpdate = true;
        }
      }
    },
    dispose() {
      bezelMat.dispose();
      innerRimMat.dispose();
      bracketMat.dispose();
      fiberConduit.geometry.dispose();
      fiberConduitMat.dispose();
      packetGeo.dispose();
      packetCyanMat.dispose();
      packetGreenMat.dispose();
      for (const mon of activeMonitors) {
        mon.texture.dispose();
        mon.screenMat.dispose();
        mon.ledMat.dispose();
      }
    },
  };
}
