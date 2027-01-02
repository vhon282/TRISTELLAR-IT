import type {
  ActiveModule,
  CalendarActivity,
  CmmsDatabase,
  CmmsDelta,
  ItNote,
  MaintenanceTask,
  WifiVoucherSubmission,
} from '../types/cmms';
import { isCalendarVacantDate, isTechnicianDayOff } from './technicianSchedule';

export type CalendarCategoryId =
  | 'pm_done'
  | 'pm_pending'
  | 'activity'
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
    id: 'activity',
    label: 'Activities',
    shortTag: 'ACT',
    swatchClass: 'bg-fuchsia-600',
    chipClass:
      'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-950 hover:bg-fuchsia-100 dark:bg-fuchsia-950/40 dark:border-fuchsia-800/70 dark:text-fuchsia-200 dark:hover:bg-fuchsia-950/70',
    activeFilterClass:
      'bg-fuchsia-600 text-white border-fuchsia-600',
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
    label: 'Delta Alerts',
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
  activity?: CalendarActivity;
  note?: ItNote;
  isRangeDay?: boolean;
}

const CATEGORY_PRIORITY: Record<CalendarCategoryId, number> = {
  pm_pending: 1,
  pm_done: 2,
  activity: 3,
  alerts: 4,
  helpdesk: 5,
  assets: 6,
  disposal: 7,
  notes: 8,
  wifi: 9,
};

export const CALENDAR_CATEGORY_HEX: Record<CalendarCategoryId, string> = {
  pm_done: '#10b981',
  pm_pending: '#f43f5e',
  activity: '#c026d3',
  helpdesk: '#0ea5e9',
  assets: '#6366f1',
  disposal: '#f59e0b',
  wifi: '#14b8a6',
  notes: '#8b5cf6',
  alerts: '#f97316',
};

