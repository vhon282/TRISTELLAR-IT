import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  List,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActiveModule,
  CalendarActivity,
  ItNote,
  MaintenanceTask,
} from '../../types/cmms';
import {
  CALENDAR_CATEGORIES,
  CALENDAR_CATEGORY_MAP,
  type CalendarCategoryId,
  type UnifiedCalendarEvent,
  getLocalIsoDate,
} from '../../utils/calendarEvents';
import {
  isCalendarVacantDate,
  isCalendarVacantDayIndex,
} from '../../utils/technicianSchedule';
import { Modal } from '../ui/Modal';

interface UnifiedCalendarViewProps {
  events: UnifiedCalendarEvent[];
  calendarYear: number;
  calendarMonth: number; // 0..11
  onChangeYear: (year: number) => void;
  onChangeMonth: (month: number) => void;
  externalSearchQuery?: string;
  showSearchInput?: boolean;
  onAssignPm?: (dateStr: string) => void;
  onAddBranchPm?: (dateStr: string) => void;
  onAddSchedule?: (dateStr: string) => void;
  onSelectPmTask?: (task: MaintenanceTask) => void;
  onDeletePmDate?: (task: MaintenanceTask, dateStr: string) => void | Promise<void>;
  onDeletePmTask?: (task: MaintenanceTask) => void | Promise<void>;
  onDeleteActivityDate?: (activity: CalendarActivity, dateStr: string) => void | Promise<void>;
  onDeleteActivity?: (activity: CalendarActivity) => void | Promise<void>;
  onDeleteNote?: (note: ItNote) => void | Promise<void>;
  onNavigateModule?: (module: ActiveModule, subTab?: string) => void;
}

const MODULE_LABELS: Record<ActiveModule, string> = {
  dashboard: 'Dashboard',
  'ai-office': 'AI Agent Office',
  assets: 'Asset Registry',
  maintenance: 'Preventive Maint.',
  parts: 'Parts & Disposal',
  licenses: 'Licenses & Supplies',
  comms: 'IT Comms Hub',
  helpdesk: 'Helpdesk Report',
  team: 'Team Chat & Notes',
  calendar: 'Operations Calendar',
};

const MAX_EVENTS_PER_CELL = 4;

