import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  Bot,
  CheckCheck,
  CheckCircle2,
  Clock,
  Gamepad2,
  Info,
  LayoutGrid,
  ListFilter,
  RefreshCw,
  X,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { DeltaStationBoard } from '../monitor/DeltaStationBoard';
import { DeltaPixelOffice } from '../monitor/DeltaPixelOffice';
import { MONITOR_STATIONS } from '../../services/deltaMonitor';
import type {
  ActiveModule,
  CmmsDelta,
  DeltaSeverity,
  DeltaStatus,
  MonitorState,
} from '../../types/cmms';

interface DeltaAlertModalProps {
  isOpen: boolean;
  onClose: () => void;
  deltas: CmmsDelta[];
  monitorState: MonitorState | null;
  selectedStationId: string | null;
  onSelectStationId: (stationId: string | null) => void;
  syncing: boolean;
  syncNotice: string | null;
  syncError: string | null;
  updatingIds: string[];
  onTriggerSync: () => void;
  onUpdateStatus: (id: string, status: DeltaStatus) => void;
  onAcknowledgeAll: (stationId?: string | null) => void;
  onOpenModule?: (module: ActiveModule, subTab?: string) => void;
  onAskAgent?: (stationId?: string | null) => void;
}

const STATION_MODULE_TARGET: Record<
  string,
  { module: ActiveModule; subTab?: string; label: string }
> = {
  'assets-fleet': { module: 'assets', label: 'Open Asset Registry' },
  'preventive-maint': { module: 'maintenance', label: 'Open Preventive Maint.' },
  'helpdesk-triage': { module: 'helpdesk', label: 'Open Helpdesk' },
  'parts-disposal': { module: 'parts', label: 'Open Parts & Disposal' },
  'wifi-portal': { module: 'comms', subTab: 'wifi', label: 'Open Wi-Fi Vouchers' },
  'comms-handover': { module: 'team', label: 'Open Team & Notes' },
};

type ModalViewMode = 'alerts' | 'pixel' | 'cards';
type FilterTab = 'unacknowledged' | 'all' | 'resolved';

const SEVERITY_CONFIG: Record<
  DeltaSeverity,
  {
    label: string;
    textClass: string;
    cardClass: string;
    icon: React.ReactNode;
  }
> = {
  critical: {
    label: 'Critical',
    textClass: 'text-rose-700 dark:text-rose-300',
    cardClass:
      'border-rose-200/90 dark:border-rose-900/70 bg-rose-50/20 dark:bg-rose-950/15',
    icon: <AlertOctagon className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />,
  },
  warning: {
    label: 'Warning',
    textClass: 'text-amber-700 dark:text-amber-300',
    cardClass:
      'border-amber-200/90 dark:border-amber-900/70 bg-amber-50/20 dark:bg-amber-950/15',
    icon: <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />,
  },
  info: {
    label: 'Info',
    textClass: 'text-sky-700 dark:text-sky-300',
    cardClass: 'border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950/60',
    icon: <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />,
  },
};

function formatDeltaTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatSourceTable(table: string): string {
  return table
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export const DeltaAlertModal: React.FC<DeltaAlertModalProps> = ({
  isOpen,
  onClose,
  deltas,
  monitorState,
  selectedStationId,
  onSelectStationId,
  syncing,
  syncNotice,
  syncError,
  updatingIds,
  onTriggerSync,
  onUpdateStatus,
  onAcknowledgeAll,
  onOpenModule,
  onAskAgent,
}) => {
  const [viewMode, setViewMode] = useState<ModalViewMode>('alerts');
  const [filterTab, setFilterTab] = useState<FilterTab>('unacknowledged');

  const activeStation = useMemo(
    () => MONITOR_STATIONS.find((s) => s.id === selectedStationId) || null,
    [selectedStationId]
  );

  const stationScopedDeltas = useMemo(() => {
    if (!activeStation) return deltas;
    const allowed = new Set(activeStation.sourceTables);
    return deltas.filter((d) => allowed.has(d.sourceTable));
  }, [deltas, activeStation]);

  const unacknowledgedCount = useMemo(
    () => stationScopedDeltas.filter((d) => d.status === 'unacknowledged').length,
    [stationScopedDeltas]
  );

  const resolvedCount = useMemo(
    () => stationScopedDeltas.filter((d) => d.status === 'resolved').length,
    [stationScopedDeltas]
  );

  const visibleDeltas = useMemo(() => {
    if (filterTab === 'unacknowledged') {
      return stationScopedDeltas.filter((d) => d.status === 'unacknowledged');
    }
    if (filterTab === 'resolved') {
      return stationScopedDeltas.filter((d) => d.status === 'resolved');
    }
    return stationScopedDeltas;
  }, [stationScopedDeltas, filterTab]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="CMMS Delta Monitor Alerts"
      subtitle="Live station telemetry and change summaries synced from Supabase."
      maxWidthClass="max-w-4xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-stone-500 dark:text-stone-400">
            <strong className="font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {unacknowledgedCount}
            </strong>{' '}
            unacknowledged ·{' '}
            <strong className="font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {stationScopedDeltas.length}
            </strong>{' '}
            {activeStation ? `in ${activeStation.name}` : 'total recorded'}
          </span>
          <div className="flex items-center gap-2">
            {onAskAgent && (
              <button
                type="button"
                onClick={() => onAskAgent(selectedStationId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap"
              >
                <Bot className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                <span>{activeStation ? `Ask ${activeStation.name}` : 'Chat with Agent'}</span>
              </button>
            )}
            {unacknowledgedCount > 0 && (
              <button
                type="button"
                onClick={() => onAcknowledgeAll(selectedStationId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950 transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Acknowledge All ({unacknowledgedCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition-colors"
            >
              Dismiss
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Top Mode Toggle + Filter Tabs + Sync Action */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Toggle: Alerts Feed vs Pixel Office vs Card View */}
            <div className="inline-flex items-center p-1 rounded-lg bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setViewMode('alerts')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'alerts'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <ListFilter className="w-3.5 h-3.5" />
                <span>Alerts Feed</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('pixel')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'pixel'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>Pixel Office</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'cards'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Card View</span>
              </button>
            </div>

            {viewMode === 'alerts' && (
              <div className="inline-flex items-center p-1 rounded-lg bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
                {(
                  [
                    { id: 'unacknowledged', label: `Unacknowledged (${unacknowledgedCount})` },
                    { id: 'all', label: `All (${stationScopedDeltas.length})` },
                    { id: 'resolved', label: `Resolved (${resolvedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      filterTab === tab.id
                        ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                        : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onTriggerSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Checking Deltas...' : 'Check for New Deltas'}</span>
          </button>
        </div>

        {/* Active Station Filter Bar */}
        {activeStation && viewMode === 'alerts' && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg border border-orange-200 dark:border-orange-900/70 bg-orange-50/60 dark:bg-orange-950/30 text-xs">
            <div className="text-stone-700 dark:text-stone-200">
              Filtered to station:{' '}
              <strong className="font-semibold text-stone-900 dark:text-stone-100">
                {activeStation.name}
              </strong>{' '}
              <span className="text-stone-500 dark:text-stone-400">
                ({activeStation.role})
              </span>
            </div>
            <div className="flex items-center gap-3">
              {onAskAgent && (
                <button
                  type="button"
                  onClick={() => onAskAgent(activeStation.id)}
                  className="inline-flex items-center gap-1 font-semibold text-orange-700 dark:text-orange-300 hover:text-orange-900 dark:hover:text-orange-100 transition-colors"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>Ask Agent</span>
                </button>
              )}
              {onOpenModule && STATION_MODULE_TARGET[activeStation.id] && (
                <button
                  type="button"
                  onClick={() => {
                    const target = STATION_MODULE_TARGET[activeStation.id];
                    onOpenModule(target.module, target.subTab);
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-stone-800 dark:text-stone-100 hover:text-orange-700 dark:hover:text-orange-300 transition-colors"
                >
                  <span>{STATION_MODULE_TARGET[activeStation.id].label}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectStationId(null)}
                className="inline-flex items-center gap-1 font-medium text-orange-700 dark:text-orange-300 hover:text-orange-900 dark:hover:text-orange-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Show all stations</span>
              </button>
            </div>
          </div>
        )}

        {/* Sync Status Feedback */}
        {syncError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {syncError}
          </div>
        )}
        {syncNotice && !syncError && (
          <div className="px-3.5 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
            {syncNotice}
          </div>
        )}

        {/* Pixel Office or Card View inside Modal */}
        {viewMode === 'pixel' ? (
          <DeltaPixelOffice
            deltas={deltas}
            monitorState={monitorState}
            selectedStationId={selectedStationId}
            deltaSyncing={syncing}
            compact
            onSelectStation={(stationId) => {
              onSelectStationId(stationId);
              setViewMode('alerts');
            }}
            onTriggerSync={onTriggerSync}
          />
        ) : viewMode === 'cards' ? (
          <DeltaStationBoard
            deltas={deltas}
            monitorState={monitorState}
            selectedStationId={selectedStationId}
            compact
            syncing={syncing}
            defaultViewMode="cards"
            hideViewToggle
            onSelectStation={(stationId) => {
              onSelectStationId(stationId);
              setViewMode('alerts');
            }}
          />
        ) : visibleDeltas.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-xl border border-dashed border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40">
            <BellRing className="w-8 h-8 text-stone-400 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
              {filterTab === 'unacknowledged'
                ? 'All caught up — no unacknowledged deltas'
                : 'No delta alerts recorded in this view'}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              {activeStation
                ? `No alerts match ${activeStation.name} in this tab. Try switching to All or clearing the station filter.`
                : 'New asset, ticket, maintenance, note, or Wi-Fi voucher changes will pop up here automatically via Supabase Realtime.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleDeltas.map((delta) => {
              const sev = SEVERITY_CONFIG[delta.severity] || SEVERITY_CONFIG.info;
              const isBusy = updatingIds.includes(delta.id);
              return (
                <div
                  key={delta.id}
                  className={`rounded-xl border p-4 ${sev.cardClass}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="mt-0.5">{sev.icon}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] mb-1">
                          <span className={`font-semibold ${sev.textClass}`}>
                            {sev.label}
                          </span>
                          <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-stone-600 dark:text-stone-300 font-medium">
                            {delta.category}
                          </span>
                          <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono text-stone-500 dark:text-stone-400">
                            {formatSourceTable(delta.sourceTable)}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 leading-snug">
                          {delta.title}
                        </h3>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap shrink-0">
                      <Clock className="w-3 h-3" />
                      {formatDeltaTimestamp(delta.detectedAt)}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-stone-600 dark:text-stone-300 leading-relaxed pl-6">
                    {delta.summary}
                  </p>

                  <div className="mt-3 pl-6 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">
                      {delta.status === 'unacknowledged' ? (
                        <span className="text-orange-600 dark:text-orange-400 font-medium">
                          Awaiting operator review
                        </span>
                      ) : (
                        <span>
                          {delta.status === 'resolved' ? 'Resolved' : 'Acknowledged'}
                          {delta.acknowledgedBy ? ` by ${delta.acknowledgedBy}` : ''}
                          {delta.acknowledgedAt
                            ? ` · ${formatDeltaTimestamp(delta.acknowledgedAt)}`
                            : ''}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {delta.status === 'unacknowledged' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateStatus(delta.id, 'acknowledged')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50 transition-colors"
                        >
                          <CheckCheck className="w-3 h-3" />
                          <span>Acknowledge</span>
                        </button>
                      )}
                      {delta.status !== 'resolved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateStatus(delta.id, 'resolved')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Mark Resolved</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
