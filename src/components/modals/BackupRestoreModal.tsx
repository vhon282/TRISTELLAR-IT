import React, { useState } from 'react';
import { Download, Upload, RotateCcw, CheckCircle2, AlertCircle, Database, FileSpreadsheet } from 'lucide-react';
import { CmmsDatabase } from '../../types/cmms';
import { Modal } from '../ui/Modal';
import {
  normalizeDatabase,
  storageAdapter,
} from '../../services/storageAdapter';
import { exportToCsv } from '../../utils/csv';

interface BackupRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  db: CmmsDatabase;
  onRestore: (newDb: CmmsDatabase) => void;
  onResetSeed: () => void;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  isOpen,
  onClose,
  db,
  onRestore,
  onResetSeed,
}) => {
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const handleDownloadJson = () => {
    const payload = JSON.stringify(db, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `tristellar-it-dept-backup-${dateStamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setErrorMsg('');
    setStatusMsg('Full CMMS JSON backup downloaded.');
  };

  const handleDownloadCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    exportToCsv(
      `tristellar-it-assets-${dateStamp}.csv`,
      [
        { key: 'assetCode', label: 'Asset Code' },
        { key: 'equipmentName', label: 'Equipment Name' },
        { key: 'serialNumber', label: 'Serial Number' },
        { key: 'category', label: 'Category' },
        { key: 'brand', label: 'Brand' },
        { key: 'model', label: 'Model' },
        { key: 'specification', label: 'Specification' },
        { key: 'branchLocation', label: 'Branch Location' },
        { key: 'assignedTo', label: 'Assigned To' },
        { key: 'condition', label: 'Condition' },
        { key: 'operationalStatus', label: 'Operational Status' },
        {
          key: 'custodyStatus',
          label: 'Custody Status',
          format: (a) => (a.custodyStatus === 'checked_out' ? 'CHECKED OUT' : 'AVAILABLE'),
        },
        { key: 'checkedOutTo', label: 'Checked Out To' },
        { key: 'checkedOutDepartment', label: 'Checked Out Dept' },
        { key: 'expectedReturnDate', label: 'Expected Return Date' },
        { key: 'lastMaintenanceDate', label: 'Last Maintenance Date' },
        { key: 'notes', label: 'Notes' },
        { key: 'photoUrl', label: 'Photo URL' },
      ],
      db.assets
    );
    setErrorMsg('');
    setStatusMsg(`Exported ${db.assets.length} asset records to CSV.`);
  };

  const handleUploadJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');

    const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
    if (file.size > MAX_BACKUP_BYTES) {
      setErrorMsg('Backup file exceeds the 25MB safety limit.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? ''), (key, value) => {
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
            return undefined;
          }
          return value;
        }) as Partial<CmmsDatabase>;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.assets)) {
          throw new Error('Invalid CMMS backup schema: missing assets array.');
        }
        const normalized = normalizeDatabase(parsed);
        onRestore(normalized);
        setStatusMsg(
          `Restored ${normalized.assets.length} assets, ${normalized.maintenanceTasks.length} PM tasks, and all comms directories.`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Invalid JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    onResetSeed();
    setConfirmReset(false);
    setErrorMsg('');
    setStatusMsg('Workspace reset to default TRISTELLAR IT operations dataset.');
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        setConfirmReset(false);
        setStatusMsg('');
        setErrorMsg('');
        onClose();
      }}
      title="Backup & Restore Workspace Data"
      subtitle={
        storageAdapter.providerName === 'supabase'
          ? 'All changes persist to Supabase PostgreSQL with local browser backup. Export or restore JSON snapshots anytime.'
          : 'Changes persist locally in your browser. Configure Supabase environment variables to enable cloud PostgreSQL sync.'
      }
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 p-3.5 rounded-lg bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-800">
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Assets</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {db.assets.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Kits</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {(db.assetBundles || []).length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Licenses</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {(db.softwareLicenses || []).length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Supplies</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {(db.consumables || []).length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">PM Tasks</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {db.maintenanceTasks.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Tickets</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {(db.helpdeskTickets || []).length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Activities</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {(db.calendarActivities || []).length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">IT Notes</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {(db.itNotes || []).length}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-2">
            <p className="text-[11px] text-stone-500 dark:text-stone-400">Comms</p>
            <p className="text-base font-semibold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {db.anydeskEntries.length +
                db.radioEntries.length +
                db.wifiVouchers.length}
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-stone-200 dark:border-stone-800">
            <div>
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Export Asset Inventory CSV
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Download a spreadsheet-ready CSV of all assets, custody status, and due dates.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-stone-200 dark:border-stone-800">
            <div>
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Export JSON Backup
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Download every asset, kit, license, consumable, audit, PM checklist, and comms record.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-stone-200 dark:border-stone-800">
            <div>
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Restore from JSON Backup
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Load a previously exported TRISTELLAR IT DEPT. JSON snapshot file.
              </p>
            </div>
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" />
              <span>Choose JSON</span>
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleUploadJson}
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-stone-200 dark:border-stone-800">
            <div>
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Reset Default Dataset
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Restore initial IT operations data across all 5 branches and communications hubs.
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                confirmReset
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{confirmReset ? 'Click to Confirm Reset' : 'Reset Data'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 pt-1">
          <Database className="w-3.5 h-3.5 shrink-0" />
          <span>
            Storage Adapter:{' '}
            {storageAdapter.providerName === 'supabase'
              ? 'Supabase PostgreSQL (with localStorage offline cache).'
              : 'localStorage fallback (add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY to connect Supabase).'}
          </span>
        </div>

        {statusMsg && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </Modal>
  );
};
