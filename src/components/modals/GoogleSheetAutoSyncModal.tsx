import React, { useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
} from 'lucide-react';
import { CmmsDatabase, GoogleSheetLink, GoogleSheetTargetModule } from '../../types/cmms';
import {
  MODULE_TARGET_LABELS,
  SheetSyncTarget,
} from '../../utils/googleSheets';
import {
  pullGoogleSheetNow,
  SheetPullResponse,
} from '../../services/googleSheetsSync';
import { GoogleWorkspaceSheetsPanel } from './GoogleWorkspaceSheetsPanel';
import { Modal } from '../ui/Modal';

interface GoogleSheetAutoSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  db?: CmmsDatabase;
  links: GoogleSheetLink[];
  initialLink?: GoogleSheetLink | null;
  defaultModuleTarget?: GoogleSheetTargetModule;
  onUpdateLink: (link: GoogleSheetLink) => void;
  onLinkFromDrive?: (file: { title: string; url: string; moduleTarget: GoogleSheetTargetModule }) => void;
  onImportCsvToCmms?: (params: {
    csvText: string;
    sheetUrl: string;
    sheetName: string;
    spreadsheetTitle: string;
    moduleTarget?: string;
  }) => Promise<{ summary: string; processed: number }>;
  onSyncedReload: () => Promise<void> | void;
}

const SYNC_TARGET_OPTIONS: { value: SheetSyncTarget; label: string }[] = [
  { value: 'auto', label: 'Auto-Detect from Sheet Columns' },
  { value: 'assets', label: 'Asset Registry' },
  { value: 'maintenance', label: 'Preventive Maintenance' },
  { value: 'helpdesk', label: 'Helpdesk Tickets' },
  { value: 'parts', label: 'Spare Parts & Disposal' },
  { value: 'comms', label: 'IT Comms (AnyDesk / CCTV / Radio / Wi-Fi)' },
];

