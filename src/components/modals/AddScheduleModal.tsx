import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarPlus, CalendarRange } from 'lucide-react';
import type {
  CalendarActivity,
  ItNote,
  MaintenanceTask,
  NoteCategory,
  Quarter,
  Technician,
} from '../../types/cmms';
import { BRANCHES, DEFAULT_CHECKLIST, TECHNICIANS } from '../../data/seedData';
import { generateUid } from '../../utils/csv';
import {
  formatDayWithWeekday,
  isCalendarVacantDate,
  splitRangeByCalendarAvailability,
} from '../../utils/technicianSchedule';
import { Modal } from '../ui/Modal';

export type ScheduleEntryType = 'maintenance' | 'note' | 'activity';

interface AddScheduleModalProps {
  isOpen: boolean;
  initialDate?: string;
  initialType?: ScheduleEntryType;
  authorName?: string;
  onClose: () => void;
  onSaveMaintenance?: (task: MaintenanceTask) => void | Promise<void>;
  onSaveNote?: (note: ItNote) => void | Promise<void>;
  onSaveActivity?: (activity: CalendarActivity) => void | Promise<void>;
}

const CUSTOM_BRANCH_VALUE = '__CUSTOM__';
const NOTE_CATEGORIES: NoteCategory[] = [
  'Handover',
  'Maintenance',
  'Incident',
  'Runbook',
  'Config',
];

function getNextAvailableIso(fromIso?: string): string {
  const base = fromIso && /^\d{4}-\d{2}-\d{2}$/.test(fromIso) ? fromIso : (() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  })();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  for (let i = 0; i < 7; i++) {
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    if (!isCalendarVacantDate(iso)) return iso;
    dt.setDate(dt.getDate() + 1);
  }
  return base;
}

function deriveQuarterAndYear(dateStr: string): { quarter: Quarter; year: number } {
  const parts = dateStr.split('-').map(Number);
  const year = parts[0] && !Number.isNaN(parts[0]) ? parts[0] : new Date().getFullYear();
  const month = parts[1] && !Number.isNaN(parts[1]) ? parts[1] : new Date().getMonth() + 1;
  const qIndex = Math.min(3, Math.max(0, Math.floor((month - 1) / 3)));
  const quarters: Quarter[] = ['Q1', 'Q2', 'Q3', 'Q4'];
  return { quarter: quarters[qIndex], year };
}

