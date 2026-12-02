import type {
  ActiveModule,
  CmmsDatabase,
  CmmsDelta,
  ImprovementProposal,
  ItNote,
  MaintenanceTask,
  WifiVoucherSubmission,
} from '../types/cmms';

export type CalendarCategoryId =
  | 'pm_done'
  | 'pm_pending'
  | 'helpdesk'
  | 'assets'
  | 'disposal'
  | 'wifi'
  | 'notes'
  | 'alerts';

export interface CalendarCategoryMeta {
  id: CalendarCategoryId;
  label: string;
  shortTag: string;
  swatchClass: string;
  chipClass: string;
  activeFilterClass: string;
}

export const CALENDAR_CATEGORIES: CalendarCategoryMeta[] = [
  {
    id: 'pm_done',
    label: 'PM Done',
    shortTag: 'PM',
    swatchClass: 'bg-emerald-600',
    chipClass:
      'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:border-emerald-800/70 dark:text-emerald-200 dark:hover:bg-emerald-950/70',
    activeFilterClass:
      'bg-emerald-600 text-white border-emerald-600',
  },
  {
    id: 'pm_pending',
    label: 'PM Pending',
    shortTag: 'PM',
    swatchClass: 'bg-rose-600',
    chipClass:
      'bg-rose-50 border-rose-300 text-rose-950 hover:bg-rose-100 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-200 dark:hover:bg-rose-950/80',
    activeFilterClass:
      'bg-rose-600 text-white border-rose-600',
  },
  {
    id: 'helpdesk',
    label: 'Helpdesk',
    shortTag: 'HD',
    swatchClass: 'bg-sky-600',
    chipClass:
      'bg-sky-50 border-sky-200 text-sky-900 hover:bg-sky-100 dark:bg-sky-950/40 dark:border-sky-800/70 dark:text-sky-200 dark:hover:bg-sky-950/70',
    activeFilterClass:
      'bg-sky-600 text-white border-sky-600',
  },
  {
    id: 'assets',
    label: 'Assets & Bundles',
    shortTag: 'AST',
    swatchClass: 'bg-indigo-600',
    chipClass:
      'bg-indigo-50 border-indigo-200 text-indigo-900 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:border-indigo-800/70 dark:text-indigo-200 dark:hover:bg-indigo-950/70',
    activeFilterClass:
      'bg-indigo-600 text-white border-indigo-600',
  },
  {
    id: 'disposal',
    label: 'Parts & Disposal',
    shortTag: 'DSP',
    swatchClass: 'bg-amber-600',
    chipClass:
      'bg-amber-50 border-amber-200 text-amber-950 hover:bg-amber-100 dark:bg-amber-950/40 dark:border-amber-800/70 dark:text-amber-200 dark:hover:bg-amber-950/70',
    activeFilterClass:
      'bg-amber-600 text-white border-amber-600',
  },
  {
    id: 'wifi',
    label: 'Wi-Fi Vouchers',
    shortTag: 'WIFI',
    swatchClass: 'bg-teal-600',
    chipClass:
      'bg-teal-50 border-teal-200 text-teal-900 hover:bg-teal-100 dark:bg-teal-950/40 dark:border-teal-800/70 dark:text-teal-200 dark:hover:bg-teal-950/70',
    activeFilterClass:
      'bg-teal-600 text-white border-teal-600',
  },
  {
    id: 'notes',
    label: 'IT Notes',
    shortTag: 'NOTE',
    swatchClass: 'bg-violet-600',
    chipClass:
      'bg-violet-50 border-violet-200 text-violet-900 hover:bg-violet-100 dark:bg-violet-950/40 dark:border-violet-800/70 dark:text-violet-200 dark:hover:bg-violet-950/70',
    activeFilterClass:
      'bg-violet-600 text-white border-violet-600',
  },
  {
    id: 'alerts',
    label: 'Alerts & Research',
    shortTag: 'ALT',
    swatchClass: 'bg-orange-600',
    chipClass:
      'bg-orange-50 border-orange-200 text-orange-950 hover:bg-orange-100 dark:bg-orange-950/40 dark:border-orange-800/70 dark:text-orange-200 dark:hover:bg-orange-950/70',
    activeFilterClass:
      'bg-orange-600 text-white border-orange-600',
  },
];

