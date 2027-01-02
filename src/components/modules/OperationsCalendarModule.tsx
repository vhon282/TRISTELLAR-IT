import React, { useMemo, useState } from 'react';
import { CalendarDays, ClipboardCheck, ExternalLink, Plus, X } from 'lucide-react';
import type {
  ActiveModule,
  CalendarActivity,
  CmmsDatabase,
  CmmsDelta,
  ItNote,
  MaintenanceTask,
  WifiVoucherSubmission,
} from '../../types/cmms';
import {
  buildUnifiedCalendarEvents,
  removeDateFromCalendarActivity,
  removeDateFromMaintenanceTask,
} from '../../utils/calendarEvents';
import { UnifiedCalendarView } from '../calendar/UnifiedCalendarView';
import { AddScheduleModal } from '../modals/AddScheduleModal';

interface OperationsCalendarModuleProps {
  db: CmmsDatabase;
  voucherSubmissions: WifiVoucherSubmission[];
  itNotes: ItNote[];
  cmmsDeltas: CmmsDelta[];
  authorName?: string;
  onNavigateModule: (module: ActiveModule, subTab?: string) => void;
  onAssignPmFromCalendar: (dateStr: string) => void;
  onSaveMaintenanceTask?: (task: MaintenanceTask) => void;
  onDeleteMaintenanceTask?: (taskId: string) => void;
  onSaveActivity?: (activity: CalendarActivity) => void;
  onDeleteActivity?: (activityId: string) => void;
  onSaveNote?: (note: ItNote) => void;
  onDeleteNote?: (noteId: string) => void;
}

export const OperationsCalendarModule: React.FC<OperationsCalendarModuleProps> = ({
  db,
  voucherSubmissions,
  itNotes,
  cmmsDeltas,
  authorName,
  onNavigateModule,
  onAssignPmFromCalendar,
  onSaveMaintenanceTask,
  onDeleteMaintenanceTask,
  onSaveActivity,
  onDeleteActivity,
  onSaveNote,
  onDeleteNote,
}) => {
  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().getMonth());
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleModalDate, setScheduleModalDate] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  const events = useMemo(
    () =>
      buildUnifiedCalendarEvents({
        db,
        voucherSubmissions,
        itNotes,
        cmmsDeltas,
      }),
    [db, voucherSubmissions, itNotes, cmmsDeltas]
  );

  const openAddSchedule = (dateStr?: string) => {
    setScheduleModalDate(dateStr);
    setScheduleModalOpen(true);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Operations Master Calendar
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
            <span className="sm:hidden">
              Synced timeline across PM, activities, tickets, notes & alerts ({events.length} records)
            </span>
            <span className="hidden sm:inline">
              Live color-coded timeline across PM schedules, activities, helpdesk tickets, asset bundles, disposals, Wi-Fi vouchers, IT notes, and alerts ({events.length} total dated records)
            </span>
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openAddSchedule()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span>Add Schedule</span>
          </button>
          <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
            <a
              href={`${import.meta.env.BASE_URL}calendar.html`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-0 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 text-orange-600 shrink-0" />
              <span className="sm:hidden">Solo</span>
              <span className="hidden sm:inline">Open Solo Page</span>
            </a>
            <button
              type="button"
              onClick={() => onNavigateModule('maintenance')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-0 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">PM List</span>
              <span className="hidden sm:inline">Open Preventive Maint.</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const pad = (n: number) => String(n).padStart(2, '0');
                onAssignPmFromCalendar(
                  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
                );
              }}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-0 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
            >
              <CalendarDays className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">PM Form</span>
              <span className="hidden sm:inline">Full PM Form</span>
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <UnifiedCalendarView
        events={events}
        calendarYear={calendarYear}
        calendarMonth={calendarMonth}
        onChangeYear={setCalendarYear}
        onChangeMonth={setCalendarMonth}
        showSearchInput
        onAssignPm={onAssignPmFromCalendar}
        onAddSchedule={(dateStr) => openAddSchedule(dateStr)}
        onDeletePmDate={
          onSaveMaintenanceTask || onDeleteMaintenanceTask
            ? (task, dateStr) => {
                const updated = removeDateFromMaintenanceTask(task, dateStr);
                if (!updated) {
                  onDeleteMaintenanceTask?.(task.id);
                  setNotice(
                    `Deleted ${task.branchLocation} maintenance schedule (${dateStr} was the last remaining date).`
                  );
                } else {
                  onSaveMaintenanceTask?.(updated);
                  setNotice(
                    `Removed ${dateStr} from ${task.branchLocation} maintenance schedule.`
                  );
                }
              }
            : undefined
        }
        onDeletePmTask={
          onDeleteMaintenanceTask
            ? (task) => {
                onDeleteMaintenanceTask(task.id);
                setNotice(
                  `Deleted ${task.branchLocation} maintenance schedule (${task.scheduledDate}${
                    task.endDate && task.endDate > task.scheduledDate ? ` → ${task.endDate}` : ''
                  }).`
                );
              }
            : undefined
        }
        onDeleteActivityDate={
          onSaveActivity || onDeleteActivity
            ? (act, dateStr) => {
                const updated = removeDateFromCalendarActivity(act, dateStr);
                if (!updated) {
                  onDeleteActivity?.(act.id);
                  setNotice(
                    `Deleted activity "${act.title}" (${dateStr} was the last remaining date).`
                  );
                } else {
                  onSaveActivity?.(updated);
                  setNotice(`Removed ${dateStr} from activity "${act.title}".`);
                }
              }
            : undefined
        }
        onDeleteActivity={
          onDeleteActivity
            ? (act) => {
                onDeleteActivity(act.id);
                setNotice(`Deleted activity "${act.title}".`);
              }
            : undefined
        }
        onDeleteNote={
          onDeleteNote
            ? (note) => {
                onDeleteNote(note.id);
                setNotice(`Deleted note "${note.title}".`);
              }
            : undefined
        }
        onNavigateModule={onNavigateModule}
      />

      <AddScheduleModal
        isOpen={scheduleModalOpen}
        initialDate={scheduleModalDate}
        authorName={authorName}
        onClose={() => setScheduleModalOpen(false)}
        onSaveMaintenance={(task) => {
          onSaveMaintenanceTask?.(task);
          setNotice(
            task.endDate && task.endDate > task.scheduledDate
              ? `Added ${task.branchLocation} maintenance from ${task.scheduledDate} to ${task.endDate} (${task.technician}).`
              : `Added ${task.branchLocation} maintenance on ${task.scheduledDate} (${task.technician}).`
          );
        }}
        onSaveNote={(note) => {
          onSaveNote?.(note);
          setNotice(`Added note "${note.title}" on ${note.createdAt}.`);
        }}
        onSaveActivity={(act) => {
          onSaveActivity?.(act);
          setNotice(
            act.endDate && act.endDate > act.startDate
              ? `Added activity "${act.title}" from ${act.startDate} to ${act.endDate}.`
              : `Added activity "${act.title}" on ${act.startDate}.`
          );
        }}
      />
    </div>
  );
};