export const UnifiedCalendarView: React.FC<UnifiedCalendarViewProps> = ({
  events,
  calendarYear,
  calendarMonth,
  onChangeYear,
  onChangeMonth,
  externalSearchQuery = '',
  showSearchInput = false,
  onAssignPm,
  onAddBranchPm,
  onAddSchedule,
  onSelectPmTask,
  onDeletePmDate,
  onDeletePmTask,
  onDeleteActivityDate,
  onDeleteActivity,
  onDeleteNote,
  onNavigateModule,
}) => {
  const [activeCategories, setActiveCategories] = useState<Set<CalendarCategoryId>>(
    () => new Set(CALENDAR_CATEGORIES.map((c) => c.id))
  );
  const [localSearch, setLocalSearch] = useState('');
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const [focusedEventId, setFocusedEventId] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [mobileViewMode, setMobileViewMode] = useState<'month' | 'agenda'>('month');
  const [selectedMobileDay, setSelectedMobileDay] = useState<string>(() => {
    const today = getLocalIsoDate();
    const prefix = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-`;
    return today.startsWith(prefix) ? today : `${prefix}01`;
  });

  const effectiveQuery = (showSearchInput ? localSearch : externalSearchQuery)
    .trim()
    .toLowerCase();

  const yearOptions = useMemo(() => {
    const years = new Set<number>([2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032]);
    years.add(calendarYear);
    for (const ev of events) {
      const y = Number(ev.date.slice(0, 4));
      if (Number.isFinite(y) && y >= 1990 && y <= 2100) {
        years.add(y);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [events, calendarYear]);

  const monthPrefix = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-`;

  // Events matching search query (used for per-category counts in the current month)
  const searchFilteredEvents = useMemo(() => {
    if (!effectiveQuery) return events;
    return events.filter(
      (ev) =>
        ev.searchHaystack.includes(effectiveQuery) ||
        ev.title.toLowerCase().includes(effectiveQuery) ||
        ev.subtitle.toLowerCase().includes(effectiveQuery)
    );
  }, [events, effectiveQuery]);

  const monthCategoryCounts = useMemo(() => {
    const counts: Record<CalendarCategoryId, number> = {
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
    let monthTotal = 0;
    for (const ev of searchFilteredEvents) {
      if (ev.date.startsWith(monthPrefix)) {
        counts[ev.category] = (counts[ev.category] ?? 0) + 1;
        monthTotal += 1;
      }
    }
    return { counts, monthTotal };
  }, [searchFilteredEvents, monthPrefix]);

  const visibleEvents = useMemo(() => {
    return searchFilteredEvents.filter((ev) => activeCategories.has(ev.category));
  }, [searchFilteredEvents, activeCategories]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, UnifiedCalendarEvent[]>();
    for (const ev of visibleEvents) {
      const list = map.get(ev.date);
      if (list) {
        list.push(ev);
      } else {
        map.set(ev.date, [ev]);
      }
    }
    return map;
  }, [visibleEvents]);

  const calendarData = useMemo(() => {
    const firstDayOfMonth = new Date(calendarYear, calendarMonth, 1);
    const startWeekday = firstDayOfMonth.getDay();
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(calendarYear, calendarMonth, 0).getDate();

    const cells: {
      dateStr: string;
      dayNum: number;
      inCurrentMonth: boolean;
      dayEvents: UnifiedCalendarEvent[];
    }[] = [];

    const pad = (n: number) => String(n).padStart(2, '0');

    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const prevM = calendarMonth === 0 ? 12 : calendarMonth;
      const prevY = calendarMonth === 0 ? calendarYear - 1 : calendarYear;
      const dateStr = `${prevY}-${pad(prevM)}-${pad(d)}`;
      cells.push({
        dateStr,
        dayNum: d,
        inCurrentMonth: false,
        dayEvents: eventsByDate.get(dateStr) ?? [],
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${calendarYear}-${pad(calendarMonth + 1)}-${pad(d)}`;
      cells.push({
        dateStr,
        dayNum: d,
        inCurrentMonth: true,
        dayEvents: eventsByDate.get(dateStr) ?? [],
      });
    }

    const remainder = cells.length % 7;
    if (remainder !== 0) {
      const needed = 7 - remainder;
      for (let d = 1; d <= needed; d++) {
        const nextM = calendarMonth === 11 ? 1 : calendarMonth + 2;
        const nextY = calendarMonth === 11 ? calendarYear + 1 : calendarYear;
        const dateStr = `${nextY}-${pad(nextM)}-${pad(d)}`;
        cells.push({
          dateStr,
          dayNum: d,
          inCurrentMonth: false,
          dayEvents: eventsByDate.get(dateStr) ?? [],
        });
      }
    }

    const monthLabel = firstDayOfMonth.toLocaleString('en-US', {
      month: 'long',
      year: 'numeric',
    });

    return { cells, monthLabel };
  }, [calendarYear, calendarMonth, eventsByDate]);

  const allSelected = activeCategories.size === CALENDAR_CATEGORIES.length;

  const toggleCategory = (catId: CalendarCategoryId) => {
    setActiveCategories((prev) => {
      if (prev.size === CALENDAR_CATEGORIES.length) {
        return new Set([catId]);
      }
      const next = new Set(prev);
      if (next.has(catId)) {
        next.delete(catId);
        if (next.size === 0) {
          return new Set(CALENDAR_CATEGORIES.map((c) => c.id));
        }
      } else {
        next.add(catId);
      }
      return next;
    });
  };

  const inspectedEvents = useMemo(() => {
    if (!inspectedDay) return [];
    return eventsByDate.get(inspectedDay) ?? [];
  }, [inspectedDay, eventsByDate]);

  const todayStr = getLocalIsoDate();
  const triggerAddSchedule = onAddSchedule || onAddBranchPm || onAssignPm;

  // Keep selected mobile day inside the active month when navigating months/years
  const effectiveSelectedMobileDay = selectedMobileDay.startsWith(monthPrefix)
    ? selectedMobileDay
    : todayStr.startsWith(monthPrefix)
      ? todayStr
      : `${monthPrefix}01`;

  const selectedMobileEvents = useMemo(
    () => eventsByDate.get(effectiveSelectedMobileDay) ?? [],
    [eventsByDate, effectiveSelectedMobileDay]
  );

  const monthAgendaGroups = useMemo(() => {
    const map = new Map<string, UnifiedCalendarEvent[]>();
    for (const ev of visibleEvents) {
      if (!ev.date.startsWith(monthPrefix)) continue;
      const list = map.get(ev.date);
      if (list) list.push(ev);
      else map.set(ev.date, [ev]);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [visibleEvents, monthPrefix]);

  const formatReadableDate = (iso: string): string => {
    const parts = iso.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return iso;
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const renderEventActions = (ev: UnifiedCalendarEvent, closeModalOnNav = false) => (
    <div className="flex flex-wrap items-center gap-1.5 shrink-0 sm:justify-end">
      {ev.pmTask && onSelectPmTask && (
        <button
          type="button"
          onClick={() => {
            const task = ev.pmTask!;
            if (closeModalOnNav) setInspectedDay(null);
            onSelectPmTask(task);
          }}
          className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-white/90 dark:bg-stone-900 text-stone-900 dark:text-stone-100 border border-stone-300 dark:border-stone-700 hover:bg-white transition-colors whitespace-nowrap"
        >
          Open Checklist
        </button>
      )}
      {ev.pmTask && ev.isRangeDay && onDeletePmDate && (
        <button
          type="button"
          onClick={async () => {
            const task = ev.pmTask!;
            const key = `day:${task.id}:${ev.date}`;
            if (confirmDeleteKey === key) {
              setConfirmDeleteKey(null);
              await onDeletePmDate(task, ev.date);
            } else {
              setConfirmDeleteKey(key);
            }
          }}
          title={
            confirmDeleteKey === `day:${ev.pmTask.id}:${ev.date}`
              ? `Click again to remove ${ev.date}`
              : `Remove only ${ev.date} from this schedule`
          }
          className={`inline-flex items-center gap-1 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
            confirmDeleteKey === `day:${ev.pmTask.id}:${ev.date}`
              ? 'bg-amber-600 border-amber-600 text-white hover:bg-amber-700'
              : 'bg-white/90 dark:bg-stone-900 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40'
          }`}
        >
          <Trash2 className="w-3 h-3" />
          <span>
            {confirmDeleteKey === `day:${ev.pmTask.id}:${ev.date}` ? 'Confirm day?' : 'Delete day'}
          </span>
        </button>
      )}
      {ev.pmTask && onDeletePmTask && (
        <button
          type="button"
          onClick={async () => {
            const task = ev.pmTask!;
            const key = `all:${task.id}`;
            if (confirmDeleteKey === key) {
              setConfirmDeleteKey(null);
              await onDeletePmTask(task);
            } else {
              setConfirmDeleteKey(key);
            }
          }}
          title={
            confirmDeleteKey === `all:${ev.pmTask.id}`
              ? 'Click again to confirm delete'
              : ev.isRangeDay
                ? `Delete entire schedule (${ev.pmTask.scheduledDate} → ${ev.pmTask.endDate})`
                : 'Delete maintenance schedule'
          }
          className={`inline-flex items-center gap-1 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
            confirmDeleteKey === `all:${ev.pmTask.id}`
              ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
              : 'bg-white/90 dark:bg-stone-900 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          }`}
        >
          <Trash2 className="w-3 h-3" />
          <span>
            {confirmDeleteKey === `all:${ev.pmTask.id}`
              ? ev.isRangeDay
                ? 'Confirm all?'
                : 'Confirm?'
              : ev.isRangeDay
                ? 'Delete all'
                : 'Delete'}
          </span>
        </button>
      )}
      {ev.activity && ev.isRangeDay && onDeleteActivityDate && (
        <button
          type="button"
          onClick={async () => {
            const act = ev.activity!;
            const key = `act-day:${act.id}:${ev.date}`;
            if (confirmDeleteKey === key) {
              setConfirmDeleteKey(null);
              await onDeleteActivityDate(act, ev.date);
            } else {
              setConfirmDeleteKey(key);
            }
          }}
          title={`Remove only ${ev.date} from this activity`}
          className={`inline-flex items-center gap-1 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
            confirmDeleteKey === `act-day:${ev.activity.id}:${ev.date}`
              ? 'bg-amber-600 border-amber-600 text-white hover:bg-amber-700'
              : 'bg-white/90 dark:bg-stone-900 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40'
          }`}
        >
          <Trash2 className="w-3 h-3" />
          <span>
            {confirmDeleteKey === `act-day:${ev.activity.id}:${ev.date}`
              ? 'Confirm day?'
              : 'Delete day'}
          </span>
        </button>
      )}
      {ev.activity && onDeleteActivity && (
        <button
          type="button"
          onClick={async () => {
            const act = ev.activity!;
            const key = `act-all:${act.id}`;
            if (confirmDeleteKey === key) {
              setConfirmDeleteKey(null);
              await onDeleteActivity(act);
            } else {
              setConfirmDeleteKey(key);
            }
          }}
          title={
            ev.isRangeDay
              ? `Delete entire activity (${ev.activity.startDate} → ${ev.activity.endDate})`
              : 'Delete activity'
          }
          className={`inline-flex items-center gap-1 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
            confirmDeleteKey === `act-all:${ev.activity.id}`
              ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
              : 'bg-white/90 dark:bg-stone-900 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          }`}
        >
          <Trash2 className="w-3 h-3" />
          <span>
            {confirmDeleteKey === `act-all:${ev.activity.id}`
              ? ev.isRangeDay
                ? 'Confirm all?'
                : 'Confirm?'
              : ev.isRangeDay
                ? 'Delete all'
                : 'Delete'}
          </span>
        </button>
      )}
      {ev.note && onDeleteNote && (
        <button
          type="button"
          onClick={async () => {
            const note = ev.note!;
            const key = `note:${note.id}`;
            if (confirmDeleteKey === key) {
              setConfirmDeleteKey(null);
              await onDeleteNote(note);
            } else {
              setConfirmDeleteKey(key);
            }
          }}
          title="Delete note"
          className={`inline-flex items-center gap-1 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap ${
            confirmDeleteKey === `note:${ev.note.id}`
              ? 'bg-rose-600 border-rose-600 text-white hover:bg-rose-700'
              : 'bg-white/90 dark:bg-stone-900 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40'
          }`}
        >
          <Trash2 className="w-3 h-3" />
          <span>{confirmDeleteKey === `note:${ev.note.id}` ? 'Confirm?' : 'Delete'}</span>
        </button>
      )}
      {onNavigateModule && ev.targetModule !== 'calendar' && (
        <button
          type="button"
          onClick={() => {
            if (closeModalOnNav) setInspectedDay(null);
            onNavigateModule(ev.targetModule, ev.targetSubTab);
          }}
          className="inline-flex items-center gap-1 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-white/90 dark:bg-stone-900 text-stone-900 dark:text-stone-100 border border-stone-300 dark:border-stone-700 hover:bg-white transition-colors whitespace-nowrap"
        >
          <span>{MODULE_LABELS[ev.targetModule]}</span>
          <ArrowUpRight className="w-3 h-3" />
        </button>
      )}
    </div>
  );

  return (
    <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
      {/* Calendar Header & Month Navigation */}
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-3 border-b border-stone-200 dark:border-stone-800">
        <div className="flex flex-wrap items-center justify-between md:justify-start gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarDays className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
            <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 whitespace-nowrap">
              {calendarData.monthLabel}
            </h2>
            <select
              value={calendarYear}
              onChange={(e) => onChangeYear(Number(e.target.value))}
              aria-label="Select Calendar Year"
              className="min-h-[36px] md:min-h-0 px-2 py-1 text-xs font-mono tabular-nums rounded-md border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (calendarMonth === 0) {
                  onChangeMonth(11);
                  onChangeYear(calendarYear - 1);
                } else {
                  onChangeMonth(calendarMonth - 1);
                }
              }}
              aria-label="Previous month"
              className="min-w-[38px] min-h-[38px] md:min-w-0 md:min-h-0 inline-flex items-center justify-center p-1.5 rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                onChangeYear(now.getFullYear());
                onChangeMonth(now.getMonth());
                setSelectedMobileDay(getLocalIsoDate());
              }}
              className="min-h-[38px] md:min-h-0 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                if (calendarMonth === 11) {
                  onChangeMonth(0);
                  onChangeYear(calendarYear + 1);
                } else {
                  onChangeMonth(calendarMonth + 1);
                }
              }}
              aria-label="Next month"
              className="min-w-[38px] min-h-[38px] md:min-w-0 md:min-h-0 inline-flex items-center justify-center p-1.5 rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-2.5 w-full md:w-auto">
          {showSearchInput && (
            <div className="relative flex-1 md:flex-initial md:w-64">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Filter events, asset, ticket #, branch..."
                className="w-full min-h-[40px] md:min-h-0 pl-8 pr-8 py-1.5 text-sm md:text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => setLocalSearch('')}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            {/* Mobile Month / Agenda Toggle */}
            <div className="inline-flex md:hidden items-center p-0.5 rounded-lg bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 shrink-0">
              <button
                type="button"
                onClick={() => setMobileViewMode('month')}
                className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mobileViewMode === 'month'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Month</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileViewMode('agenda')}
                className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mobileViewMode === 'agenda'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Agenda</span>
              </button>
            </div>

            <span className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums whitespace-nowrap">
              {monthCategoryCounts.monthTotal}{' '}
              <span className="md:hidden">events</span>
              <span className="hidden md:inline">synced events this month</span>
            </span>
          </div>
        </div>
      </div>

      {/* Color-Coded Synced Layer Filter & Legend Bar (scrollable single row on mobile) */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/50 flex flex-nowrap md:flex-wrap items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() =>
            setActiveCategories(new Set(CALENDAR_CATEGORIES.map((c) => c.id)))
          }
          className={`inline-flex items-center gap-1.5 min-h-[34px] md:min-h-0 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            allSelected
              ? 'bg-stone-900 text-white border-stone-900 dark:bg-stone-100 dark:text-stone-900 dark:border-stone-100'
              : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800'
          }`}
        >
          <span>All Data</span>
          <span className="font-mono tabular-nums opacity-80">
            {monthCategoryCounts.monthTotal}
          </span>
        </button>

        {CALENDAR_CATEGORIES.map((cat) => {
          const isSelected = activeCategories.has(cat.id);
          const count = monthCategoryCounts.counts[cat.id] ?? 0;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => toggleCategory(cat.id)}
              title={`Toggle ${cat.label} (${count} this month)`}
              className={`inline-flex items-center gap-1.5 min-h-[34px] md:min-h-0 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? allSelected
                    ? 'bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200 border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800'
                    : cat.activeFilterClass
                  : 'bg-stone-100/70 dark:bg-stone-900/40 text-stone-400 dark:text-stone-500 border-stone-200/70 dark:border-stone-800 opacity-65 hover:opacity-100'
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                  !allSelected && isSelected ? 'bg-white' : cat.swatchClass
                }`}
              />
              <span>{cat.label}</span>
              <span className="font-mono tabular-nums opacity-80">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile Compact Month Grid + Selected-Day Panel / Agenda View */}
      <div className="md:hidden">
        {mobileViewMode === 'month' ? (
          <div>
            {/* Compact Mobile Weekday Headers */}
            <div className="grid grid-cols-7 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold text-stone-500 dark:text-stone-400">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, idx) => {
                const isVacantCol = isCalendarVacantDayIndex(idx);
                return (
                  <div
                    key={`${d}-${idx}`}
                    className={`py-2 text-center border-r last:border-r-0 border-stone-200 dark:border-stone-800 flex flex-col items-center justify-center leading-tight ${
                      isVacantCol
                        ? 'bg-rose-50/70 dark:bg-rose-950/25 text-rose-700 dark:text-rose-300'
                        : ''
                    }`}
                  >
                    <span>{d}</span>
                    {isVacantCol && (
                      <span className="text-[9px] font-normal opacity-80">Off</span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Compact Mobile 7-Column Date Grid (dot indicators, zero clipping) */}
            <div className="grid grid-cols-7 border-b border-stone-200 dark:border-stone-800">
              {calendarData.cells.map((cell, idx) => {
                const isToday = cell.dateStr === todayStr;
                const isSelected = cell.dateStr === effectiveSelectedMobileDay;
                const isVacantCol = isCalendarVacantDayIndex(idx % 7);
                const dotCategories = Array.from(
                  new Set(cell.dayEvents.map((e) => e.category))
                ).slice(0, 4);

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => {
                      setConfirmDeleteKey(null);
                      setSelectedMobileDay(cell.dateStr);
                      if (!cell.inCurrentMonth) {
                        const [y, m] = cell.dateStr.split('-').map(Number);
                        if (Number.isFinite(y) && Number.isFinite(m)) {
                          onChangeYear(y);
                          onChangeMonth(m - 1);
                        }
                      }
                    }}
                    aria-label={`${cell.dateStr}${isVacantCol ? ' (Vacant)' : ''}, ${cell.dayEvents.length} events`}
                    aria-pressed={isSelected}
                    className={`min-h-[54px] px-1 py-1.5 border-r border-b border-stone-200 dark:border-stone-800 flex flex-col items-center justify-between gap-1 transition-colors ${
                      isSelected
                        ? 'bg-orange-50/90 dark:bg-orange-950/40 ring-2 ring-inset ring-orange-500'
                        : !cell.inCurrentMonth
                          ? 'bg-stone-50/70 dark:bg-stone-950/60 text-stone-400 dark:text-stone-600'
                          : isVacantCol
                            ? 'bg-rose-50/35 dark:bg-rose-950/15'
                            : 'bg-white dark:bg-stone-900 active:bg-stone-100 dark:active:bg-stone-800'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono tabular-nums font-semibold ${
                        isToday
                          ? 'bg-orange-600 text-white'
                          : isSelected
                            ? 'text-orange-700 dark:text-orange-300'
                            : cell.inCurrentMonth
                              ? 'text-stone-800 dark:text-stone-200'
                              : 'text-stone-400 dark:text-stone-600'
                      }`}
                    >
                      {cell.dayNum}
                    </span>

                    <div className="h-2.5 flex items-center justify-center gap-0.5">
                      {dotCategories.map((catId) => (
                        <span
                          key={catId}
                          className={`w-1.5 h-1.5 rounded-full ${CALENDAR_CATEGORY_MAP[catId].swatchClass}`}
                        />
                      ))}
                      {cell.dayEvents.length > dotCategories.length && (
                        <span className="text-[8px] leading-none font-mono text-stone-500 dark:text-stone-400 ml-0.5">
                          +{cell.dayEvents.length - dotCategories.length}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Mobile Selected-Day Details Panel */}
            <div className="p-3 space-y-3 bg-stone-50/40 dark:bg-stone-950/30">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                    {formatReadableDate(effectiveSelectedMobileDay)}
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
                    {isCalendarVacantDate(effectiveSelectedMobileDay) ? (
                      <span className="text-rose-700 dark:text-rose-300 font-medium">
                        Vacant · Day off (no scheduling on Thu & Sun)
                      </span>
                    ) : (
                      `${selectedMobileEvents.length} record${selectedMobileEvents.length === 1 ? '' : 's'} matching filters`
                    )}
                  </p>
                </div>

                {!isCalendarVacantDate(effectiveSelectedMobileDay) && triggerAddSchedule && (
                  <button
                    type="button"
                    onClick={() => triggerAddSchedule(effectiveSelectedMobileDay)}
                    className="inline-flex items-center gap-1 min-h-[40px] px-3 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Schedule</span>
                  </button>
                )}
              </div>

              {selectedMobileEvents.length === 0 ? (
                <div className="py-6 px-3 text-center rounded-lg border border-dashed border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {isCalendarVacantDate(effectiveSelectedMobileDay)
                      ? 'This date is reserved as a vacant day off.'
                      : 'Nothing scheduled on this date yet.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedMobileEvents.map((ev) => {
                    const meta = CALENDAR_CATEGORY_MAP[ev.category];
                    return (
                      <div
                        key={ev.id}
                        className={`p-3 rounded-lg border space-y-2.5 ${meta.chipClass}`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold text-white ${meta.swatchClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="font-semibold opacity-85">{ev.badgeText}</span>
                          </div>
                          <p className="text-xs font-semibold break-words">{ev.title}</p>
                          <p className="text-[11px] opacity-85 break-words">{ev.subtitle}</p>
                        </div>
                        {renderEventActions(ev, false)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Mobile Chronological Agenda View */
          <div className="p-3 space-y-4">
            {monthAgendaGroups.length === 0 ? (
              <div className="py-10 text-center text-xs text-stone-500 dark:text-stone-400">
                No scheduled events in {calendarData.monthLabel} match your active filters.
              </div>
            ) : (
              monthAgendaGroups.map(([dateStr, dayEvents]) => {
                const isToday = dateStr === todayStr;
                const isVacant = isCalendarVacantDate(dateStr);
                return (
                  <div key={dateStr} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-stone-200 dark:border-stone-800">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate">
                          {formatReadableDate(dateStr)}
                        </h3>
                        {isToday && (
                          <span className="text-[10px] font-semibold text-orange-600 dark:text-orange-400 shrink-0">
                            Today
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                          {dayEvents.length}
                        </span>
                        {!isVacant && triggerAddSchedule && (
                          <button
                            type="button"
                            onClick={() => triggerAddSchedule(dateStr)}
                            className="inline-flex items-center gap-1 min-h-[32px] px-2 text-[11px] font-semibold rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:border-orange-400"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {dayEvents.map((ev) => {
                        const meta = CALENDAR_CATEGORY_MAP[ev.category];
                        return (
                          <div
                            key={ev.id}
                            className={`p-3 rounded-lg border space-y-2.5 ${meta.chipClass}`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-bold text-white ${meta.swatchClass}`}
                                >
                                  {meta.label}
                                </span>
                                <span className="font-semibold opacity-85">{ev.badgeText}</span>
                              </div>
                              <p className="text-xs font-semibold break-words">{ev.title}</p>
                              <p className="text-[11px] opacity-85 break-words">{ev.subtitle}</p>
                            </div>
                            {renderEventActions(ev, false)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Desktop Weekday Headers */}
      <div className="hidden md:grid grid-cols-7 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, idx) => {
          const isVacantCol = isCalendarVacantDayIndex(idx);
          return (
            <div
              key={d}
              title={isVacantCol ? 'Vacant / Day Off — scheduling is disabled' : undefined}
              className={`px-2 py-2 text-center border-r last:border-r-0 border-stone-200 dark:border-stone-800 flex flex-col items-center justify-center gap-0.5 ${
                isVacantCol
                  ? 'bg-rose-50/70 dark:bg-rose-950/25 text-rose-700 dark:text-rose-300'
                  : ''
              }`}
            >
              <span>{d}</span>
              {isVacantCol && (
                <span className="text-[9px] font-medium tracking-normal normal-case opacity-85">
                  Vacant
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop Calendar Cells */}
      <div className="hidden md:grid grid-cols-7">
        {calendarData.cells.map((cell, idx) => {
          const isToday = cell.dateStr === todayStr;
          const isVacantCol = isCalendarVacantDayIndex(idx % 7);
          const visibleDayEvents = cell.dayEvents.slice(0, MAX_EVENTS_PER_CELL);
          const hiddenCount = Math.max(0, cell.dayEvents.length - MAX_EVENTS_PER_CELL);
          const triggerAdd = onAddSchedule || onAddBranchPm || onAssignPm;

          return (
            <div
              key={cell.dateStr}
              onClick={() => {
                if (cell.dayEvents.length > 0) {
                  setFocusedEventId(null);
                  setInspectedDay(cell.dateStr);
                } else if (!isVacantCol && triggerAdd) {
                  triggerAdd(cell.dateStr);
                }
              }}
              title={
                cell.dayEvents.length > 0
                  ? `View ${cell.dayEvents.length} event(s) on ${cell.dateStr}`
                  : isVacantCol
                  ? `${cell.dateStr} (Vacant · Day off — no schedule allowed)`
                  : `Add schedule on ${cell.dateStr}`
              }
              className={`min-h-[132px] p-2 border-r border-b border-stone-200 dark:border-stone-800 flex flex-col gap-1.5 transition-colors ${
                isVacantCol ? 'cursor-default' : 'cursor-pointer'
              } ${
                !cell.inCurrentMonth
                  ? 'bg-stone-50/70 dark:bg-stone-950/60 text-stone-400 dark:text-stone-600 hover:bg-stone-100/70 dark:hover:bg-stone-900/60'
                  : isVacantCol
                  ? 'bg-rose-50/30 dark:bg-rose-950/15'
                  : 'bg-white dark:bg-stone-900 hover:bg-orange-50/30 dark:hover:bg-stone-800/40'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFocusedEventId(null);
                    setInspectedDay(cell.dateStr);
                  }}
                  className={`text-xs font-mono tabular-nums font-semibold px-1.5 py-0.5 rounded transition-colors ${
                    isToday
                      ? 'bg-orange-600 text-white'
                      : cell.inCurrentMonth
                      ? 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                      : 'text-stone-400 dark:text-stone-600 hover:bg-stone-200/60 dark:hover:bg-stone-800'
                  }`}
                >
                  {cell.dayNum}
                </button>

                <div className="flex items-center gap-1">
                  {cell.dayEvents.length > 0 && (
                    <span className="text-[10px] font-mono tabular-nums text-stone-400 dark:text-stone-500">
                      {cell.dayEvents.length}
                    </span>
                  )}
                  {isVacantCol ? (
                    <span className="text-[9px] font-medium uppercase tracking-wide text-rose-500/80 dark:text-rose-400/80 px-1 py-0.5 rounded bg-rose-100/60 dark:bg-rose-950/40">
                      Vacant
                    </span>
                  ) : (
                    triggerAdd && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerAdd(cell.dateStr);
                        }}
                        title={`Add schedule on ${cell.dateStr}`}
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-stone-500 dark:text-stone-400 hover:text-orange-600 dark:hover:text-orange-400 px-1.5 py-0.5 rounded border border-stone-200/80 dark:border-stone-700/80 bg-white/80 dark:bg-stone-900/80 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-orange-50 dark:hover:bg-orange-950/40 transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-2.5 h-2.5" />
                        <span>Schedule</span>
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="space-y-1 flex-1">
                {visibleDayEvents.map((ev) => {
                  const meta = CALENDAR_CATEGORY_MAP[ev.category];
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (ev.pmTask && onSelectPmTask) {
                          onSelectPmTask(ev.pmTask);
                          return;
                        }
                        setFocusedEventId(ev.id);
                        setInspectedDay(cell.dateStr);
                      }}
                      className={`w-full text-left px-1.5 py-1 rounded border text-[11px] leading-tight transition-colors ${meta.chipClass}`}
                    >
                      <div className="flex items-center justify-between gap-1 font-semibold">
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <span
                            className={`text-[9px] font-mono font-bold px-1 rounded text-white shrink-0 ${meta.swatchClass}`}
                          >
                            {meta.shortTag}
                          </span>
                          <span className="truncate">{ev.title}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[9px] opacity-80">
                          {ev.badgeText}
                        </span>
                      </div>
                      <div className="text-[10px] opacity-80 truncate mt-0.5">
                        {ev.subtitle}
                      </div>
                    </button>
                  );
                })}

                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFocusedEventId(null);
                      setInspectedDay(cell.dateStr);
                    }}
                    className="w-full text-center px-2 py-1 rounded border border-dashed border-stone-300 dark:border-stone-700 text-[10px] font-mono font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                  >
                    +{hiddenCount} more event{hiddenCount === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Day Inspector Modal */}
      <Modal
        isOpen={Boolean(inspectedDay)}
        onClose={() => {
          setInspectedDay(null);
          setFocusedEventId(null);
          setConfirmDeleteKey(null);
        }}
        title={inspectedDay ? `Schedule & Activity · ${inspectedDay}` : 'Day Schedule'}
        subtitle={`${inspectedEvents.length} synced CMMS record${inspectedEvents.length === 1 ? '' : 's'} matching active filters`}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3">
          {inspectedDay && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200 dark:border-stone-800">
              {isCalendarVacantDate(inspectedDay) ? (
                <span className="text-xs font-medium text-rose-700 dark:text-rose-300">
                  Vacant / Day Off — scheduling is restricted on Thursdays & Sundays.
                </span>
              ) : (
                <>
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    Click any item to inspect or open its source module.
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onAddSchedule && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = inspectedDay;
                          setInspectedDay(null);
                          onAddSchedule(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Schedule</span>
                      </button>
                    )}
                    {!onAddSchedule && onAddBranchPm && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = inspectedDay;
                          setInspectedDay(null);
                          onAddBranchPm(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/70 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Branch</span>
                      </button>
                    )}
                    {onAssignPm && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = inspectedDay;
                          setInspectedDay(null);
                          onAssignPm(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Full PM Form</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {inspectedEvents.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-500 dark:text-stone-400">
              No CMMS records fall on this date under the active category filters.
            </div>
          ) : (
            <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
              {inspectedEvents.map((ev) => {
                const meta = CALENDAR_CATEGORY_MAP[ev.category];
                const isFocused = ev.id === focusedEventId;
                return (
                  <div
                    key={ev.id}
                    className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${meta.chipClass} ${
                      isFocused ? 'ring-2 ring-orange-500' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold text-white ${meta.swatchClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="font-semibold opacity-85">{ev.badgeText}</span>
                      </div>
                      <p className="text-xs font-semibold break-words">{ev.title}</p>
                      <p className="text-[11px] opacity-85 break-words">{ev.subtitle}</p>
                    </div>

                    {renderEventActions(ev, true)}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
