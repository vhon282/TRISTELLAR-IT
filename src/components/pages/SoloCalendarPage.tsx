import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Loader2,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import type {
  ActiveModule,
  CalendarActivity,
  CmmsDatabase,
  CmmsDelta,
  ItNote,
  MaintenanceTask,
  WifiVoucherSubmission,
} from '../../types/cmms';
import { SEED_DATABASE } from '../../data/seedData';
import {
  AuthUser,
  clearAuthSession,
  loadAuthSession,
  saveAuthSession,
} from '../../services/auth';
import {
  loadThemePreference,
  saveThemePreference,
  storageAdapter,
} from '../../services/storageAdapter';
import {
  fetchRemoteVoucherSubmissions,
  readLocalVoucherSubmissions,
} from '../../services/voucherSubmissions';
import { fetchRecentDeltas } from '../../services/deltaMonitor';
import { loadLocalTeamCache, teamSocket } from '../../services/teamSocket';
import {
  buildUnifiedCalendarEvents,
  removeDateFromCalendarActivity,
  removeDateFromMaintenanceTask,
} from '../../utils/calendarEvents';
import { UnifiedCalendarView } from '../calendar/UnifiedCalendarView';
import { AddScheduleModal } from '../modals/AddScheduleModal';
import { LoginScreen } from '../auth/LoginScreen';