export const CALENDAR_CATEGORY_MAP: Record<CalendarCategoryId, CalendarCategoryMeta> =
  Object.fromEntries(CALENDAR_CATEGORIES.map((c) => [c.id, c])) as Record<
    CalendarCategoryId,
    CalendarCategoryMeta
  >;

export interface UnifiedCalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  category: CalendarCategoryId;
  title: string;
  subtitle: string;
  badgeText: string;
  searchHaystack: string;
  targetModule: ActiveModule;
  targetSubTab?: string;
  pmTask?: MaintenanceTask;
}

const CATEGORY_PRIORITY: Record<CalendarCategoryId, number> = {
  pm_pending: 1,
  pm_done: 2,
  alerts: 3,
  helpdesk: 4,
  assets: 5,
  disposal: 6,
  notes: 7,
  wifi: 8,
};

export function getLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeToIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'pending') return null;

  const pad = (n: number) => String(n).padStart(2, '0');

  // ISO timestamp with time zone / T separator -> convert to local calendar date
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getLocalIsoDate(parsed);
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD (with optional time suffix like "2026-11-30 09:15:00")
  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s.*)?$/.exec(trimmed);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  // MM/DD/YYYY or MM-DD-YYYY
  const mdy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s.*)?$/.exec(trimmed);
  if (mdy) {
    const m = Number(mdy[1]);
    const d = Number(mdy[2]);
    const rawY = Number(mdy[3]);
    const y = rawY < 100 ? 2000 + rawY : rawY;
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  // Natural language dates like "January 5, 2026"
  if (/\b(19|20)\d{2}\b/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getLocalIsoDate(parsed);
    }
  }

  return null;
}

export interface BuildUnifiedCalendarParams {
  db: CmmsDatabase;
  maintenanceTasksOverride?: MaintenanceTask[];
  voucherSubmissions?: WifiVoucherSubmission[];
  itNotes?: ItNote[];
  cmmsDeltas?: CmmsDelta[];
  improvementProposals?: ImprovementProposal[];
}

