import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
} from 'lucide-react';
import type { ActiveModule, MaintenanceTask } from '../../types/cmms';
import {
  CALENDAR_CATEGORIES,
  CALENDAR_CATEGORY_MAP,
  type CalendarCategoryId,
  type UnifiedCalendarEvent,
  getLocalIsoDate,
} from '../../utils/calendarEvents';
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
  onSelectPmTask?: (task: MaintenanceTask) => void;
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
  onSelectPmTask,
  onNavigateModule,
}) => {
  const [activeCategories, setActiveCategories] = useState<Set<CalendarCategoryId>>(
    () => new Set(CALENDAR_CATEGORIES.map((c) => c.id))
  );
  const [localSearch, setLocalSearch] = useState('');
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const [focusedEventId, setFocusedEventId] = useState<string | null>(null);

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

  return (
    <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
      {/* Calendar Header & Month Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-stone-200 dark:border-stone-800">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
            <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100 whitespace-nowrap">
              {calendarData.monthLabel}
            </h2>
          </div>

          <select
            value={calendarYear}
            onChange={(e) => onChangeYear(Number(e.target.value))}
            aria-label="Select Calendar Year"
            className="px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1">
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
              className="p-1.5 rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                onChangeYear(now.getFullYear());
                onChangeMonth(now.getMonth());
              }}
              className="px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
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
              className="p-1.5 rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {showSearchInput && (
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Filter events, asset, ticket #, branch..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
          )}
          <span className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums whitespace-nowrap">
            {monthCategoryCounts.monthTotal} synced events this month
          </span>
        </div>
      </div>

      {/* Color-Coded Synced Layer Filter & Legend Bar */}
      <div className="px-4 py-2.5 border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/50 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() =>
            setActiveCategories(new Set(CALENDAR_CATEGORIES.map((c) => c.id)))
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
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
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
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

      {/* Weekday Headers */}
      <div className="grid grid-cols-7 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <div
            key={d}
            className="px-3 py-2 text-center border-r last:border-r-0 border-stone-200 dark:border-stone-800"
          >
            {d}
          </div>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7">
        {calendarData.cells.map((cell) => {
          const isToday = cell.dateStr === todayStr;
          const visibleDayEvents = cell.dayEvents.slice(0, MAX_EVENTS_PER_CELL);
          const hiddenCount = Math.max(0, cell.dayEvents.length - MAX_EVENTS_PER_CELL);

          return (
            <div
              key={cell.dateStr}
              onClick={() => {
                if (cell.dayEvents.length > 0) {
                  setFocusedEventId(null);
                  setInspectedDay(cell.dateStr);
                } else if (onAssignPm) {
                  onAssignPm(cell.dateStr);
                }
              }}
              title={
                cell.dayEvents.length > 0
                  ? `View ${cell.dayEvents.length} event(s) on ${cell.dateStr}`
                  : `Assign PM work order on ${cell.dateStr}`
              }
              className={`min-h-[132px] p-2 border-r border-b border-stone-200 dark:border-stone-800 flex flex-col gap-1.5 transition-colors cursor-pointer ${
                cell.inCurrentMonth
                  ? 'bg-white dark:bg-stone-900 hover:bg-orange-50/30 dark:hover:bg-stone-800/40'
                  : 'bg-stone-50/70 dark:bg-stone-950/60 text-stone-400 dark:text-stone-600 hover:bg-stone-100/70 dark:hover:bg-stone-900/60'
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
                  {onAssignPm && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAssignPm(cell.dateStr);
                      }}
                      title={`Assign PM on ${cell.dateStr}`}
                      className="text-[11px] font-medium text-stone-400 hover:text-orange-600 dark:hover:text-orange-400 px-1 rounded hover:bg-orange-50 dark:hover:bg-orange-950/40 transition-colors whitespace-nowrap"
                    >
                      + PM
                    </button>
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
        }}
        title={inspectedDay ? `Schedule & Activity · ${inspectedDay}` : 'Day Schedule'}
        subtitle={`${inspectedEvents.length} synced CMMS record${inspectedEvents.length === 1 ? '' : 's'} matching active filters`}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3">
          {(onAddBranchPm || onAssignPm) && inspectedDay && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200 dark:border-stone-800">
              <span className="text-xs text-stone-500 dark:text-stone-400">
                Click any item to inspect or open its source module.
              </span>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {onAddBranchPm && (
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Assign PM Work Order</span>
                  </button>
                )}
              </div>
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

                    <div className="flex items-center gap-1.5 shrink-0">
                      {ev.pmTask && onSelectPmTask && (
                        <button
                          type="button"
                          onClick={() => {
                            const task = ev.pmTask!;
                            setInspectedDay(null);
                            onSelectPmTask(task);
                          }}
                          className="px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-white/90 dark:bg-stone-900 text-stone-900 dark:text-stone-100 border border-stone-300 dark:border-stone-700 hover:bg-white transition-colors whitespace-nowrap"
                        >
                          Open Checklist
                        </button>
                      )}
                      {onNavigateModule && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectedDay(null);
                            onNavigateModule(ev.targetModule, ev.targetSubTab);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-white/90 dark:bg-stone-900 text-stone-900 dark:text-stone-100 border border-stone-300 dark:border-stone-700 hover:bg-white transition-colors whitespace-nowrap"
                        >
                          <span>{MODULE_LABELS[ev.targetModule]}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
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