function formatShortDate(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const AddScheduleModal: React.FC<AddScheduleModalProps> = ({
  isOpen,
  initialDate,
  initialType = 'maintenance',
  authorName = 'IT Operator',
  onClose,
  onSaveMaintenance,
  onSaveNote,
  onSaveActivity,
}) => {
  const [entryType, setEntryType] = useState<ScheduleEntryType>(initialType);
  const [branchChoice, setBranchChoice] = useState<string>(BRANCHES[0] || 'Main');
  const [customBranch, setCustomBranch] = useState('');
  const [startDate, setStartDate] = useState<string>(() => getNextAvailableIso(initialDate));
  const [endDate, setEndDate] = useState<string>(() => getNextAvailableIso(initialDate));
  const [technician, setTechnician] = useState<Technician>(TECHNICIANS[0] || 'Mac');
  const [title, setTitle] = useState('');
  const [noteCategory, setNoteCategory] = useState<NoteCategory>('Handover');
  const [details, setDetails] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const base = getNextAvailableIso(initialDate);
    setEntryType(initialType);
    setBranchChoice(BRANCHES[0] || 'Main');
    setCustomBranch('');
    setStartDate(base);
    setEndDate(base);
    setTechnician(TECHNICIANS[0] || 'Mac');
    setTitle('');
    setNoteCategory('Handover');
    setDetails('');
    setErrorMsg('');
    setSaving(false);
  }, [isOpen, initialDate, initialType]);

  const isMultiDayAllowed = entryType === 'maintenance' || entryType === 'activity';
  const effectiveEnd =
    isMultiDayAllowed && endDate && endDate.trim() ? endDate.trim() : startDate;

  const availability = useMemo(
    () => splitRangeByCalendarAvailability(startDate, effectiveEnd, 62),
    [startDate, effectiveEnd]
  );

  const singleDayVacant =
    Boolean(startDate) &&
    (!isMultiDayAllowed || effectiveEnd === startDate) &&
    isCalendarVacantDate(startDate);

  const allDaysVacant =
    Boolean(startDate) &&
    effectiveEnd >= startDate &&
    availability.availableDates.length === 0 &&
    availability.vacantDates.length > 0;

  const totalCalendarDays = availability.availableDates.length + availability.vacantDates.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedBranch =
      branchChoice === CUSTOM_BRANCH_VALUE ? customBranch.trim() : branchChoice.trim();

    if (!resolvedBranch) {
      setErrorMsg('Please select or enter a branch name.');
      return;
    }
    if (!startDate) {
      setErrorMsg('Please pick a date.');
      return;
    }
    if (isMultiDayAllowed && effectiveEnd < startDate) {
      setErrorMsg('End date cannot be earlier than start date.');
      return;
    }
    if (totalCalendarDays > 62) {
      setErrorMsg('Date range cannot exceed 62 days at a time.');
      return;
    }
    if (singleDayVacant || allDaysVacant) {
      setErrorMsg(
        'Thursday and Sunday are vacant (day off) and cannot be scheduled. Please choose another date.'
      );
      return;
    }

    if ((entryType === 'note' || entryType === 'activity') && !title.trim()) {
      setErrorMsg(
        entryType === 'note'
          ? 'Please enter a title for the note.'
          : 'Please enter a title for the activity.'
      );
      return;
    }

    setSaving(true);
    try {
      const skipSuffix =
        availability.vacantDates.length > 0
          ? ` (Skips Thu/Sun vacant: ${availability.vacantDates.map(formatDayWithWeekday).join(', ')})`
          : '';

      if (entryType === 'maintenance') {
        const { quarter, year } = deriveQuarterAndYear(startDate);
        const branchSlug =
          resolvedBranch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
          'branch';

        const task: MaintenanceTask = {
          id: generateUid('pm'),
          assetId: `branch-pm-${branchSlug}`,
          assetCode: 'BRANCH-PM',
          equipmentName: `${resolvedBranch} Branch Maintenance`,
          branchLocation: resolvedBranch,
          description: 'Scheduled branch preventive maintenance visit',
          quarter,
          year,
          technician,
          scheduledDate: startDate,
          ...(effectiveEnd > startDate ? { endDate: effectiveEnd } : {}),
          actualDate: '',
          status: 'Pending',
          checklistItems: DEFAULT_CHECKLIST.map((item) => ({
            ...item,
            checked: false,
            remarks: '',
          })),
          remarks:
            (details.trim() || 'Branch preventive maintenance scheduled from calendar.') +
            skipSuffix,
          resultCondition: 'GOOD',
          setAssetStatusTo: 'OPERATIONAL',
        };
        await onSaveMaintenance?.(task);
      } else if (entryType === 'note') {
        const note: ItNote = {
          id: generateUid('note'),
          title: title.trim(),
          content: details.trim() || title.trim(),
          category: noteCategory,
          branchLocation: resolvedBranch,
          author: authorName || 'IT Operator',
          pinned: false,
          createdAt: startDate,
          updatedAt: new Date().toISOString(),
        };
        await onSaveNote?.(note);
      } else {
        const activity: CalendarActivity = {
          id: generateUid('act'),
          title: title.trim(),
          branchLocation: resolvedBranch,
          startDate,
          ...(effectiveEnd > startDate ? { endDate: effectiveEnd } : {}),
          assignedTo: technician,
          notes: details.trim() ? `${details.trim()}${skipSuffix}` : skipSuffix.trim() || undefined,
          createdAt: new Date().toISOString(),
          createdBy: authorName || 'IT Operator',
        };
        await onSaveActivity?.(activity);
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not save calendar schedule.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Schedule"
      subtitle="Choose Note, Maintenance, or Activity. Thursdays & Sundays are reserved as vacant."
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <div>
          <label
            htmlFor="cal-schedule-type"
            className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
          >
            Schedule Type *
          </label>
          <select
            id="cal-schedule-type"
            value={entryType}
            onChange={(e) => {
              setEntryType(e.target.value as ScheduleEntryType);
              setErrorMsg('');
            }}
            className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs font-semibold rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          >
            <option value="maintenance">Maintenance</option>
            <option value="note">Note</option>
            <option value="activity">Activity</option>
          </select>
        </div>

        {(entryType === 'note' || entryType === 'activity') && (
          <div>
            <label
              htmlFor="cal-schedule-title"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              {entryType === 'note' ? 'Note Title *' : 'Activity Title *'}
            </label>
            <input
              id="cal-schedule-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrorMsg('');
              }}
              placeholder={
                entryType === 'note'
                  ? 'e.g. Check fiber backup modem password'
                  : 'e.g. Inventory audit, Branch IT orientation'
              }
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
          </div>
        )}

        <div className={entryType === 'note' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
          <div>
            <label
              htmlFor="cal-branch-select"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              Branch *
            </label>
            <select
              id="cal-branch-select"
              value={branchChoice}
              onChange={(e) => {
                setBranchChoice(e.target.value);
                setErrorMsg('');
              }}
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            >
              {BRANCHES.map((branch) => (
                <option key={branch} value={branch}>
                  {branch}
                </option>
              ))}
              <option value={CUSTOM_BRANCH_VALUE}>+ Other / Custom...</option>
            </select>
          </div>

          {entryType === 'note' && (
            <div>
              <label
                htmlFor="cal-note-category"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                Note Category
              </label>
              <select
                id="cal-note-category"
                value={noteCategory}
                onChange={(e) => setNoteCategory(e.target.value as NoteCategory)}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              >
                {NOTE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {branchChoice === CUSTOM_BRANCH_VALUE && (
          <div>
            <label
              htmlFor="cal-custom-branch"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              Custom Branch Name *
            </label>
            <input
              id="cal-custom-branch"
              type="text"
              value={customBranch}
              onChange={(e) => {
                setCustomBranch(e.target.value);
                setErrorMsg('');
              }}
              placeholder="e.g. Taguig, Cavite Satellite"
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
          </div>
        )}

        <div className={isMultiDayAllowed ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
          <div>
            <label
              htmlFor="cal-schedule-start-date"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              {isMultiDayAllowed ? 'Start Date *' : 'Date *'}
            </label>
            <input
              id="cal-schedule-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                const next = e.target.value;
                setStartDate(next);
                if (!endDate || endDate < next) {
                  setEndDate(next);
                }
                setErrorMsg('');
              }}
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
          </div>

          {isMultiDayAllowed && (
            <div>
              <label
                htmlFor="cal-schedule-end-date"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                End Date
              </label>
              <input
                id="cal-schedule-end-date"
                type="date"
                min={startDate}
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setErrorMsg('');
                }}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>
          )}
        </div>

        {(entryType === 'maintenance' || entryType === 'activity') && (
          <div>
            <label
              htmlFor="cal-schedule-tech"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              {entryType === 'maintenance' ? 'Technician' : 'Assigned To'}
            </label>
            <select
              id="cal-schedule-tech"
              value={technician}
              onChange={(e) => {
                setTechnician(e.target.value as Technician);
                setErrorMsg('');
              }}
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            >
              {TECHNICIANS.map((tech) => (
                <option key={tech} value={tech}>
                  {tech}
                </option>
              ))}
            </select>
          </div>
        )}

        {totalCalendarDays > 0 && !singleDayVacant && !allDaysVacant && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200/80 dark:border-orange-900/60 text-[11px] font-medium text-orange-800 dark:text-orange-200">
            <CalendarRange className="w-3.5 h-3.5 text-orange-600 shrink-0" />
            <span>
              {totalCalendarDays === 1
                ? `Single day · ${formatShortDate(startDate)}`
                : `${availability.availableDates.length} scheduled ${availability.availableDates.length === 1 ? 'day' : 'days'} · ${formatShortDate(startDate)} → ${formatShortDate(effectiveEnd)}`}
            </span>
          </div>
        )}

        {(singleDayVacant || availability.vacantDates.length > 0) && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              singleDayVacant || allDaysVacant
                ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div>
              {singleDayVacant || allDaysVacant ? (
                <p>
                  <strong>Vacant day:</strong> Thursdays & Sundays are kept vacant and cannot be scheduled. Pick another date.
                </p>
              ) : (
                <p>
                  <strong>Thu/Sun vacant days skipped:</strong>{' '}
                  {availability.vacantDates.map(formatDayWithWeekday).join(', ')}
                </p>
              )}
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor="cal-schedule-details"
            className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
          >
            {entryType === 'note' ? 'Note Details' : 'Notes (optional)'}
          </label>
          <textarea
            id="cal-schedule-details"
            rows={entryType === 'note' ? 3 : 2}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={
              entryType === 'maintenance'
                ? 'e.g. Check printers, CCTV, UPS, and workstations'
                : entryType === 'note'
                ? 'Write reminder or handover details...'
                : 'Add activity agenda, venue, or instructions...'
            }
            className="w-full px-3 py-2 text-sm sm:text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          />
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || singleDayVacant || allDaysVacant}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>
              {saving
                ? 'Saving...'
                : entryType === 'maintenance'
                ? 'Add Maintenance'
                : entryType === 'note'
                ? 'Add Note'
                : 'Add Activity'}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
