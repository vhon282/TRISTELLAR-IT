/**
 * Recurring technician day-off rules.
 * Vhon's day off: Sunday (0) and Thursday (4).
 */
export const TECHNICIAN_DAYS_OFF: Record<string, readonly number[]> = {
  vhon: [0, 4],
};

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function parseIsoParts(dateIso: string): Date | null {
  const match = String(dateIso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

export function normalizeTechKey(technician?: string | null): string {
  return String(technician || '').trim().toLowerCase();
}

export function isVhonTechnician(technician?: string | null): boolean {
  return normalizeTechKey(technician) === 'vhon';
}

export function isDayIndexOffForTech(technician: string | undefined | null, weekdayIndex: number): boolean {
  const days = TECHNICIAN_DAYS_OFF[normalizeTechKey(technician)];
  return Boolean(days && days.includes(weekdayIndex));
}

export function isTechnicianDayOff(technician: string | undefined | null, dateIso: string): boolean {
  const dt = parseIsoParts(dateIso);
  if (!dt) return false;
  return isDayIndexOffForTech(technician, dt.getDay());
}

export function getDayOffSummary(technician?: string | null): string | null {
  if (isVhonTechnician(technician)) {
    return 'Thursdays & Sundays';
  }
  return null;
}

export function formatDayWithWeekday(dateIso: string): string {
  const dt = parseIsoParts(dateIso);
  if (!dt) return dateIso;
  const monthDay = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${monthDay} (${WEEKDAY_SHORT[dt.getDay()]})`;
}

export function splitRangeByTechnicianAvailability(
  technician: string | undefined | null,
  startIso: string,
  endIso: string,
  maxSpanDays = 62
): { workingDates: string[]; offDates: string[] } {
  const start = parseIsoParts(startIso);
  const end = parseIsoParts(endIso || startIso);
  if (!start || !end || end < start) {
    return { workingDates: [], offDates: [] };
  }
  const workingDates: string[] = [];
  const offDates: string[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  let count = 0;
  while (cursor <= end && count < maxSpanDays) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    const iso = `${y}-${m}-${d}`;
    if (isDayIndexOffForTech(technician, cursor.getDay())) {
      offDates.push(iso);
    } else {
      workingDates.push(iso);
    }
    cursor.setDate(cursor.getDate() + 1);
    count++;
  }
  return { workingDates, offDates };
}

/**
 * Recurring calendar-wide vacant / day-off weekdays: Sunday (0) and Thursday (4).
 */
export const CALENDAR_VACANT_DAYS: readonly number[] = [0, 4];

export function isCalendarVacantDayIndex(weekdayIndex: number): boolean {
  return CALENDAR_VACANT_DAYS.includes(weekdayIndex);
}

export function isCalendarVacantDate(dateIso: string): boolean {
  const dt = parseIsoParts(dateIso);
  if (!dt) return false;
  return isCalendarVacantDayIndex(dt.getDay());
}

export function splitRangeByCalendarAvailability(
  startIso: string,
  endIso: string,
  maxSpanDays = 62
): { availableDates: string[]; vacantDates: string[] } {
  const start = parseIsoParts(startIso);
  const end = parseIsoParts(endIso || startIso);
  if (!start || !end || end < start) {
    return { availableDates: [], vacantDates: [] };
  }
  const availableDates: string[] = [];
  const vacantDates: string[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  let count = 0;
  while (cursor <= end && count < maxSpanDays) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    const iso = `${y}-${m}-${d}`;
    if (isCalendarVacantDayIndex(cursor.getDay())) {
      vacantDates.push(iso);
    } else {
      availableDates.push(iso);
    }
    cursor.setDate(cursor.getDate() + 1);
    count++;
  }
  return { availableDates, vacantDates };
}

