import React, { useMemo, useState } from 'react';
import { CalendarDays, ClipboardCheck } from 'lucide-react';
import type {
  ActiveModule,
  CmmsDatabase,
  CmmsDelta,
  ImprovementProposal,
  ItNote,
  WifiVoucherSubmission,
} from '../../types/cmms';
import { buildUnifiedCalendarEvents } from '../../utils/calendarEvents';
import { UnifiedCalendarView } from '../calendar/UnifiedCalendarView';

interface OperationsCalendarModuleProps {
  db: CmmsDatabase;
  voucherSubmissions: WifiVoucherSubmission[];
  itNotes: ItNote[];
  cmmsDeltas: CmmsDelta[];
  improvementProposals: ImprovementProposal[];
  onNavigateModule: (module: ActiveModule, subTab?: string) => void;
  onAssignPmFromCalendar: (dateStr: string) => void;
}

export const OperationsCalendarModule: React.FC<OperationsCalendarModuleProps> = ({
  db,
  voucherSubmissions,
  itNotes,
  cmmsDeltas,
  improvementProposals,
  onNavigateModule,
  onAssignPmFromCalendar,
}) => {
  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().getMonth());

  const events = useMemo(
    () =>
      buildUnifiedCalendarEvents({
        db,
        voucherSubmissions,
        itNotes,
        cmmsDeltas,
        improvementProposals,
      }),
    [db, voucherSubmissions, itNotes, cmmsDeltas, improvementProposals]
  );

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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Schedule PM Task</span>
          </button>
        </div>
      </div>

      <UnifiedCalendarView
        events={events}
        calendarYear={calendarYear}
        calendarMonth={calendarMonth}
        onChangeYear={setCalendarYear}
        onChangeMonth={setCalendarMonth}
        showSearchInput
        onAssignPm={onAssignPmFromCalendar}
        onNavigateModule={onNavigateModule}
      />
    </div>
  );
};
