import React, { useMemo, useState } from 'react';
import { CalendarDays, ClipboardCheck, ExternalLink, Plus, X } from 'lucide-react';
import type {
  ActiveModule,
  CmmsDatabase,
  CmmsDelta,
  ItNote,
  MaintenanceTask,
  WifiVoucherSubmission,
} from '../../types/cmms';
import { buildUnifiedCalendarEvents } from '../../utils/calendarEvents';
import { UnifiedCalendarView } from '../calendar/UnifiedCalendarView';
import { AddBranchMaintenanceModal } from '../modals/AddBranchMaintenanceModal';

interface OperationsCalendarModuleProps {
  db: CmmsDatabase;
  voucherSubmissions: WifiVoucherSubmission[];
  itNotes: ItNote[];
  cmmsDeltas: CmmsDelta[];
  onNavigateModule: (module: ActiveModule, subTab?: string) => void;
  onAssignPmFromCalendar: (dateStr: string) => void;
  onSaveMaintenanceTask?: (task: MaintenanceTask) => void;
}

export const OperationsCalendarModule: React.FC<OperationsCalendarModuleProps> = ({
  db,
  voucherSubmissions,
  itNotes,
  cmmsDeltas,
  onNavigateModule,
  onAssignPmFromCalendar,
  onSaveMaintenanceTask,
}) => {
  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().getMonth());
  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [addBranchDate, setAddBranchDate] = useState<string | undefined>(undefined);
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

  const openAddBranch = (dateStr?: string) => {
    setAddBranchDate(dateStr);
    setAddBranchOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Operations Master Calendar
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
            Live color-coded timeline across PM schedules, helpdesk tickets, asset bundles, disposals, Wi-Fi vouchers, IT notes, and alerts ({events.length} total dated records)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openAddBranch()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Branch</span>
          </button>
          <a
            href={`${import.meta.env.BASE_URL}calendar.html`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5 text-orange-600" />
            <span>Open Solo Page</span>
          </a>
          <button
            type="button"
            onClick={() => onNavigateModule('maintenance')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Open Preventive Maint.</span>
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
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Full PM Form</span>
          </button>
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
        onAddBranchPm={(dateStr) => openAddBranch(dateStr)}
        onNavigateModule={onNavigateModule}
      />

      <AddBranchMaintenanceModal
        isOpen={addBranchOpen}
        initialDate={addBranchDate}
        onClose={() => setAddBranchOpen(false)}
        onSave={(task) => {
          onSaveMaintenanceTask?.(task);
          setNotice(
            task.endDate && task.endDate > task.scheduledDate
              ? `Added ${task.branchLocation} branch maintenance from ${task.scheduledDate} to ${task.endDate} (${task.technician}).`
              : `Added ${task.branchLocation} branch maintenance on ${task.scheduledDate} (${task.technician}).`
          );
        }}
      />
    </div>
  );
};
