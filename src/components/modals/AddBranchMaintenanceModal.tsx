import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarPlus, CalendarRange } from 'lucide-react';
import type { MaintenanceTask, Quarter, Technician } from '../../types/cmms';
import { BRANCHES, DEFAULT_CHECKLIST, TECHNICIANS } from '../../data/seedData';
import { generateUid } from '../../utils/csv';
import {
  formatDayWithWeekday,
  getDayOffSummary,
  isTechnicianDayOff,
  splitRangeByTechnicianAvailability,
} from '../../utils/technicianSchedule';
import { Modal } from '../ui/Modal';

interface AddBranchMaintenanceModalProps {
  isOpen: boolean;
  initialDate?: string;
  onClose: () => void;
  onSave: (task: MaintenanceTask) => void | Promise<void>;
}

const CUSTOM_BRANCH_VALUE = '__CUSTOM__';

function getTodayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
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

export const AddBranchMaintenanceModal: React.FC<AddBranchMaintenanceModalProps> = ({
  isOpen,
  initialDate,
  onClose,
  onSave,
}) => {
  const [branchChoice, setBranchChoice] = useState<string>(BRANCHES[0] || 'Main');
  const [customBranch, setCustomBranch] = useState('');
  const [startDate, setStartDate] = useState<string>(() => initialDate || getTodayIso());
  const [endDate, setEndDate] = useState<string>(() => initialDate || getTodayIso());
  const [technician, setTechnician] = useState<Technician>(TECHNICIANS[0] || 'Mac');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const base = initialDate || getTodayIso();
    setBranchChoice(BRANCHES[0] || 'Main');
    setCustomBranch('');
    setStartDate(base);
    setEndDate(base);
    setTechnician(TECHNICIANS[0] || 'Mac');
    setNotes('');
    setErrorMsg('');
    setSaving(false);
  }, [isOpen, initialDate]);

  const effectiveEnd = endDate && endDate.trim() ? endDate.trim() : startDate;

  const availability = useMemo(
    () => splitRangeByTechnicianAvailability(technician, startDate, effectiveEnd, 62),
    [technician, startDate, effectiveEnd]
  );

  const dayOffSummary = getDayOffSummary(technician);
  const allDaysBlocked =
    Boolean(startDate) &&
    effectiveEnd >= startDate &&
    availability.workingDates.length === 0 &&
    availability.offDates.length > 0;
  const totalCalendarDays = availability.workingDates.length + availability.offDates.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedBranch =
      branchChoice === CUSTOM_BRANCH_VALUE ? customBranch.trim() : branchChoice.trim();
    if (!resolvedBranch) {
      setErrorMsg('Please select or enter a branch name.');
      return;
    }
    if (!startDate) {
      setErrorMsg('Please pick a start date.');
      return;
    }
    if (effectiveEnd < startDate) {
      setErrorMsg('End date cannot be earlier than start date.');
      return;
    }
    if (totalCalendarDays > 62) {
      setErrorMsg('Date range cannot exceed 62 days at a time.');
      return;
    }
    if (allDaysBlocked) {
      setErrorMsg(
        `${technician} is off on ${dayOffSummary || 'those days'}. Pick another date or assign a different technician.`
      );
      return;
    }
    if (startDate === effectiveEnd && isTechnicianDayOff(technician, startDate)) {
      setErrorMsg(
        `${technician} is off on ${formatDayWithWeekday(startDate)} (${dayOffSummary}). Pick another date or technician.`
      );
      return;
    }

    const { quarter, year } = deriveQuarterAndYear(startDate);
    const branchSlug =
      resolvedBranch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
      'branch';

    const skipSuffix =
      availability.offDates.length > 0
        ? ` (Skips ${technician}'s day off: ${availability.offDates.map(formatDayWithWeekday).join(', ')})`
        : '';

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
        (notes.trim() || 'Branch preventive maintenance scheduled from calendar.') +
        skipSuffix,
      resultCondition: 'GOOD',
      setAssetStatusTo: 'OPERATIONAL',
    };

    setSaving(true);
    try {
      await onSave(task);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not save branch maintenance schedule.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Branch Maintenance"
      subtitle="Schedule a single day or multi-day window (e.g. Jan 5 – Jan 15). Vhon's Thu/Sun days off are restricted automatically."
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
            className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          >
            {BRANCHES.map((branch) => (
              <option key={branch} value={branch}>
                {branch}
              </option>
            ))}
            <option value={CUSTOM_BRANCH_VALUE}>+ Other / Custom Branch...</option>
          </select>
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
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="cal-pm-start-date"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              Start Date *
            </label>
            <input
              id="cal-pm-start-date"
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
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
          </div>

          <div>
            <label
              htmlFor="cal-pm-end-date"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              End Date
            </label>
            <input
              id="cal-pm-end-date"
              type="date"
              min={startDate}
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setErrorMsg('');
              }}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="cal-pm-tech"
            className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
          >
            Technician
          </label>
          <select
            id="cal-pm-tech"
            value={technician}
            onChange={(e) => {
              setTechnician(e.target.value as Technician);
              setErrorMsg('');
            }}
            className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          >
            {TECHNICIANS.map((tech) => (
              <option key={tech} value={tech}>
                {tech}
                {getDayOffSummary(tech) ? ` (Off: ${getDayOffSummary(tech)})` : ''}
              </option>
            ))}
          </select>
        </div>

        {totalCalendarDays > 0 && !allDaysBlocked && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200/80 dark:border-orange-900/60 text-[11px] font-medium text-orange-800 dark:text-orange-200">
            <CalendarRange className="w-3.5 h-3.5 text-orange-600 shrink-0" />
            <span>
              {totalCalendarDays === 1
                ? `Single day · ${formatShortDate(startDate)}`
                : `${availability.workingDates.length} working ${availability.workingDates.length === 1 ? 'day' : 'days'} · ${formatShortDate(startDate)} → ${formatShortDate(effectiveEnd)}`}
            </span>
          </div>
        )}

        {availability.offDates.length > 0 && (
          <div
            className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
              allDaysBlocked
                ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div>
              {allDaysBlocked ? (
                <p>
                  <strong>Restricted:</strong> {technician} is off on {dayOffSummary}. Pick another date or technician.
                </p>
              ) : (
                <p>
                  <strong>{technician} day off skipped ({dayOffSummary}):</strong>{' '}
                  {availability.offDates.map(formatDayWithWeekday).join(', ')}
                </p>
              )}
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor="cal-pm-notes"
            className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
          >
            Notes (optional)
          </label>
          <input
            id="cal-pm-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Check printers, CCTV, UPS, and workstations"
            className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || allDaysBlocked}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>{saving ? 'Adding...' : 'Add to Calendar'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
