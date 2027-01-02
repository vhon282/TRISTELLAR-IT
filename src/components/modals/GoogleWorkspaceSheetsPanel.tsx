import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  FolderSearch,
  LogOut,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import type { CmmsDatabase } from '../../types/cmms';
import { extractSheetMeta, SheetSyncTarget } from '../../utils/googleSheets';
import { safeExternalUrl } from '../../utils/safeUrl';
import { useGoogleWorkspaceAuth } from '../../services/googleWorkspaceAuth';
import {
  buildExportRowsFromCmms,
  createSpreadsheetFromRows,
  DriveSpreadsheetFile,
  getSpreadsheetMetadata,
  listDriveSpreadsheets,
  readSheetTabValues,
  SpreadsheetMetadata,
  WorkspaceAuthError,
  writeValuesToSheetTab,
} from '../../services/googleWorkspaceApi';
import { GoogleSignInButton } from '../ui/GoogleSignInButton';

interface GoogleWorkspaceSheetsPanelProps {
  db?: CmmsDatabase;
  syncTarget: SheetSyncTarget;
  selectedLinkedUrl?: string;
  onImportCsvToCmms?: (params: {
    csvText: string;
    sheetUrl: string;
    sheetName: string;
    spreadsheetTitle: string;
  }) => Promise<{ summary: string; processed: number }>;
  onLinkFromDrive?: (file: { title: string; url: string }) => void;
  pickerOnly?: boolean;
}

type PendingWriteConfirmation =
  | {
      kind: 'replace' | 'append';
      spreadsheetId: string;
      spreadsheetTitle: string;
      tabTitle: string;
      exportLabel: string;
      recordCount: number;
      rows: string[][];
    }
  | {
      kind: 'create';
      newTitle: string;
      tabTitle: string;
      exportLabel: string;
      recordCount: number;
      rows: string[][];
    };