const MONTH_ABBR_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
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
  if (
    !trimmed ||
    trimmed === '-' ||
    trimmed === '—' ||
    trimmed.toLowerCase() === 'pending' ||
    trimmed.toLowerCase() === 'tbd' ||
    trimmed.toLowerCase() === 'n/a'
  ) {
    return null;
  }

  const pad = (n: number) => String(n).padStart(2, '0');

  // ISO timestamp with time zone / T separator -> convert to local calendar date
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getLocalIsoDate(parsed);
    }
  }

  // YYYY-MM-DD, YYYY/MM/DD, or YYYY.MM.DD (with optional time suffix)
  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\s.*)?$/.exec(trimmed);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  // Compact YYYYMMDD
  const compactYmd = /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (compactYmd) {
    const y = Number(compactYmd[1]);
    const m = Number(compactYmd[2]);
    const d = Number(compactYmd[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  // MM/DD/YYYY or DD/MM/YYYY (auto-detect DD/MM when first part > 12)
  const slash = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/.exec(trimmed);
  if (slash) {
    const p1 = Number(slash[1]);
    const p2 = Number(slash[2]);
    const rawY = Number(slash[3]);
    const y = rawY < 100 ? 2000 + rawY : rawY;
    if (y >= 1990 && y <= 2100) {
      let m = p1;
      let d = p2;
      if (p1 > 12 && p2 >= 1 && p2 <= 12) {
        d = p1;
        m = p2;
      }
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${pad(m)}-${pad(d)}`;
      }
    }
  }

  // DD-Mon-YYYY or DD Mon YYYY (e.g. "03-Dec-2026" or "3 Dec 2026")
  const dMonY = /^(\d{1,2})[-\s]([A-Za-z]+)[-\s,]+\s*(\d{2,4})$/.exec(trimmed);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_ABBR_MAP[dMonY[2].toLowerCase()];
    const rawY = Number(dMonY[3]);
    const y = rawY < 100 ? 2000 + rawY : rawY;
    if (m && y >= 1990 && y <= 2100 && d >= 1 && d <= 31) {
      return `${y}-${pad(m)}-${pad(d)}`;
    }
  }

  // Natural language dates like "December 3, 2026"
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
}

const MAX_PM_RANGE_DAYS = 62;

function getActiveDatesForMaintenanceRange(
  task: MaintenanceTask,
  extraExcludedDate?: string
): { dates: string[]; excludedCount: number } {
  const schedIso = normalizeToIsoDate(task.scheduledDate);
  const endIso = normalizeToIsoDate(task.endDate);
  if (!schedIso || !endIso || endIso <= schedIso) {
    return { dates: [], excludedCount: 0 };
  }

  const excludedSet = new Set<string>();
  for (const raw of task.excludedDates ?? []) {
    const iso = normalizeToIsoDate(raw);
    if (iso) excludedSet.add(iso);
  }
  if (extraExcludedDate) {
    const extraIso = normalizeToIsoDate(extraExcludedDate);
    if (extraIso) excludedSet.add(extraIso);
  }

  const [sy, sm, sd] = schedIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const cursor = new Date(sy, sm - 1, sd);
  const endObj = new Date(ey, em - 1, ed);
  const dates: string[] = [];
  let excludedCount = 0;

  while (cursor <= endObj && dates.length < MAX_PM_RANGE_DAYS) {
    const dIso = getLocalIsoDate(cursor);
    if (!isCalendarVacantDate(dIso) && !isTechnicianDayOff(task.technician, dIso)) {
      if (excludedSet.has(dIso)) {
        excludedCount += 1;
      } else {
        dates.push(dIso);
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return { dates, excludedCount };
}

function getActiveDatesForActivityRange(
  activity: CalendarActivity,
  extraExcludedDate?: string
): { dates: string[]; excludedCount: number } {
  const schedIso = normalizeToIsoDate(activity.startDate);
  const endIso = normalizeToIsoDate(activity.endDate);
  if (!schedIso || !endIso || endIso <= schedIso) {
    return { dates: [], excludedCount: 0 };
  }

  const excludedSet = new Set<string>();
  for (const raw of activity.excludedDates ?? []) {
    const iso = normalizeToIsoDate(raw);
    if (iso) excludedSet.add(iso);
  }
  if (extraExcludedDate) {
    const extraIso = normalizeToIsoDate(extraExcludedDate);
    if (extraIso) excludedSet.add(extraIso);
  }

  const [sy, sm, sd] = schedIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const cursor = new Date(sy, sm - 1, sd);
  const endObj = new Date(ey, em - 1, ed);
  const dates: string[] = [];
  let excludedCount = 0;

  while (cursor <= endObj && dates.length < MAX_PM_RANGE_DAYS) {
    const dIso = getLocalIsoDate(cursor);
    if (!isCalendarVacantDate(dIso)) {
      if (excludedSet.has(dIso)) {
        excludedCount += 1;
      } else {
        dates.push(dIso);
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return { dates, excludedCount };
}

/**
 * Removes a single date from a multi-day activity schedule.
 * Returns `null` if single-day or no remaining active dates exist.
 */
export function removeDateFromCalendarActivity(
  activity: CalendarActivity,
  dateStr: string
): CalendarActivity | null {
  const schedIso = normalizeToIsoDate(activity.startDate);
  const endIso = normalizeToIsoDate(activity.endDate);
  const targetIso = normalizeToIsoDate(dateStr);

  if (!targetIso || !schedIso || !endIso || endIso <= schedIso) {
    return null;
  }

  const { dates } = getActiveDatesForActivityRange(activity, targetIso);
  if (dates.length === 0) {
    return null;
  }

  const nextExcluded = new Set<string>();
  for (const raw of activity.excludedDates ?? []) {
    const iso = normalizeToIsoDate(raw);
    if (iso) nextExcluded.add(iso);
  }
  nextExcluded.add(targetIso);

  return {
    ...activity,
    excludedDates: Array.from(nextExcluded).sort(),
  };
}

/**
 * Removes a single date from a multi-day maintenance schedule.
 * Returns `null` if the task is single-day or has no remaining active dates
 * (signaling the caller to delete the entire task record).
 */
export function removeDateFromMaintenanceTask(
  task: MaintenanceTask,
  dateStr: string
): MaintenanceTask | null {
  const actualIso = normalizeToIsoDate(task.actualDate);
  const schedIso = normalizeToIsoDate(task.scheduledDate);
  const endIso = normalizeToIsoDate(task.endDate);
  const targetIso = normalizeToIsoDate(dateStr);

  if (!targetIso || actualIso || !schedIso || !endIso || endIso <= schedIso) {
    return null;
  }

  const { dates } = getActiveDatesForMaintenanceRange(task, targetIso);
  if (dates.length === 0) {
    return null;
  }

  const nextExcluded = new Set<string>();
  for (const raw of task.excludedDates ?? []) {
    const iso = normalizeToIsoDate(raw);
    if (iso) nextExcluded.add(iso);
  }
  nextExcluded.add(targetIso);

  return {
    ...task,
    excludedDates: Array.from(nextExcluded).sort(),
  };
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
  } = params;

  const events: UnifiedCalendarEvent[] = [];
  const pmAssetDateKeys = new Set<string>();

  // 1. Preventive Maintenance Work Orders (supports single-day and multi-day branch ranges)
  const pmTasks = maintenanceTasksOverride ?? db.maintenanceTasks ?? [];
  for (const task of pmTasks) {
    const actualIso = normalizeToIsoDate(task.actualDate);
    const schedIso = normalizeToIsoDate(task.scheduledDate);
    const endIso = normalizeToIsoDate(task.endDate);
    const startDate = actualIso || schedIso;
    if (!startDate) continue;

    const isDone = task.status === 'Done';
    const isRange = Boolean(!actualIso && schedIso && endIso && endIso > schedIso);
    const displayTitle =
      task.assetCode === 'BRANCH-PM'
        ? `${task.branchLocation} Branch PM`
        : `${task.assetCode} · ${task.equipmentName}`;

    if (isRange && schedIso && endIso) {
      const { dates, excludedCount } = getActiveDatesForMaintenanceRange(task);
      const totalDays = dates.length;
      const excludedNote = excludedCount > 0 ? ` · ${excludedCount} removed` : '';
      dates.forEach((d, idx) => {
        if (task.assetId) pmAssetDateKeys.add(`${task.assetId}|${d}`);
        if (task.assetCode) pmAssetDateKeys.add(`${task.assetCode.toLowerCase()}|${d}`);
        events.push({
          id: `pm-${task.id}-${d}`,
          date: d,
          category: isDone ? 'pm_done' : 'pm_pending',
          title: displayTitle,
          subtitle: `${schedIso} → ${endIso} (Day ${idx + 1} of ${totalDays}${excludedNote}) · ${task.technician} · ${task.branchLocation}`,
          badgeText: `D${idx + 1}/${totalDays}`,
          searchHaystack: `${task.assetCode} ${task.equipmentName} ${task.branchLocation} ${task.technician} ${task.seqNumber ?? ''} ${task.incharge ?? ''} ${task.remarks} ${schedIso} ${endIso}`.toLowerCase(),
          targetModule: 'maintenance',
          pmTask: task,
          isRangeDay: true,
        });
      });
      continue;
    }

    if (task.assetId) pmAssetDateKeys.add(`${task.assetId}|${startDate}`);
    if (task.assetCode) pmAssetDateKeys.add(`${task.assetCode.toLowerCase()}|${startDate}`);

    events.push({
      id: `pm-${task.id}`,
      date: startDate,
      category: isDone ? 'pm_done' : 'pm_pending',
      title: displayTitle,
      subtitle: `${task.quarter} ${task.year} · ${task.technician} · ${task.branchLocation}`,
      badgeText: task.assetCode === 'BRANCH-PM' ? 'BRANCH' : task.quarter,
      searchHaystack: `${task.assetCode} ${task.equipmentName} ${task.branchLocation} ${task.technician} ${task.seqNumber ?? ''} ${task.incharge ?? ''} ${task.remarks}`.toLowerCase(),
      targetModule: 'maintenance',
      pmTask: task,
    });
  }

  // 2. Helpdesk Tickets (logged/start date + distinct finish date when completed)
  for (const ticket of db.helpdeskTickets ?? []) {
    const startOrLogged =
      normalizeToIsoDate(ticket.date) || normalizeToIsoDate(ticket.dateStart);
    const finishIso = normalizeToIsoDate(ticket.dateFinish);
    const date = startOrLogged || finishIso;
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

    if (finishIso && finishIso !== date) {
      events.push({
        id: `hd-${ticket.id}-fin`,
        date: finishIso,
        category: 'helpdesk',
        title: `#${ticket.ticketNo} Closed · ${ticket.description || ticket.category}`,
        subtitle: `Finished${ticket.attendedBy ? ` by ${ticket.attendedBy}` : ''} · ${ticket.branchLocation || 'Branch'}`,
        badgeText: 'CLOSED',
        searchHaystack: `#${ticket.ticketNo} ${ticket.description} ${ticket.category} ${ticket.branchLocation} ${ticket.attendedBy} closed finished`.toLowerCase(),
        targetModule: 'helpdesk',
      });
    }
  }

  // 3. Asset Bundles & Asset Last Service Dates
  for (const bundle of db.assetBundles ?? []) {
    const date =
      normalizeToIsoDate(bundle.issuedDate) || normalizeToIsoDate(bundle.updatedAt);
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
      normalizeToIsoDate(v.submittedAt) ||
      normalizeToIsoDate(v.date) ||
      normalizeToIsoDate(v.createdAt) ||
      normalizeToIsoDate(v.expiredAt);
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
      note,
    });
  }

  // 6b. Scheduled Calendar Activities (supports single-day and multi-day ranges skipping Thu/Sun)
  for (const act of db.calendarActivities ?? []) {
    const startIso = normalizeToIsoDate(act.startDate);
    const endIso = normalizeToIsoDate(act.endDate);
    if (!startIso) continue;
    const isRange = Boolean(endIso && endIso > startIso);

    if (isRange && endIso) {
      const { dates, excludedCount } = getActiveDatesForActivityRange(act);
      const totalDays = dates.length;
      const excludedNote = excludedCount > 0 ? ` · ${excludedCount} removed` : '';
      dates.forEach((d, idx) => {
        events.push({
          id: `act-${act.id}-${d}`,
          date: d,
          category: 'activity',
          title: act.title,
          subtitle: `${startIso} → ${endIso} (Day ${idx + 1} of ${totalDays}${excludedNote}) · ${act.assignedTo} · ${act.branchLocation}`,
          badgeText: `D${idx + 1}/${totalDays}`,
          searchHaystack: `${act.title} ${act.branchLocation} ${act.assignedTo} ${act.notes ?? ''} ${startIso} ${endIso}`.toLowerCase(),
          targetModule: 'calendar',
          activity: act,
          isRangeDay: true,
        });
      });
      continue;
    }

    events.push({
      id: `act-${act.id}`,
      date: startIso,
      category: 'activity',
      title: act.title,
      subtitle: `${act.assignedTo} · ${act.branchLocation}${act.notes ? ` · ${act.notes}` : ''}`,
      badgeText: 'ACTIVITY',
      searchHaystack: `${act.title} ${act.branchLocation} ${act.assignedTo} ${act.notes ?? ''}`.toLowerCase(),
      targetModule: 'calendar',
      activity: act,
    });
  }

  // 7. Delta Alerts
  for (const delta of cmmsDeltas) {
    const date =
      normalizeToIsoDate(delta.detectedAt) || normalizeToIsoDate(delta.acknowledgedAt);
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

  return events.sort((a, b) => {
    const pDiff = CATEGORY_PRIORITY[a.category] - CATEGORY_PRIORITY[b.category];
    if (pDiff !== 0) return pDiff;
    return a.title.localeCompare(b.title);
  });
}
