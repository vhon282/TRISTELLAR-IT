import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Bot,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Headset,
  KeyRound,
  MapPin,
  PackageSearch,
  RefreshCw,
  RotateCcw,
  Server,
  Wifi,
} from 'lucide-react';
import {
  ActiveModule,
  CmmsDatabase,
  CmmsDelta,
  GoogleSheetLink,
  GoogleSheetTargetModule,
  MonitorState,
} from '../../types/cmms';
import { BRANCHES, QUARTERS, TECHNICIANS } from '../../data/seedData';
import { ModuleGoogleSheetsBar } from '../ui/ModuleGoogleSheetsBar';
import { StatusBadge } from '../ui/StatusBadge';
import {
  countExpiringLicenses,
  countLowStockConsumables,
  countOverdueAssets,
  countOverdueBundles,
} from '../../utils/itamHelpers';

interface ExecutiveDashboardProps {
  db: CmmsDatabase;
  onNavigate: (module: ActiveModule, subTab?: string) => void;
  onFilterAssetsByBranch: (branch: string) => void;
  onAddSheetLink: (defaultTarget?: GoogleSheetTargetModule) => void;
  onEditSheetLink: (link: GoogleSheetLink) => void;
  onDeleteSheetLink: (id: string) => void;
  onRestoreDefaultSheets: () => void;
  unacknowledgedDeltaCount?: number;
  onOpenDeltaAlerts?: () => void;
  deltas?: CmmsDelta[];
  monitorState?: MonitorState | null;
  deltaSyncing?: boolean;
  onTriggerDeltaSync?: () => void;
  onOpenDeltaAlertsForStation?: (stationId: string | null) => void;
  onOpenAgentChat?: (agentId?: string) => void;
  operatorName?: string;
  onDataMutated?: () => Promise<void> | void;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Not yet synced';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  db,
  onNavigate,
  onFilterAssetsByBranch,
  onAddSheetLink,
  onEditSheetLink,
  onRestoreDefaultSheets,
  unacknowledgedDeltaCount = 0,
  onOpenDeltaAlerts,
  deltas = [],
  monitorState = null,
  deltaSyncing = false,
  onTriggerDeltaSync,
  onOpenAgentChat,
}) => {
  const assetStats = useMemo(() => {
    let operational = 0;
    let attention = 0;
    let retired = 0;
    const byBranch = new Map<
      string,
      { total: number; operational: number; attention: number }
    >();
    for (const branch of BRANCHES) {
      byBranch.set(branch, { total: 0, operational: 0, attention: 0 });
    }

    const byCategory: Record<string, number> = {};
    const byCondition: Record<string, number> = {};
    const attentionList = [];

    for (const asset of db.assets) {
      const status = asset.operationalStatus || 'OPERATIONAL';
      if (status === 'OPERATIONAL') operational += 1;
      else if (status === 'RETIRED') retired += 1;
      else {
        attention += 1;
        attentionList.push(asset);
      }

      const branch = asset.branchLocation || 'Unassigned';
      const entry = byBranch.get(branch) || { total: 0, operational: 0, attention: 0 };
      entry.total += 1;
      if (status === 'OPERATIONAL') entry.operational += 1;
      else if (status !== 'RETIRED') entry.attention += 1;
      byBranch.set(branch, entry);

      byCategory[asset.category] = (byCategory[asset.category] || 0) + 1;
      byCondition[asset.condition] = (byCondition[asset.condition] || 0) + 1;
    }

    return {
      total: db.assets.length,
      operational,
      attention,
      retired,
      branchRows: Array.from(byBranch.entries()).sort((a, b) => b[1].total - a[1].total),
      byCategory,
      byCondition,
      attentionList: attentionList.slice(0, 6),
    };
  }, [db.assets]);

  const pmStats = useMemo(() => {
    let done = 0;
    let pending = 0;
    const byQuarter: Record<string, { done: number; pending: number }> = {};
    for (const q of QUARTERS) {
      byQuarter[q] = { done: 0, pending: 0 };
    }
    const byTech: Record<string, { done: number; pending: number }> = {};
    for (const tech of TECHNICIANS) {
      byTech[tech] = { done: 0, pending: 0 };
    }

    const pendingQueue = [];
    for (const task of db.maintenanceTasks) {
      const isDone = task.status === 'Done';
      if (isDone) done += 1;
      else {
        pending += 1;
        pendingQueue.push(task);
      }

      const qBucket = byQuarter[task.quarter] || { done: 0, pending: 0 };
      if (isDone) qBucket.done += 1;
      else qBucket.pending += 1;
      byQuarter[task.quarter] = qBucket;

      const tBucket = byTech[task.technician] || { done: 0, pending: 0 };
      if (isDone) tBucket.done += 1;
      else tBucket.pending += 1;
      byTech[task.technician] = tBucket;
    }

    const total = done + pending;
    const completionPct = total > 0 ? Math.round((done / total) * 100) : 0;

    return {
      total,
      done,
      pending,
      completionPct,
      byQuarter,
      byTech,
      pendingQueue: pendingQueue.slice(0, 5),
    };
  }, [db.maintenanceTasks]);

  const helpdeskStats = useMemo(() => {
    let openCount = 0;
    let resolvedCount = 0;
    for (const t of db.helpdeskTickets) {
      const st = String(t.status || '').toLowerCase();
      if (st === 'done' || st === 'resolved' || st === 'closed') resolvedCount += 1;
      else openCount += 1;
    }
    return {
      total: db.helpdeskTickets.length,
      openCount,
      resolvedCount,
      recentTickets: db.helpdeskTickets.slice(0, 5),
    };
  }, [db.helpdeskTickets]);

  const partsAndDisposalStats = useMemo(() => {
    const urgentParts = db.spareParts.filter(
      (p) => Boolean(p.isUrgent) || Number(p.stockLeft ?? 0) <= 2
    );
    const forDisposalCount = db.disposalItems.filter(
      (d) => d.status === 'For Disposal' || d.status === 'Defective'
    ).length;
    return {
      totalParts: db.spareParts.length,
      urgentCount: urgentParts.length,
      urgentParts: urgentParts.slice(0, 5),
      totalDisposal: db.disposalItems.length,
      forDisposalCount,
    };
  }, [db.spareParts, db.disposalItems]);

  const commsAndWifiStats = useMemo(() => {
    const availableVouchers = db.wifiVouchers.filter((v) => v.status === 'Available').length;
    const usedVouchers = db.wifiVouchers.filter((v) => v.status === 'Used').length;
    return {
      availableVouchers,
      usedVouchers,
      totalVouchers: db.wifiVouchers.length,
      anydeskCount: db.anydeskEntries.length,
      radioCount: db.radioEntries.length,
    };
  }, [db.wifiVouchers, db.anydeskEntries, db.radioEntries]);

  const activeAlerts = useMemo(
    () => deltas.filter((d) => d.status === 'unacknowledged').slice(0, 5),
    [deltas]
  );

  const itamAlerts = useMemo(() => {
    const overdueAssets = countOverdueAssets(db.assets);
    const overdueBundles = countOverdueBundles(db.assetBundles || []);
    const licenseAlerts = countExpiringLicenses(db.softwareLicenses || []);
    const lowStock = countLowStockConsumables(db.consumables || []);
    return {
      overdueTotal: overdueAssets + overdueBundles,
      overdueAssets,
      overdueBundles,
      expiringLicenses: licenseAlerts.totalAlert,
      expiredLicenses: licenseAlerts.expired,
      lowStock,
    };
  }, [db.assets, db.assetBundles, db.softwareLicenses, db.consumables]);

  return (
    <div className="space-y-6">
      {/* Executive Header & Quick Actions */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-4 border-b border-stone-200 dark:border-stone-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Operations Dashboard
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            TRISTELLAR IT DEPT. CMMS · Live hardware fleet, preventive maintenance, helpdesk, spares, and comms overview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ModuleGoogleSheetsBar
            links={db.googleSheetLinks || []}
            moduleTarget="dashboard"
            onAddLink={onAddSheetLink}
            onEditLink={onEditSheetLink}
          />

          <button
            type="button"
            onClick={onRestoreDefaultSheets}
            title="Restore default Google Sheet links"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Sync Sheets</span>
          </button>

          {onOpenDeltaAlerts && (
            <button
              type="button"
              onClick={onOpenDeltaAlerts}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
            >
              <BellRing className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
              <span>Alerts</span>
              <span className="font-mono tabular-nums font-semibold text-orange-600 dark:text-orange-400">
                {unacknowledgedDeltaCount}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('ai-office')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap"
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Open AI Agent Office</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ITAM Action Alerts (Overdue Returns, Expiring Licenses, Low-Stock Supplies) */}
      {(itamAlerts.overdueTotal > 0 ||
        itamAlerts.expiringLicenses > 0 ||
        itamAlerts.lowStock > 0) && (
        <div className="flex flex-wrap items-center gap-2.5">
          {itamAlerts.overdueTotal > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('assets')}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Overdue Returns: {itamAlerts.overdueTotal}{' '}
                <span className="font-normal opacity-80">
                  ({itamAlerts.overdueAssets} asset{itamAlerts.overdueAssets === 1 ? '' : 's'}
                  {itamAlerts.overdueBundles > 0 ? `, ${itamAlerts.overdueBundles} kit${itamAlerts.overdueBundles === 1 ? '' : 's'}` : ''})
                </span>
              </span>
            </button>
          )}
          {itamAlerts.expiringLicenses > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('licenses')}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>
                Licenses Expiring (&lt;30d): {itamAlerts.expiringLicenses}
                {itamAlerts.expiredLicenses > 0 ? ` (${itamAlerts.expiredLicenses} expired)` : ''}
              </span>
            </button>
          )}
          {itamAlerts.lowStock > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('licenses')}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors"
            >
              <Boxes className="w-3.5 h-3.5 shrink-0" />
              <span>Low-Stock Consumables: {itamAlerts.lowStock}</span>
            </button>
          )}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <button
          type="button"
          onClick={() => onNavigate('assets')}
          className="text-left rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
            <span className="font-medium">Hardware Fleet</span>
            <Server className="w-4 h-4 text-orange-600 dark:text-orange-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {assetStats.total}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              {assetStats.operational} ok
            </span>{' '}
            ·{' '}
            <span
              className={
                assetStats.attention > 0
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : ''
              }
            >
              {assetStats.attention} attention
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('maintenance')}
          className="text-left rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
            <span className="font-medium">Preventive Maint.</span>
            <ClipboardCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {pmStats.completionPct}%
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
            {pmStats.done} done · {pmStats.pending} pending
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('helpdesk')}
          className="text-left rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
            <span className="font-medium">Helpdesk Tickets</span>
            <Headset className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {helpdeskStats.total}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
            {helpdeskStats.openCount} open · {helpdeskStats.resolvedCount} resolved
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('parts')}
          className="text-left rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
            <span className="font-medium">Urgent Spares</span>
            <PackageSearch className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {partsAndDisposalStats.urgentCount}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
            {partsAndDisposalStats.totalParts} parts · {partsAndDisposalStats.forDisposalCount} disposal
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('comms', 'wifi')}
          className="text-left rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
            <span className="font-medium">Wi-Fi & Comms</span>
            <Wifi className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {commsAndWifiStats.availableVouchers}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
            vouchers free · {commsAndWifiStats.anydeskCount} AnyDesk · {commsAndWifiStats.radioCount} Radios
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ai-office')}
          className="text-left rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
            <span className="font-medium">AI Office Monitor</span>
            <Bot className="w-4 h-4 text-orange-600 dark:text-orange-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {unacknowledgedDeltaCount}
          </div>
          <div className="mt-1 text-[11px] text-stone-500 dark:text-stone-400 truncate">
            {unacknowledgedDeltaCount > 0 ? 'pending delta alerts' : 'all stations idle'}
          </div>
        </button>
      </div>

      {/* Primary Operational Grid: Branch Health + PM Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Branch Fleet Health */}
        <section className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Branch Hardware Distribution
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Click any branch to filter Asset Registry
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('assets')}
              className="text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline inline-flex items-center gap-1"
            >
              <span>View Registry</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {assetStats.branchRows.map(([branch, counts]) => {
              const okPct =
                counts.total > 0 ? Math.round((counts.operational / counts.total) * 100) : 0;
              return (
                <button
                  key={branch}
                  type="button"
                  onClick={() => onFilterAssetsByBranch(branch)}
                  className="w-full text-left p-3 rounded-lg border border-stone-200/80 dark:border-stone-800 hover:border-orange-300 dark:hover:border-orange-700 hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs mb-1.5">
                    <span className="font-semibold text-stone-900 dark:text-stone-100 inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-stone-400" />
                      {branch}
                    </span>
                    <span className="font-mono tabular-nums text-stone-600 dark:text-stone-300">
                      {counts.operational}/{counts.total} operational
                      {counts.attention > 0 ? ` · ${counts.attention} attention` : ''}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all"
                      style={{ width: `${okPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span>Computers: {assetStats.byCategory.Computer || 0}</span>
              <span>Printers: {assetStats.byCategory.Printer || 0}</span>
              <span>Peripherals: {assetStats.byCategory.Peripherals || 0}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span>GOOD {assetStats.byCondition.GOOD || 0}</span>
              <span>·</span>
              <span>FAIR {assetStats.byCondition.FAIR || 0}</span>
              <span>·</span>
              <span>POOR/BAD {(assetStats.byCondition.POOR || 0) + (assetStats.byCondition.BAD || 0)}</span>
            </div>
          </div>
        </section>

        {/* Quarterly PM Progress & Technician Load */}
        <section className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Quarterly Preventive Maintenance
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Completion progress across Q1–Q4 and technicians
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline inline-flex items-center gap-1"
            >
              <span>Open Schedule</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {QUARTERS.map((q) => {
              const row = pmStats.byQuarter[q] || { done: 0, pending: 0 };
              const qTotal = row.done + row.pending;
              const pct = qTotal > 0 ? Math.round((row.done / qTotal) * 100) : 0;
              return (
                <div
                  key={q}
                  className="p-3 rounded-lg border border-stone-200/80 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-950/40"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-800 dark:text-stone-200">{q}</span>
                    <span className="font-mono tabular-nums text-stone-500 dark:text-stone-400">
                      {pct}%
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] font-mono tabular-nums text-stone-600 dark:text-stone-300">
                    {row.done} done / {row.pending} left
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">
              Technician Workload
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {TECHNICIANS.map((tech) => {
                const counts = pmStats.byTech[tech] || { done: 0, pending: 0 };
                return (
                  <div
                    key={tech}
                    className="px-3 py-2 rounded-lg border border-stone-200/80 dark:border-stone-800 flex items-center justify-between text-xs"
                  >
                    <span className="font-medium text-stone-800 dark:text-stone-200">
                      {tech}
                    </span>
                    <span className="font-mono tabular-nums text-stone-500 dark:text-stone-400">
                      {counts.done} done · {counts.pending} pend
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-stone-100 dark:border-stone-800 space-y-1.5">
            <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">
              Next Pending Work Orders
            </div>
            {pmStats.pendingQueue.length === 0 ? (
              <div className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 py-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>All scheduled PM work orders are complete.</span>
              </div>
            ) : (
              <div className="divide-y divide-stone-100 dark:divide-stone-800">
                {pmStats.pendingQueue.map((task) => (
                  <div
                    key={task.id}
                    className="py-1.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-mono text-orange-600 dark:text-orange-400 font-medium mr-2">
                        {task.seqNumber || task.assetCode}
                      </span>
                      <span className="text-stone-800 dark:text-stone-200">
                        {task.equipmentName}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-stone-500 dark:text-stone-400 shrink-0">
                      {task.quarter} · {task.technician}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Secondary Grid: Urgent Parts / Attention Assets + Helpdesk & Agent Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Attention Assets & Urgent Spare Parts */}
        <section className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Assets & Spares Requiring Attention
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Degraded/down hardware and urgent or low-stock spare requests
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('parts')}
              className="text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline inline-flex items-center gap-1"
            >
              <span>Parts & Disposal</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            {assetStats.attentionList.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                  Flagged Hardware ({assetStats.attention})
                </div>
                <div className="divide-y divide-stone-100 dark:divide-stone-800">
                  {assetStats.attentionList.map((asset) => (
                    <div
                      key={asset.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-stone-500 dark:text-stone-400 mr-2">
                          {asset.assetCode}
                        </span>
                        <span className="font-medium text-stone-900 dark:text-stone-100">
                          {asset.equipmentName}
                        </span>
                        <span className="text-stone-500 dark:text-stone-400 ml-2">
                          ({asset.branchLocation})
                        </span>
                      </div>
                      <StatusBadge value={asset.operationalStatus} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                Urgent / Low-Stock Spares ({partsAndDisposalStats.urgentCount})
              </div>
              {partsAndDisposalStats.urgentParts.length === 0 ? (
                <div className="text-xs text-stone-500 dark:text-stone-400 py-1">
                  No urgent spare parts flagged.
                </div>
              ) : (
                <div className="divide-y divide-stone-100 dark:divide-stone-800">
                  {partsAndDisposalStats.urgentParts.map((part) => (
                    <div
                      key={part.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-stone-900 dark:text-stone-100">
                          {part.item}
                        </span>
                        <span className="text-stone-500 dark:text-stone-400 ml-2">
                          {part.type}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums text-[11px] text-stone-600 dark:text-stone-300">
                          Stock {part.stockLeft} · Req {part.requestQuantity}
                        </span>
                        {part.isUrgent && <StatusBadge value="Urgent" />}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Recent Helpdesk Tickets & AI Office Sync Summary */}
        <section className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Recent Helpdesk & Monitor Alerts
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Last sync: {formatShortDate(monitorState?.lastCheckedAt)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onTriggerDeltaSync && (
                <button
                  type="button"
                  onClick={onTriggerDeltaSync}
                  disabled={deltaSyncing}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`w-3 h-3 ${deltaSyncing ? 'animate-spin' : ''}`} />
                  <span>{deltaSyncing ? 'Syncing' : 'Sync'}</span>
                </button>
              )}
              {onOpenAgentChat && (
                <button
                  type="button"
                  onClick={() => onOpenAgentChat('all')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/70 transition-colors"
                >
                  <Bot className="w-3 h-3" />
                  <span>Ask Ops Agent</span>
                </button>
              )}
            </div>
          </div>

          {activeAlerts.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                <span>Unacknowledged Delta Alerts</span>
                <button
                  type="button"
                  onClick={() => onNavigate('ai-office')}
                  className="text-orange-600 dark:text-orange-400 hover:underline normal-case font-medium"
                >
                  Inspect in AI Office
                </button>
              </div>
              <div className="space-y-1.5">
                {activeAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="px-3 py-2 rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-medium text-stone-900 dark:text-stone-100 truncate">
                          {alert.title}
                        </div>
                        <div className="text-[11px] text-stone-600 dark:text-stone-400 line-clamp-1">
                          {alert.summary}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-[10px] uppercase text-amber-700 dark:text-amber-300 shrink-0">
                      {alert.severity}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
              <span>Latest Helpdesk Tickets</span>
              <button
                type="button"
                onClick={() => onNavigate('helpdesk')}
                className="text-orange-600 dark:text-orange-400 hover:underline normal-case font-medium"
              >
                Full Helpdesk Log
              </button>
            </div>
            {helpdeskStats.recentTickets.length === 0 ? (
              <div className="text-xs text-stone-500 dark:text-stone-400 py-1">
                No helpdesk tickets recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-stone-100 dark:divide-stone-800">
                {helpdeskStats.recentTickets.map((ticket) => (
                  <div
                    key={ticket.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-mono text-stone-500 dark:text-stone-400 mr-2">
                        #{ticket.ticketNo}
                      </span>
                      <span className="font-medium text-stone-900 dark:text-stone-100">
                        {ticket.description}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-stone-500 dark:text-stone-400 shrink-0">
                      {ticket.branchLocation} · {ticket.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
