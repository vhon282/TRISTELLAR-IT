import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  History,
  MapPinOff,
  RotateCcw,
  Save,
  ScanBarcode,
  Search,
  XCircle,
} from 'lucide-react';
import {
  Asset,
  AuditItemStatus,
  AuditRecord,
  AuditSession,
} from '../../types/cmms';
import { BRANCHES } from '../../data/seedData';
import { exportToCsv, generateUid } from '../../utils/csv';

interface AssetAuditPanelProps {
  assets: Asset[];
  auditSessions: AuditSession[];
  operatorName: string;
  onSaveAuditSession: (session: AuditSession) => void;
}

export const AssetAuditPanel: React.FC<AssetAuditPanelProps> = ({
  assets,
  auditSessions,
  operatorName,
  onSaveAuditSession,
}) => {
  const [branchScope, setBranchScope] = useState<string>('ALL');
  const [sessionName, setSessionName] = useState<string>(
    () => `Audit · ${new Date().toISOString().slice(0, 10)}`
  );
  const [scanInput, setScanInput] = useState('');
  const [filterText, setFilterText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AuditItemStatus>('ALL');
  const [records, setRecords] = useState<Record<string, AuditRecord>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const scanRef = useRef<HTMLInputElement | null>(null);

  const branchOptions = useMemo(
    () => Array.from(new Set([...BRANCHES, ...assets.map((a) => a.branchLocation).filter(Boolean)])),
    [assets]
  );

  const scopedAssets = useMemo(() => {
    if (branchScope === 'ALL') return assets;
    return assets.filter((a) => a.branchLocation === branchScope);
  }, [assets, branchScope]);

  const counts = useMemo(() => {
    let found = 0;
    let wrongLocation = 0;
    let missing = 0;
    for (const a of scopedAssets) {
      const st = records[a.id]?.status || 'pending';
      if (st === 'found') found += 1;
      else if (st === 'wrong_location') wrongLocation += 1;
      else if (st === 'missing') missing += 1;
    }
    const total = scopedAssets.length;
    const audited = found + wrongLocation + missing;
    const pending = Math.max(0, total - audited);
    const pct = total > 0 ? Math.round((audited / total) * 100) : 0;
    return { total, found, wrongLocation, missing, pending, audited, pct };
  }, [scopedAssets, records]);

  const visibleAssets = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return scopedAssets.filter((a) => {
      const st = records[a.id]?.status || 'pending';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      return (
        a.assetCode.toLowerCase().includes(q) ||
        a.serialNumber.toLowerCase().includes(q) ||
        a.equipmentName.toLowerCase().includes(q) ||
        a.branchLocation.toLowerCase().includes(q) ||
        a.assignedTo.toLowerCase().includes(q)
      );
    });
  }, [scopedAssets, records, filterText, statusFilter]);

  const markAsset = (
    asset: Asset,
    status: AuditItemStatus,
    observedBranch?: string,
    notes?: string
  ) => {
    const now = new Date().toISOString();
    setRecords((prev) => ({
      ...prev,
      [asset.id]: {
        assetId: asset.id,
        assetCode: asset.assetCode,
        equipmentName: asset.equipmentName,
        expectedBranch: asset.branchLocation,
        observedBranch: observedBranch ?? prev[asset.id]?.observedBranch,
        status,
        notes: notes ?? prev[asset.id]?.notes,
        checkedAt: now,
        checkedBy: operatorName || 'IT Operator',
      },
    }));
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = scanInput.trim();
    if (!raw) return;
    const q = raw.toLowerCase();

    const exact = assets.find(
      (a) =>
        a.assetCode.toLowerCase() === q ||
        (a.serialNumber && a.serialNumber.toLowerCase() === q)
    );
    const partial =
      exact ||
      assets.find(
        (a) =>
          a.assetCode.toLowerCase().includes(q) ||
          (a.serialNumber && a.serialNumber.toLowerCase().includes(q)) ||
          a.equipmentName.toLowerCase().includes(q)
      );

    if (!partial) {
      setFeedback({ type: 'warn', text: `No asset matched "${raw}".` });
      return;
    }

    const wrongLoc = branchScope !== 'ALL' && partial.branchLocation !== branchScope;
    markAsset(
      partial,
      wrongLoc ? 'wrong_location' : 'found',
      wrongLoc ? branchScope : partial.branchLocation
    );
    setFeedback({
      type: wrongLoc ? 'warn' : 'ok',
      text: wrongLoc
        ? `${partial.assetCode} (${partial.equipmentName}) belongs to ${partial.branchLocation} — marked Wrong Location.`
        : `Marked ${partial.assetCode} (${partial.equipmentName}) as Found.`,
    });
    setScanInput('');
    scanRef.current?.focus();
  };

  const handleSaveSnapshot = () => {
    const now = new Date().toISOString();
    const session: AuditSession = {
      id: activeSessionId || generateUid('aud'),
      name: sessionName.trim() || `Audit ${now.slice(0, 10)}`,
      branchScope,
      createdAt: now,
      completedAt: counts.pending === 0 && counts.total > 0 ? now : undefined,
      operatorName: operatorName || 'IT Operator',
      records,
    };
    setActiveSessionId(session.id);
    onSaveAuditSession(session);
    setFeedback({ type: 'ok', text: `Saved audit snapshot "${session.name}" (${counts.audited}/${counts.total} checked).` });
  };

  const handleLoadSession = (session: AuditSession) => {
    setActiveSessionId(session.id);
    setSessionName(session.name);
    setBranchScope(session.branchScope);
    setRecords(session.records || {});
    setShowHistory(false);
    setFeedback({ type: 'ok', text: `Loaded audit "${session.name}".` });
  };

  const handleExportCsv = () => {
    const rows = scopedAssets.map((a) => {
      const rec = records[a.id];
      return {
        assetCode: a.assetCode,
        serialNumber: a.serialNumber || '',
        equipmentName: a.equipmentName,
        expectedBranch: a.branchLocation,
        observedBranch: rec?.observedBranch || '',
        auditStatus: rec ? rec.status.replace('_', ' ').toUpperCase() : 'PENDING',
        checkedBy: rec?.checkedBy || '',
        checkedAt: rec?.checkedAt || '',
        notes: rec?.notes || '',
      };
    });
    exportToCsv(
      `tristellar-audit-${branchScope.toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'assetCode', label: 'Asset Code' },
        { key: 'serialNumber', label: 'Serial Number' },
        { key: 'equipmentName', label: 'Equipment Name' },
        { key: 'expectedBranch', label: 'Expected Branch' },
        { key: 'observedBranch', label: 'Observed Branch' },
        { key: 'auditStatus', label: 'Audit Status' },
        { key: 'checkedBy', label: 'Checked By' },
        { key: 'checkedAt', label: 'Checked At' },
        { key: 'notes', label: 'Notes' },
      ],
      rows
    );
  };

  const handleReset = () => {
    setRecords({});
    setActiveSessionId(null);
    setFeedback(null);
    setSessionName(`Audit · ${new Date().toISOString().slice(0, 10)}`);
  };

  return (
    <div className="space-y-4">
      {/* Scanner & Controls Card */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <input
              type="text"
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              placeholder="Audit session name"
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 w-56"
            />
            <select
              value={branchScope}
              onChange={(e) => setBranchScope(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
            >
              <option value="ALL">All Branches ({assets.length})</option>
              {branchOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800"
            >
              <History className="w-3.5 h-3.5" />
              Saved Audits ({auditSessions.length})
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800"
            >
              <Download className="w-3.5 h-3.5" />
              Export Audit CSV
            </button>
            <button
              type="button"
              onClick={handleSaveSnapshot}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
            >
              <Save className="w-3.5 h-3.5" />
              Save Audit
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="Start fresh audit"
              className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Barcode / QR Scanner Input */}
        <form onSubmit={handleScanSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <ScanBarcode className="w-4 h-4 text-orange-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={scanRef}
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scan barcode / QR code or type Asset Code / Serial Number and press Enter..."
              className="w-full pl-9 pr-3 py-2.5 text-xs font-mono rounded-lg border-2 border-orange-300 dark:border-orange-800 bg-orange-50/40 dark:bg-orange-950/20 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-orange-500"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap"
          >
            Scan &amp; Mark Found
          </button>
        </form>

        {feedback && (
          <div
            className={`px-3 py-2 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Progress Bar Summary */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-stone-900 dark:text-stone-100">
              Audit Progress: {counts.audited} / {counts.total} ({counts.pct}%)
            </span>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                Found: {counts.found}
              </span>
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                Wrong Location: {counts.wrongLocation}
              </span>
              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                Missing: {counts.missing}
              </span>
              <span className="text-stone-500 dark:text-stone-400">
                Pending: {counts.pending}
              </span>
            </div>
          </div>
          <div className="w-full h-3 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden flex">
            {counts.total > 0 && (
              <>
                <div
                  className="bg-emerald-500 h-full transition-all duration-300"
                  style={{ width: `${(counts.found / counts.total) * 100}%` }}
                />
                <div
                  className="bg-amber-500 h-full transition-all duration-300"
                  style={{ width: `${(counts.wrongLocation / counts.total) * 100}%` }}
                />
                <div
                  className="bg-rose-500 h-full transition-all duration-300"
                  style={{ width: `${(counts.missing / counts.total) * 100}%` }}
                />
              </>
            )}
          </div>
        </div>

        {showHistory && (
          <div className="border-t border-stone-200 dark:border-stone-800 pt-3 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Saved Audit Sessions
            </p>
            {auditSessions.length === 0 ? (
              <p className="text-xs text-stone-400">No saved audit sessions yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {auditSessions.map((s) => {
                  const recValues = Object.values(s.records || {});
                  const fCount = recValues.filter((r) => r.status === 'found').length;
                  const wCount = recValues.filter((r) => r.status === 'wrong_location').length;
                  const mCount = recValues.filter((r) => r.status === 'missing').length;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleLoadSession(s)}
                      className="text-left p-3 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-orange-400 bg-stone-50 dark:bg-stone-950/60 transition-colors"
                    >
                      <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                        {s.name}
                      </p>
                      <p className="text-[11px] text-stone-500 mt-0.5">
                        {s.branchScope} · {s.operatorName}
                      </p>
                      <p className="text-[10px] font-mono text-stone-500 mt-1">
                        ✓ {fCount} · ⚠ {wCount} · ✕ {mCount}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Checklist Table */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/40">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter audit list..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(['ALL', 'pending', 'found', 'wrong_location', 'missing'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                  statusFilter === st
                    ? 'bg-orange-600 text-white'
                    : 'text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-stone-800'
                }`}
              >
                {st === 'ALL'
                  ? 'All'
                  : st === 'wrong_location'
                    ? 'Wrong Location'
                    : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                <th className="px-4 py-2.5 whitespace-nowrap">Asset Code</th>
                <th className="px-4 py-2.5">Equipment</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Expected Branch</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Audit Status</th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">Mark Item</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-xs">
              {visibleAssets.map((asset) => {
                const rec = records[asset.id];
                const st: AuditItemStatus = rec?.status || 'pending';
                return (
                  <tr
                    key={asset.id}
                    className={`transition-colors ${
                      st === 'found'
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/15'
                        : st === 'wrong_location'
                          ? 'bg-amber-50/50 dark:bg-amber-950/15'
                          : st === 'missing'
                            ? 'bg-rose-50/40 dark:bg-rose-950/15'
                            : 'hover:bg-stone-50/80 dark:hover:bg-stone-800/40'
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap text-stone-900 dark:text-stone-100">
                      {asset.assetCode}
                      {asset.serialNumber && (
                        <div className="text-[10px] font-normal text-stone-400">
                          SN: {asset.serialNumber}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-stone-900 dark:text-stone-100">
                        {asset.equipmentName}
                      </div>
                      <div className="text-[11px] text-stone-500">
                        {asset.assignedTo || 'Unassigned'}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-stone-700 dark:text-stone-300">
                      {asset.branchLocation}
                      {st === 'wrong_location' && rec?.observedBranch && rec.observedBranch !== asset.branchLocation && (
                        <div className="text-[10px] font-medium text-amber-700 dark:text-amber-400">
                          Seen at: {rec.observedBranch}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {st === 'found' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" /> Found
                        </span>
                      )}
                      {st === 'wrong_location' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                          <MapPinOff className="w-3 h-3" /> Wrong Location
                        </span>
                      )}
                      {st === 'missing' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                          <XCircle className="w-3 h-3" /> Missing
                        </span>
                      )}
                      {st === 'pending' && (
                        <span className="text-[11px] text-stone-400">Pending</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => markAsset(asset, 'found', asset.branchLocation)}
                          className={`px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                            st === 'found'
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          }`}
                        >
                          Found
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            markAsset(
                              asset,
                              'wrong_location',
                              branchScope !== 'ALL' ? branchScope : asset.branchLocation
                            )
                          }
                          className={`px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                            st === 'wrong_location'
                              ? 'bg-amber-600 border-amber-600 text-white'
                              : 'border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                          }`}
                        >
                          Wrong Loc
                        </button>
                        <button
                          type="button"
                          onClick={() => markAsset(asset, 'missing')}
                          className={`px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                            st === 'missing'
                              ? 'bg-rose-600 border-rose-600 text-white'
                              : 'border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                          }`}
                        >
                          Missing
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {visibleAssets.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-xs text-stone-400">
                    No assets match your audit filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