export const GoogleSheetAutoSyncModal: React.FC<GoogleSheetAutoSyncModalProps> = ({
  isOpen,
  onClose,
  db,
  links,
  initialLink = null,
  defaultModuleTarget = 'dashboard',
  onUpdateLink,
  onLinkFromDrive,
  onImportCsvToCmms,
  onSyncedReload,
}) => {
  const [activeTab, setActiveTab] = useState<'workspace' | 'pull'>('workspace');
  const [selectedLinkId, setSelectedLinkId] = useState<string>('');
  const [customSheetUrl, setCustomSheetUrl] = useState('');
  const [customCsvUrl, setCustomCsvUrl] = useState('');
  const [syncTarget, setSyncTarget] = useState<SheetSyncTarget>('auto');
  const [tabFilter, setTabFilter] = useState('');
  const [pulling, setPulling] = useState(false);
  const [pullingAll, setPullingAll] = useState(false);
  const [pullResult, setPullResult] = useState<SheetPullResponse | null>(null);
  const [pullError, setPullError] = useState<string | null>(null);

  const autoPullLinks = useMemo(
    () => links.filter((l) => Boolean(l.autoSyncEnabled)),
    [links]
  );

  useEffect(() => {
    if (!isOpen) return;
    const match =
      initialLink ||
      links.find((l) => defaultModuleTarget !== 'dashboard' && l.moduleTarget === defaultModuleTarget) ||
      links[0] ||
      null;
    setSelectedLinkId(match?.id || '');
    setCustomSheetUrl(match?.url || '');
    setCustomCsvUrl(match?.csvUrl || '');
    const initialTarget: SheetSyncTarget =
      match?.moduleTarget && match.moduleTarget !== 'dashboard'
        ? match.moduleTarget
        : defaultModuleTarget !== 'dashboard'
        ? defaultModuleTarget
        : 'auto';
    setSyncTarget(initialTarget);
    setTabFilter('');
    setActiveTab('workspace');
    setPullResult(null);
    setPullError(null);
  }, [isOpen, initialLink, defaultModuleTarget, links]);

  const selectedLink = useMemo(
    () => links.find((l) => l.id === selectedLinkId) || null,
    [links, selectedLinkId]
  );

  const handleSelectLink = (id: string) => {
    setSelectedLinkId(id);
    const found = links.find((l) => l.id === id);
    if (found) {
      setCustomSheetUrl(found.url);
      setCustomCsvUrl(found.csvUrl || '');
      setSyncTarget(found.moduleTarget === 'dashboard' ? 'auto' : found.moduleTarget);
    }
    setPullResult(null);
    setPullError(null);
  };

  const handlePullNow = async () => {
    const targetUrl = customCsvUrl.trim() || customSheetUrl.trim();
    if (!targetUrl) {
      setPullError('Select a linked sheet or paste a Google Sheets URL first.');
      return;
    }
    setPulling(true);
    setPullError(null);
    setPullResult(null);
    try {
      const res = await pullGoogleSheetNow({
        sheetUrl: customSheetUrl.trim() || targetUrl,
        csvUrl: customCsvUrl.trim() || undefined,
        moduleTarget: syncTarget === 'auto' ? undefined : syncTarget,
        sheetName: tabFilter.trim() || undefined,
      });
      setPullResult(res);
      if (selectedLink) {
        onUpdateLink({
          ...selectedLink,
          csvUrl: customCsvUrl.trim() || selectedLink.csvUrl,
          lastSyncedAt: res.syncedAt,
          lastSyncSummary: res.summary,
        });
      }
      await onSyncedReload();
    } catch (err) {
      setPullError(err instanceof Error ? err.message : 'Failed to sync from Google Sheet.');
    } finally {
      setPulling(false);
    }
  };

  const handleToggleAutoPull = () => {
    if (!selectedLink) return;
    onUpdateLink({
      ...selectedLink,
      csvUrl: customCsvUrl.trim() || selectedLink.csvUrl,
      autoSyncEnabled: !selectedLink.autoSyncEnabled,
    });
  };

  const handlePullAllEnabled = async () => {
    if (autoPullLinks.length === 0) return;
    setPullingAll(true);
    setPullError(null);
    setPullResult(null);
    let totalProcessed = 0;
    let totalUpdated = 0;
    let totalCreated = 0;
    let lastSyncedAt = new Date().toISOString();
    const errors: string[] = [];
    try {
      for (const link of autoPullLinks) {
        try {
          const res = await pullGoogleSheetNow({
            sheetUrl: link.url,
            csvUrl: link.csvUrl,
            moduleTarget: link.moduleTarget === 'dashboard' ? undefined : link.moduleTarget,
          });
          totalProcessed += res.processed;
          totalUpdated += res.updated;
          totalCreated += res.created;
          lastSyncedAt = res.syncedAt;
          onUpdateLink({
            ...link,
            lastSyncedAt: res.syncedAt,
            lastSyncSummary: res.summary,
          });
        } catch (err) {
          errors.push(
            `${link.label}: ${err instanceof Error ? err.message : 'pull failed'}`
          );
        }
      }
      await onSyncedReload();
      setPullResult({
        ok: errors.length === 0,
        moduleResolved: 'all',
        processed: totalProcessed,
        created: totalCreated,
        updated: totalUpdated,
        summary:
          errors.length > 0
            ? `Synced ${autoPullLinks.length - errors.length}/${autoPullLinks.length} auto-pull sheet(s) (${totalProcessed} rows). Issues: ${errors.join('; ')}`
            : `Synced ${autoPullLinks.length} auto-pull sheet(s): ${totalProcessed} rows (${totalCreated} added, ${totalUpdated} updated).`,
        syncedAt: lastSyncedAt,
      });
    } finally {
      setPullingAll(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Automatic Google Sheets Sync"
      subtitle="Automatically update the CMMS whenever rows are added or edited in Google Sheets."
      maxWidthClass="max-w-3xl"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors"
        >
          Done
        </button>
      }
    >
      <div className="space-y-4">
        {/* Auto-Pull Schedule Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900">
          <div className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
            <span
              className={`w-2 h-2 rounded-full ${
                autoPullLinks.length > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-stone-300 dark:bg-stone-700'
              }`}
            />
            <span>
              {autoPullLinks.length > 0
                ? `${autoPullLinks.length} sheet(s) set to Auto-Pull on load & every 2m`
                : 'No sheets enabled for background Auto-Pull yet'}
            </span>
          </div>
          {autoPullLinks.length > 0 && (
            <button
              type="button"
              onClick={handlePullAllEnabled}
              disabled={pullingAll || pulling}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-lg border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-900/40 transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${pullingAll ? 'animate-spin' : ''}`} />
              <span>
                {pullingAll
                  ? 'Syncing Auto-Pull Sheets…'
                  : `Sync All Auto-Pull (${autoPullLinks.length})`}
              </span>
            </button>
          )}
        </div>

        {/* Sheet & Module Picker */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-900/50">
          <div>
            <label className="block text-[11px] font-semibold text-stone-700 dark:text-stone-300 mb-1">
              Linked Google Sheet
            </label>
            <select
              value={selectedLinkId}
              onChange={(e) => handleSelectLink(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            >
              <option value="">Custom Google Sheet URL</option>
              {links.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label} ({MODULE_TARGET_LABELS[l.moduleTarget]})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-stone-700 dark:text-stone-300 mb-1">
              CMMS Target Module
            </label>
            <select
              value={syncTarget}
              onChange={(e) => setSyncTarget(e.target.value as SheetSyncTarget)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            >
              {SYNC_TARGET_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Sync Method Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-1 rounded-xl bg-stone-100 dark:bg-stone-800/80">
          <button
            type="button"
            onClick={() => setActiveTab('workspace')}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'workspace'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Google Account (Drive &amp; Sheets)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pull')}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'pull'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
            <span>CSV Auto-Pull</span>
          </button>
        </div>

        {activeTab === 'workspace' ? (
          <GoogleWorkspaceSheetsPanel
            db={db}
            syncTarget={syncTarget}
            selectedLinkedUrl={customSheetUrl || selectedLink?.url}
            onImportCsvToCmms={
              onImportCsvToCmms
                ? (payload) =>
                    onImportCsvToCmms({
                      ...payload,
                      moduleTarget: syncTarget === 'auto' ? undefined : syncTarget,
                    })
                : undefined
            }
            onLinkFromDrive={
              onLinkFromDrive
                ? ({ title, url }) => {
                    const resolvedTarget: GoogleSheetTargetModule =
                      syncTarget === 'assets' ||
                      syncTarget === 'maintenance' ||
                      syncTarget === 'helpdesk' ||
                      syncTarget === 'comms'
                        ? syncTarget
                        : defaultModuleTarget;
                    onLinkFromDrive({ title, url, moduleTarget: resolvedTarget });
                  }
                : undefined
            }
          />
        ) : (
          <div className="space-y-3.5">
            <div className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 text-xs text-stone-700 dark:text-stone-300">
              Pull rows immediately from any Google Sheet shared as{' '}
              <strong>&ldquo;Anyone with the link (Viewer)&rdquo;</strong> or{' '}
              <strong>File → Share → Publish to web (CSV)</strong>—no Apps Script needed.
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Google Sheet URL
              </label>
              <input
                type="text"
                value={customSheetUrl}
                onChange={(e) => setCustomSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-stone-700 dark:text-stone-300 mb-1">
                Published CSV URL Override <span className="text-stone-400">(optional)</span>
              </label>
              <input
                type="text"
                value={customCsvUrl}
                onChange={(e) => setCustomCsvUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/.../pub?gid=0&single=true&output=csv"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>

            {selectedLink && (
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    Auto-Pull every 2 minutes while CMMS is open
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    {selectedLink.lastSyncedAt
                      ? `Last synced ${new Date(selectedLink.lastSyncedAt).toLocaleString()} · ${selectedLink.lastSyncSummary || ''}`
                      : 'Automatically checks this sheet in the background and merges changes.'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(selectedLink.autoSyncEnabled)}
                  onChange={handleToggleAutoPull}
                  className="w-4 h-4 accent-orange-600 rounded"
                />
              </label>
            )}

            {pullError && (
              <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{pullError}</span>
              </div>
            )}

            {pullResult && (
              <div className="flex items-start gap-2 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{pullResult.summary}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handlePullNow}
                disabled={pulling}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pulling ? 'animate-spin' : ''}`} />
                <span>{pulling ? 'Syncing Sheet…' : 'Sync This Sheet Now'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