export const GoogleWorkspaceSheetsPanel: React.FC<GoogleWorkspaceSheetsPanelProps> = ({
  db,
  syncTarget,
  selectedLinkedUrl,
  onImportCsvToCmms,
  onLinkFromDrive,
  pickerOnly = false,
}) => {
  const {
    isCheckingAuth,
    needsAuth,
    token,
    user,
    isLoggingIn,
    authNotice,
    signIn,
    signOut,
    handleUnauthorized,
  } = useGoogleWorkspaceAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [files, setFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [selectedSpreadsheetId, setSelectedSpreadsheetId] = useState<string>('');
  const [metadata, setMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [selectedTabTitle, setSelectedTabTitle] = useState<string>('');

  const [tabValues, setTabValues] = useState<string[][]>([]);
  const [tabCsvText, setTabCsvText] = useState<string>('');
  const [loadingValues, setLoadingValues] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const [actionBusy, setActionBusy] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [pendingWrite, setPendingWrite] = useState<PendingWriteConfirmation | null>(null);

  const loadFiles = useCallback(
    async (queryText?: string) => {
      if (!token) return;
      setLoadingFiles(true);
      setFilesError(null);
      try {
        const list = await listDriveSpreadsheets(token, queryText);
        setFiles(list);
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          handleUnauthorized(err.message);
          return;
        }
        setFilesError(err instanceof Error ? err.message : 'Unable to load Google Drive files.');
      } finally {
        setLoadingFiles(false);
      }
    },
    [token, handleUnauthorized]
  );

  useEffect(() => {
    if (!needsAuth && token) {
      void loadFiles('');
    } else {
      setFiles([]);
      setMetadata(null);
      setTabValues([]);
      setTabCsvText('');
    }
  }, [needsAuth, token, loadFiles]);

  const loadSpreadsheet = useCallback(
    async (spreadsheetId: string) => {
      if (!token || !spreadsheetId) return;
      setSelectedSpreadsheetId(spreadsheetId);
      setMetadata(null);
      setSelectedTabTitle('');
      setTabValues([]);
      setTabCsvText('');
      setSheetError(null);
      setActionSuccess(null);
      setLoadingMeta(true);

      try {
        const meta = await getSpreadsheetMetadata(token, spreadsheetId);
        setMetadata(meta);
        const firstTab = meta.sheets[0]?.title || '';
        setSelectedTabTitle(firstTab);
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          handleUnauthorized(err.message);
          return;
        }
        setSheetError(
          err instanceof Error ? err.message : 'Could not open this Google Spreadsheet.'
        );
      } finally {
        setLoadingMeta(false);
      }
    },
    [token, handleUnauthorized]
  );

  // If user already had a linked spreadsheet URL selected, pre-load it once authenticated
  useEffect(() => {
    if (needsAuth || !token || !selectedLinkedUrl || selectedSpreadsheetId) return;
    const meta = extractSheetMeta(selectedLinkedUrl);
    if (meta.sheetId) {
      void loadSpreadsheet(meta.sheetId);
    }
  }, [needsAuth, token, selectedLinkedUrl, selectedSpreadsheetId, loadSpreadsheet]);

  const loadTabRows = useCallback(
    async (spreadsheetId: string, tabTitle: string) => {
      if (!token || !spreadsheetId || !tabTitle) return;
      setLoadingValues(true);
      setSheetError(null);
      try {
        const result = await readSheetTabValues(token, spreadsheetId, tabTitle);
        setTabValues(result.values);
        setTabCsvText(result.csvText);
      } catch (err) {
        if (err instanceof WorkspaceAuthError) {
          handleUnauthorized(err.message);
          return;
        }
        setSheetError(err instanceof Error ? err.message : 'Failed to read spreadsheet tab.');
      } finally {
        setLoadingValues(false);
      }
    },
    [token, handleUnauthorized]
  );

  useEffect(() => {
    if (!needsAuth && token && selectedSpreadsheetId && selectedTabTitle) {
      void loadTabRows(selectedSpreadsheetId, selectedTabTitle);
    }
  }, [needsAuth, token, selectedSpreadsheetId, selectedTabTitle, loadTabRows]);

  const previewRows = useMemo(() => tabValues.slice(0, 6), [tabValues]);
  const maxPreviewCols = useMemo(
    () => Math.min(8, Math.max(0, ...previewRows.map((r) => r.length))),
    [previewRows]
  );

  const handleImportTabToCmms = async () => {
    if (!onImportCsvToCmms || !metadata || !selectedTabTitle || !tabCsvText.trim()) return;
    setActionBusy(true);
    setSheetError(null);
    setActionSuccess(null);
    try {
      const res = await onImportCsvToCmms({
        csvText: tabCsvText,
        sheetUrl: metadata.spreadsheetUrl,
        sheetName: selectedTabTitle,
        spreadsheetTitle: metadata.title,
      });
      setActionSuccess(res.summary);
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Failed to import tab into CMMS.');
    } finally {
      setActionBusy(false);
    }
  };

  const requestWriteConfirmation = (kind: 'replace' | 'append' | 'create') => {
    if (!db) return;
    const exportPack = buildExportRowsFromCmms(db, syncTarget);
    if (kind === 'create') {
      const today = new Date().toISOString().slice(0, 10);
      setPendingWrite({
        kind: 'create',
        newTitle: `TRISTELLAR CMMS — ${exportPack.label} (${today})`,
        tabTitle: exportPack.tabTitle,
        exportLabel: exportPack.label,
        recordCount: exportPack.recordCount,
        rows: exportPack.rows,
      });
      return;
    }

    if (!metadata || !selectedTabTitle) {
      setSheetError('Select a Google Spreadsheet and tab first.');
      return;
    }

    setPendingWrite({
      kind,
      spreadsheetId: metadata.spreadsheetId,
      spreadsheetTitle: metadata.title,
      tabTitle: selectedTabTitle,
      exportLabel: exportPack.label,
      recordCount: exportPack.recordCount,
      rows: exportPack.rows,
    });
  };

  const executeConfirmedWrite = async () => {
    if (!pendingWrite || !token) return;
    const op = pendingWrite;
    setPendingWrite(null);
    setActionBusy(true);
    setSheetError(null);
    setActionSuccess(null);

    try {
      if (op.kind === 'create') {
        const created = await createSpreadsheetFromRows({
          accessToken: token,
          title: op.newTitle,
          tabTitle: op.tabTitle,
          rows: op.rows,
        });
        setActionSuccess(
          `Created "${created.title}" with ${op.recordCount} ${op.exportLabel} rows.`
        );
        await loadFiles(searchQuery);
        await loadSpreadsheet(created.spreadsheetId);
      } else {
        const written = await writeValuesToSheetTab({
          accessToken: token,
          spreadsheetId: op.spreadsheetId,
          tabTitle: op.tabTitle,
          rows: op.rows,
          mode: op.kind,
        });
        setActionSuccess(
          `${op.kind === 'replace' ? 'Updated' : 'Appended'} ${written.updatedRows} row(s) in "${op.spreadsheetTitle}" (${op.tabTitle}).`
        );
        await loadTabRows(op.spreadsheetId, op.tabTitle);
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        handleUnauthorized(err.message);
        return;
      }
      setSheetError(err instanceof Error ? err.message : 'Failed to update Google Sheet.');
    } finally {
      setActionBusy(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="p-6 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-900/50 space-y-3 animate-pulse">
        <div className="h-4 w-48 bg-stone-200 dark:bg-stone-800 rounded" />
        <div className="h-3 w-full bg-stone-200 dark:bg-stone-800 rounded" />
        <div className="h-10 w-52 bg-stone-200 dark:bg-stone-800 rounded-full" />
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="p-5 sm:p-6 rounded-xl border border-stone-200 dark:border-stone-800 bg-gradient-to-br from-emerald-50/70 via-white to-stone-50 dark:from-emerald-950/20 dark:via-stone-900 dark:to-stone-950 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              Connect Google Drive &amp; Google Sheets
            </h3>
            <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
              Sign in with Google to browse your private and shared spreadsheets in Google Drive,
              inspect real sheet tabs, import live rows straight into the CMMS, and export CMMS
              records back to Google Sheets.
            </p>
          </div>
        </div>

        {authNotice && (
          <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{authNotice}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <GoogleSignInButton
            onClick={() => void signIn()}
            disabled={isLoggingIn}
            label={isLoggingIn ? 'Connecting…' : 'Sign in with Google'}
          />
          <span className="text-[11px] text-stone-500 dark:text-stone-400">
            Access tokens stay in memory only for this session.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Connected Google Account Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/25">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
              {user?.displayName || 'Google Workspace Connected'}
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
              {user?.email} · Google Drive &amp; Sheets enabled
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
        >
          <LogOut className="w-3 h-3" />
          <span>Sign out</span>
        </button>
      </div>

      {/* Drive Spreadsheet Search */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void loadFiles(searchQuery);
                }
              }}
              placeholder="Search your Google Drive spreadsheets..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadFiles(searchQuery)}
            disabled={loadingFiles}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
            <span>Search Drive</span>
          </button>
        </div>

        {filesError && (
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {filesError}
            </span>
            <button
              type="button"
              onClick={() => void loadFiles(searchQuery)}
              className="px-2 py-1 text-[11px] font-semibold rounded bg-rose-600 text-white hover:bg-rose-700"
            >
              Retry
            </button>
          </div>
        )}

        {loadingFiles ? (
          <div className="space-y-1.5 p-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/40">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-9 rounded-lg bg-stone-200/70 dark:bg-stone-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : files.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 text-center space-y-1">
            <FolderSearch className="w-5 h-5 text-stone-400 mx-auto" />
            <p className="text-xs font-medium text-stone-700 dark:text-stone-300">
              No Google Spreadsheets found
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              {searchQuery
                ? `No spreadsheets matched "${searchQuery}". Try a different filter.`
                : 'Your Drive returned no spreadsheets for this account.'}
            </p>
          </div>
        ) : (
          <div className="max-h-40 overflow-y-auto rounded-xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800/80 bg-white dark:bg-stone-950">
            {files.map((file) => {
              const active = file.id === selectedSpreadsheetId;
              return (
                <div
                  key={file.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                    active
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/35'
                      : 'hover:bg-stone-50 dark:hover:bg-stone-900'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (pickerOnly && onLinkFromDrive) {
                        onLinkFromDrive({ title: file.name, url: file.webViewLink });
                      } else {
                        void loadSpreadsheet(file.id);
                      }
                    }}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                        {file.name}
                      </p>
                      <p className="text-[10px] text-stone-500 dark:text-stone-400 truncate">
                        {file.modifiedTime
                          ? `Modified ${new Date(file.modifiedTime).toLocaleDateString()}`
                          : 'Spreadsheet'}
                        {file.ownerName ? ` · ${file.ownerName}` : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onLinkFromDrive && !pickerOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          onLinkFromDrive({ title: file.name, url: file.webViewLink })
                        }
                        className="px-2 py-1 text-[10px] font-semibold rounded border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40"
                      >
                        Link
                      </button>
                    )}
                    <a
                      href={safeExternalUrl(file.webViewLink)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open in Google Sheets"
                      className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Tab Inspector, Import & Confirmation-Gated Export */}
      {!pickerOnly && (
        <>
          {loadingMeta && (
            <div className="p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/40 space-y-2 animate-pulse">
              <div className="h-4 w-44 bg-stone-200 dark:bg-stone-800 rounded" />
              <div className="h-8 w-full bg-stone-200 dark:bg-stone-800 rounded" />
            </div>
          )}

          {metadata && (
            <div className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate">
                    {metadata.title}
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    {metadata.sheets.length} tab{metadata.sheets.length === 1 ? '' : 's'} detected
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                    Tab:
                  </label>
                  <select
                    value={selectedTabTitle}
                    onChange={(e) => setSelectedTabTitle(e.target.value)}
                    className="px-2.5 py-1 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  >
                    {metadata.sheets.map((tab) => (
                      <option key={tab.sheetId} value={tab.title}>
                        {tab.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadTabRows(metadata.spreadsheetId, selectedTabTitle)}
                    disabled={loadingValues}
                    title="Refresh tab rows"
                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingValues ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {loadingValues ? (
                <div className="h-24 rounded-lg bg-stone-200/70 dark:bg-stone-800/70 animate-pulse" />
              ) : tabValues.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400 py-2">
                  This tab has no data rows yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
                    <span>
                      Live preview ({tabValues.length} row{tabValues.length === 1 ? '' : 's'} in{' '}
                      <strong>{selectedTabTitle}</strong>)
                    </span>
                    {tabValues.length > 6 && <span>Showing first 6 rows</span>}
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950">
                    <table className="w-full text-[11px] border-collapse">
                      <tbody>
                        {previewRows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? 'bg-stone-100 dark:bg-stone-900 font-semibold text-stone-800 dark:text-stone-200'
                                : 'border-t border-stone-100 dark:border-stone-800/70 text-stone-700 dark:text-stone-300'
                            }
                          >
                            {Array.from({ length: maxPreviewCols }).map((_, cIdx) => (
                              <td key={cIdx} className="px-2 py-1 max-w-[140px] truncate">
                                {row[cIdx] || ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onImportCsvToCmms && (
                  <button
                    type="button"
                    onClick={() => void handleImportTabToCmms()}
                    disabled={actionBusy || loadingValues || tabValues.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Import Tab into CMMS</span>
                  </button>
                )}

                {db && (
                  <>
                    <button
                      type="button"
                      onClick={() => requestWriteConfirmation('replace')}
                      disabled={actionBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                      <span>Overwrite Tab from CMMS</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => requestWriteConfirmation('append')}
                      disabled={actionBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      <span>Append CMMS Rows</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {db && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950">
              <span className="text-[11px] text-stone-600 dark:text-stone-400">
                Need a brand-new Google Sheet populated from this CMMS module?
              </span>
              <button
                type="button"
                onClick={() => requestWriteConfirmation('create')}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 disabled:opacity-50 shrink-0"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Create New Google Sheet</span>
              </button>
            </div>
          )}

          {/* Mandatory Confirmation Dialog for Mutating Google Sheets Operations */}
          {pendingWrite && (
            <div
              role="dialog"
              aria-modal="true"
              className="p-4 rounded-xl border-2 border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-bold text-stone-900 dark:text-stone-100">
                    {pendingWrite.kind === 'create'
                      ? `Create new Google Spreadsheet "${pendingWrite.newTitle}"?`
                      : pendingWrite.kind === 'replace'
                      ? `Overwrite tab "${pendingWrite.tabTitle}" in "${pendingWrite.spreadsheetTitle}"?`
                      : `Append ${pendingWrite.recordCount} rows to "${pendingWrite.spreadsheetTitle}" (${pendingWrite.tabTitle})?`}
                  </p>
                  <p className="text-stone-700 dark:text-stone-300">
                    {pendingWrite.kind === 'create'
                      ? `This will create a new spreadsheet in your Google Drive containing ${pendingWrite.recordCount} ${pendingWrite.exportLabel} records in tab "${pendingWrite.tabTitle}".`
                      : pendingWrite.kind === 'replace'
                      ? `This will clear all existing cells in tab "${pendingWrite.tabTitle}" and write ${pendingWrite.recordCount} ${pendingWrite.exportLabel} records (+ header row).`
                      : `This will append ${pendingWrite.recordCount} ${pendingWrite.exportLabel} rows to the bottom of "${pendingWrite.tabTitle}".`}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingWrite(null)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void executeConfirmedWrite()}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700"
                >
                  {pendingWrite.kind === 'replace'
                    ? 'Confirm Overwrite'
                    : pendingWrite.kind === 'append'
                    ? 'Confirm Append'
                    : 'Confirm Create'}
                </button>
              </div>
            </div>
          )}

          {sheetError && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sheetError}</span>
            </div>
          )}

          {actionSuccess && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{actionSuccess}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
};