export function buildUnifiedCalendarEvents(
  params: BuildUnifiedCalendarParams
): UnifiedCalendarEvent[] {
  const {
    db,
    maintenanceTasksOverride,
    voucherSubmissions = [],
    itNotes = [],
    cmmsDeltas = [],
    improvementProposals = [],
  } = params;

  const events: UnifiedCalendarEvent[] = [];
  const pmAssetDateKeys = new Set<string>();

  // 1. Preventive Maintenance Work Orders
  const pmTasks = maintenanceTasksOverride ?? db.maintenanceTasks ?? [];
  for (const task of pmTasks) {
    const date = normalizeToIsoDate(task.actualDate || task.scheduledDate);
    if (!date) continue;

    if (task.assetId) pmAssetDateKeys.add(`${task.assetId}|${date}`);
    if (task.assetCode) pmAssetDateKeys.add(`${task.assetCode.toLowerCase()}|${date}`);

    const isDone = task.status === 'Done';
    events.push({
      id: `pm-${task.id}`,
      date,
      category: isDone ? 'pm_done' : 'pm_pending',
      title: `${task.assetCode} · ${task.equipmentName}`,
      subtitle: `${task.quarter} ${task.year} · ${task.technician} · ${task.branchLocation}`,
      badgeText: task.quarter,
      searchHaystack: `${task.assetCode} ${task.equipmentName} ${task.branchLocation} ${task.technician} ${task.seqNumber ?? ''} ${task.incharge ?? ''} ${task.remarks}`.toLowerCase(),
      targetModule: 'maintenance',
      pmTask: task,
    });
  }

  // 2. Helpdesk Tickets
  for (const ticket of db.helpdeskTickets ?? []) {
    const date =
      normalizeToIsoDate(ticket.date) ||
      normalizeToIsoDate(ticket.dateStart) ||
      normalizeToIsoDate(ticket.dateFinish);
    if (!date) continue;

    const statusUpper = (ticket.status || 'LOGGED').trim().toUpperCase();
    const shortStatus = statusUpper.includes('DONE')
      ? 'DONE'
      : statusUpper.includes('PENDING')
      ? 'PEND'
      : statusUpper.includes('ON')
      ? 'ONGOING'
      : statusUpper.slice(0, 8);

    events.push({
      id: `hd-${ticket.id}`,
      date,
      category: 'helpdesk',
      title: `#${ticket.ticketNo} ${ticket.description || ticket.category}`,
      subtitle: `${ticket.branchLocation || 'Branch'}${ticket.attendedBy ? ` · ${ticket.attendedBy}` : ''} · ${ticket.category || ticket.classification}`,
      badgeText: shortStatus,
      searchHaystack: `#${ticket.ticketNo} ${ticket.description} ${ticket.category} ${ticket.branchLocation} ${ticket.department} ${ticket.attendedBy} ${ticket.notedBy} ${ticket.status}`.toLowerCase(),
      targetModule: 'helpdesk',
    });
  }

  // 3. Asset Bundles & Asset Last Service Dates
  for (const bundle of db.assetBundles ?? []) {
    const date = normalizeToIsoDate(bundle.issuedDate);
    if (!date) continue;
    events.push({
      id: `bnd-${bundle.id}`,
      date,
      category: 'assets',
      title: `${bundle.bundleCode} · ${bundle.bundleName}`,
      subtitle: `Issued to ${bundle.assigneeName} · ${bundle.branchLocation}`,
      badgeText: 'BUNDLE',
      searchHaystack: `${bundle.bundleCode} ${bundle.bundleName} ${bundle.assigneeName} ${bundle.branchLocation} ${bundle.department ?? ''}`.toLowerCase(),
      targetModule: 'assets',
      targetSubTab: 'bundles',
    });
  }

  for (const asset of db.assets ?? []) {
    const date = normalizeToIsoDate(asset.lastMaintenanceDate);
    if (!date) continue;
    if (
      pmAssetDateKeys.has(`${asset.id}|${date}`) ||
      (asset.assetCode && pmAssetDateKeys.has(`${asset.assetCode.toLowerCase()}|${date}`))
    ) {
      continue;
    }
    events.push({
      id: `ast-${asset.id}`,
      date,
      category: 'assets',
      title: `${asset.assetCode} · ${asset.equipmentName}`,
      subtitle: `Asset Service · ${asset.branchLocation} · ${asset.operationalStatus}`,
      badgeText: 'PM LOG',
      searchHaystack: `${asset.assetCode} ${asset.equipmentName} ${asset.branchLocation} ${asset.assignedTo} ${asset.serialNumber}`.toLowerCase(),
      targetModule: 'assets',
      targetSubTab: 'inventory',
    });
  }

  // 4. Parts & Disposals / Turnovers
  for (const item of db.disposalItems ?? []) {
    const date = normalizeToIsoDate(item.turnoverDate);
    if (!date) continue;
    events.push({
      id: `dsp-${item.id}`,
      date,
      category: 'disposal',
      title: `${item.brand} ${item.model}`.trim() || item.equipmentType,
      subtitle: `${item.status} · Tag ${item.assetTag || '—'} · ${item.fromBranch} → ${item.endBranch}`,
      badgeText: item.status === 'For Disposal' ? 'DISPOSE' : item.status.toUpperCase(),
      searchHaystack: `${item.brand} ${item.model} ${item.assetTag} ${item.status} ${item.fromBranch} ${item.endBranch} ${item.equipmentType}`.toLowerCase(),
      targetModule: 'parts',
    });
  }

  // 5. Wi-Fi Vouchers & Submissions
  const voucherCodeDateKeys = new Set<string>();
  for (const v of db.wifiVouchers ?? []) {
    const date =
      normalizeToIsoDate(v.activatedAt) ||
      normalizeToIsoDate(v.date) ||
      normalizeToIsoDate(v.createdAt);
    if (!date) continue;
    if (v.voucherCode) {
      voucherCodeDateKeys.add(`${v.voucherCode.toLowerCase()}|${date}`);
    }
    events.push({
      id: `wv-${v.id}`,
      date,
      category: 'wifi',
      title: `${v.voucherCode}${v.employeeName ? ` · ${v.employeeName}` : ''}`,
      subtitle: `${v.status} · ${v.deviceType}${v.branchLocation ? ` · ${v.branchLocation}` : ''}`,
      badgeText: v.status.toUpperCase(),
      searchHaystack: `${v.voucherCode} ${v.employeeName} ${v.deviceType} ${v.status} ${v.branchLocation ?? ''} ${v.alias ?? ''}`.toLowerCase(),
      targetModule: 'comms',
      targetSubTab: 'wifi',
    });
  }

  for (const sub of voucherSubmissions) {
    const date = normalizeToIsoDate(sub.submittedAt);
    if (!date) continue;
    if (
      sub.voucherCode &&
      voucherCodeDateKeys.has(`${sub.voucherCode.toLowerCase()}|${date}`)
    ) {
      continue;
    }
    events.push({
      id: `wvs-${sub.id}`,
      date,
      category: 'wifi',
      title: `${sub.voucherCode} · ${sub.fullName}`,
      subtitle: `Portal Registration · ${sub.branchLocation} · ${sub.deviceType}`,
      badgeText: 'PORTAL',
      searchHaystack: `${sub.voucherCode} ${sub.fullName} ${sub.branchLocation} ${sub.deviceType} ${sub.department}`.toLowerCase(),
      targetModule: 'comms',
      targetSubTab: 'wifi',
    });
  }

  // 6. IT Notes & Handovers
  for (const note of itNotes) {
    const date = normalizeToIsoDate(note.createdAt) || normalizeToIsoDate(note.updatedAt);
    if (!date) continue;
    events.push({
      id: `note-${note.id}`,
      date,
      category: 'notes',
      title: note.title,
      subtitle: `${note.category} · ${note.branchLocation} · ${note.author}`,
      badgeText: note.category.toUpperCase(),
      searchHaystack: `${note.title} ${note.content} ${note.category} ${note.branchLocation} ${note.author} ${note.assetCode ?? ''}`.toLowerCase(),
      targetModule: 'team',
    });
  }

  // 7. Delta Alerts & AI Improvement Research
  for (const delta of cmmsDeltas) {
    const date = normalizeToIsoDate(delta.detectedAt);
    if (!date) continue;
    events.push({
      id: `dlt-${delta.id}`,
      date,
      category: 'alerts',
      title: delta.title,
      subtitle: `${delta.severity.toUpperCase()} · ${delta.category} · ${delta.status}`,
      badgeText: delta.severity === 'critical' ? 'CRIT' : delta.severity === 'warning' ? 'WARN' : 'INFO',
      searchHaystack: `${delta.title} ${delta.summary} ${delta.category} ${delta.severity} ${delta.status}`.toLowerCase(),
      targetModule: 'dashboard',
    });
  }

  for (const prop of improvementProposals) {
    const date = normalizeToIsoDate(prop.createdAt);
    if (!date) continue;
    events.push({
      id: `res-${prop.id}`,
      date,
      category: 'alerts',
      title: `Research: ${prop.title}`,
      subtitle: `${prop.priority.toUpperCase()} · ${prop.focusArea} · ${prop.status}`,
      badgeText: 'AI IDEA',
      searchHaystack: `${prop.title} ${prop.focusArea} ${prop.category} ${prop.recommendation}`.toLowerCase(),
      targetModule: 'dashboard',
    });
  }

  return events.sort((a, b) => {
    const pDiff = CATEGORY_PRIORITY[a.category] - CATEGORY_PRIORITY[b.category];
    if (pDiff !== 0) return pDiff;
    return a.title.localeCompare(b.title);
  });
}