export const SoloCalendarPage: React.FC = () => {
  const [authUser, setAuthUser] = useState<AuthUser | null>(() => loadAuthSession());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [db, setDb] = useState<CmmsDatabase>(() => structuredClone(SEED_DATABASE));
  const [voucherSubmissions, setVoucherSubmissions] = useState<WifiVoucherSubmission[]>(() =>
    readLocalVoucherSubmissions()
  );
  const [itNotes, setItNotes] = useState<ItNote[]>(() => loadLocalTeamCache().notes);
  const [cmmsDeltas, setCmmsDeltas] = useState<CmmsDelta[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [loadError, setLoadError] = useState<string>('');

  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().getMonth());
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleModalDate, setScheduleModalDate] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  const loadCalendarData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [loadedDb, vouchersRes, deltasRes, teamRes] = await Promise.allSettled([
        storageAdapter.load(),
        fetchRemoteVoucherSubmissions(),
        fetchRecentDeltas(100),
        teamSocket.loadInitialState(),
      ]);

      if (loadedDb.status === 'fulfilled' && loadedDb.value) {
        setDb(loadedDb.value);
        if (Array.isArray(loadedDb.value.itNotes) && loadedDb.value.itNotes.length > 0) {
          setItNotes(loadedDb.value.itNotes);
        }
      }
      if (vouchersRes.status === 'fulfilled' && Array.isArray(vouchersRes.value)) {
        setVoucherSubmissions(vouchersRes.value);
      }
      if (deltasRes.status === 'fulfilled' && Array.isArray(deltasRes.value)) {
        setCmmsDeltas(deltasRes.value);
      }
      if (teamRes.status === 'fulfilled' && teamRes.value?.notes) {
        setItNotes((prev) => {
          const map = new Map<string, ItNote>();
          for (const n of prev) map.set(n.id, n);
          for (const n of teamRes.value.notes) map.set(n.id, n);
          return Array.from(map.values());
        });
      }
      setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to refresh calendar records.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authUser) return;
    void loadCalendarData();
  }, [authUser, loadCalendarData]);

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

  const handleNavigateModule = (module: ActiveModule) => {
    const target = `${import.meta.env.BASE_URL}?page=${encodeURIComponent(module)}`;
    window.location.href = target;
  };

  const handleAssignPm = (dateStr: string) => {
    const target = `${import.meta.env.BASE_URL}?page=maintenance&date=${encodeURIComponent(dateStr)}`;
    window.location.href = target;
  };

  const handleSignOut = () => {
    clearAuthSession();
    setAuthUser(null);
  };

  const openAddSchedule = (dateStr?: string) => {
    setScheduleModalDate(dateStr);
    setScheduleModalOpen(true);
  };

  const stampUpdated = () =>
    setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

  const handleSaveMaintenance = async (task: MaintenanceTask) => {
    const nextDb: CmmsDatabase = {
      ...db,
      maintenanceTasks: [task, ...db.maintenanceTasks],
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(
      task.endDate && task.endDate > task.scheduledDate
        ? `Added ${task.branchLocation} maintenance from ${task.scheduledDate} to ${task.endDate} (${task.technician}).`
        : `Added ${task.branchLocation} maintenance on ${task.scheduledDate} (${task.technician}).`
    );
  };

  const handleDeleteMaintenanceTask = async (task: MaintenanceTask) => {
    const nextDb: CmmsDatabase = {
      ...db,
      maintenanceTasks: db.maintenanceTasks.filter((t) => t.id !== task.id),
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(
      `Deleted ${task.branchLocation} maintenance schedule (${task.scheduledDate}${
        task.endDate && task.endDate > task.scheduledDate ? ` → ${task.endDate}` : ''
      }).`
    );
  };

  const handleDeleteMaintenanceDate = async (task: MaintenanceTask, dateStr: string) => {
    const updated = removeDateFromMaintenanceTask(task, dateStr);
    const nextTasks = updated
      ? db.maintenanceTasks.map((t) => (t.id === task.id ? updated : t))
      : db.maintenanceTasks.filter((t) => t.id !== task.id);
    const nextDb: CmmsDatabase = {
      ...db,
      maintenanceTasks: nextTasks,
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(
      updated
        ? `Removed ${dateStr} from ${task.branchLocation} maintenance schedule.`
        : `Deleted ${task.branchLocation} maintenance schedule (${dateStr} was the last remaining date).`
    );
  };

  const handleSaveActivity = async (activity: CalendarActivity) => {
    const prev = db.calendarActivities ?? [];
    const nextActivities = prev.some((a) => a.id === activity.id)
      ? prev.map((a) => (a.id === activity.id ? activity : a))
      : [activity, ...prev];
    const nextDb: CmmsDatabase = {
      ...db,
      calendarActivities: nextActivities,
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(
      activity.endDate && activity.endDate > activity.startDate
        ? `Added activity "${activity.title}" from ${activity.startDate} to ${activity.endDate}.`
        : `Added activity "${activity.title}" on ${activity.startDate}.`
    );
  };

  const handleDeleteActivity = async (activity: CalendarActivity) => {
    const nextDb: CmmsDatabase = {
      ...db,
      calendarActivities: (db.calendarActivities ?? []).filter((a) => a.id !== activity.id),
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(`Deleted activity "${activity.title}".`);
  };

  const handleDeleteActivityDate = async (activity: CalendarActivity, dateStr: string) => {
    const updated = removeDateFromCalendarActivity(activity, dateStr);
    const nextActivities = updated
      ? (db.calendarActivities ?? []).map((a) => (a.id === activity.id ? updated : a))
      : (db.calendarActivities ?? []).filter((a) => a.id !== activity.id);
    const nextDb: CmmsDatabase = {
      ...db,
      calendarActivities: nextActivities,
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(
      updated
        ? `Removed ${dateStr} from activity "${activity.title}".`
        : `Deleted activity "${activity.title}" (${dateStr} was the last remaining date).`
    );
  };

  const handleSaveNote = async (note: ItNote) => {
    const nextNotes = [note, ...itNotes.filter((n) => n.id !== note.id)];
    setItNotes(nextNotes);
    teamSocket.upsertNote(note);
    const nextDb: CmmsDatabase = {
      ...db,
      itNotes: nextNotes,
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(`Added note "${note.title}" on ${note.createdAt}.`);
  };

  const handleDeleteNote = async (note: ItNote) => {
    const nextNotes = itNotes.filter((n) => n.id !== note.id);
    setItNotes(nextNotes);
    teamSocket.deleteNote(note.id);
    const nextDb: CmmsDatabase = {
      ...db,
      itNotes: (db.itNotes ?? nextNotes).filter((n) => n.id !== note.id),
      updatedAt: new Date().toISOString(),
    };
    setDb(nextDb);
    await storageAdapter.save(nextDb);
    stampUpdated();
    setNotice(`Deleted note "${note.title}".`);
  };

  if (!authUser) {
    return (
      <LoginScreen
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onLoginSuccess={(user) => {
          saveAuthSession(user);
          setAuthUser(user);
        }}
      />
    );
  }

  const logoUrl = `${import.meta.env.BASE_URL}assets/aistudio/TTC.Logo.Tagline_MKT_Ver7824_3b47c9b8.png`;
  const backUrl = `${import.meta.env.BASE_URL}?page=calendar`;

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col">
      {/* Clean Standalone Header */}
      <header className="sticky top-0 z-30 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <img
              src={logoUrl}
              alt="TRISTELLAR"
              className="h-6 sm:h-7 w-auto object-contain shrink-0 rounded"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-stone-900 dark:text-stone-100 truncate">
                <span className="sm:hidden">Calendar</span>
                <span className="hidden sm:inline">Operations Calendar</span>
              </h1>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate tabular-nums">
                {events.length} records
                {lastUpdated ? <span className="hidden sm:inline"> · Updated {lastUpdated}</span> : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadCalendarData()}
              disabled={loading}
              aria-label="Refresh live calendar records"
              title="Refresh live calendar records"
              className="inline-flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              )}
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => openAddSchedule()}
              className="inline-flex items-center justify-center gap-1 min-h-[40px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="sm:hidden">Add</span>
              <span className="hidden sm:inline">Add Schedule</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const pad = (n: number) => String(n).padStart(2, '0');
                handleAssignPm(
                  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
                );
              }}
              title="Open full PM form in CMMS"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span className="hidden md:inline">PM Form</span>
            </button>

            <a
              href={backUrl}
              aria-label="Back to CMMS"
              title="Back to CMMS"
              className="inline-flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">CMMS</span>
            </a>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              title={`Signed in as ${authUser.displayName} — Sign out`}
              className="hidden sm:inline-flex items-center justify-center p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Full-Width Calendar Workspace */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-3 sm:px-6 py-3 sm:py-5 space-y-3 sm:space-y-4">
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

        {loadError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200">
            {loadError} Showing locally cached calendar records.
          </div>
        )}

        <UnifiedCalendarView
          events={events}
          calendarYear={calendarYear}
          calendarMonth={calendarMonth}
          onChangeYear={setCalendarYear}
          onChangeMonth={setCalendarMonth}
          showSearchInput
          onAssignPm={handleAssignPm}
          onAddSchedule={(dateStr) => openAddSchedule(dateStr)}
          onDeletePmDate={handleDeleteMaintenanceDate}
          onDeletePmTask={handleDeleteMaintenanceTask}
          onDeleteActivityDate={handleDeleteActivityDate}
          onDeleteActivity={handleDeleteActivity}
          onDeleteNote={handleDeleteNote}
          onNavigateModule={handleNavigateModule}
        />

        <AddScheduleModal
          isOpen={scheduleModalOpen}
          initialDate={scheduleModalDate}
          authorName={authUser.displayName}
          onClose={() => setScheduleModalOpen(false)}
          onSaveMaintenance={handleSaveMaintenance}
          onSaveNote={handleSaveNote}
          onSaveActivity={handleSaveActivity}
        />
      </main>

      <footer className="sm:hidden border-t border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 px-3 py-3 flex items-center justify-between gap-3 text-xs text-stone-500 dark:text-stone-400">
        <span className="truncate">Signed in as {authUser.displayName}</span>
        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg border border-stone-200 dark:border-stone-700 text-rose-600 dark:text-rose-400 font-medium whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out</span>
        </button>
      </footer>
    </div>
  );
};
