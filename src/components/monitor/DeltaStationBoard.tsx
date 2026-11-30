import React, { Suspense, lazy, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Box,
  ClipboardCheck,
  Gamepad2,
  Headset,
  LayoutGrid,
  MessageSquareText,
  PackageSearch,
  RefreshCw,
  Server,
  Wifi,
} from 'lucide-react';
import type {
  CmmsDelta,
  MonitorState,
  MonitorStationSnapshot,
  StationLiveStatus,
} from '../../types/cmms';
import { buildStationSnapshots } from '../../services/deltaMonitor';
import { DeltaPixelOffice } from './DeltaPixelOffice';

const DeltaOffice3D = lazy(() =>
  import('./DeltaOffice3D').then((m) => ({ default: m.DeltaOffice3D }))
);

export type StationBoardViewMode = 'pixel' | '3d' | 'cards';

interface DeltaStationBoardProps {
  deltas: CmmsDelta[];
  monitorState: MonitorState | null;
  selectedStationId?: string | null;
  compact?: boolean;
  syncing?: boolean;
  defaultViewMode?: StationBoardViewMode;
  hideViewToggle?: boolean;
  researching?: boolean;
  newResearchCount?: number;
  onSelectStation: (stationId: string) => void;
  onTriggerSync?: () => void;
  onOpenAllAlerts?: () => void;
  onOpenResearch?: () => void;
  onOpenAgentChat?: (agentId?: string) => void;
}

const STATION_ICONS: Record<string, React.ReactNode> = {
  'assets-fleet': <Server className="w-4 h-4" />,
  'preventive-maint': <ClipboardCheck className="w-4 h-4" />,
  'helpdesk-triage': <Headset className="w-4 h-4" />,
  'parts-disposal': <PackageSearch className="w-4 h-4" />,
  'wifi-portal': <Wifi className="w-4 h-4" />,
  'comms-handover': <MessageSquareText className="w-4 h-4" />,
};

const STATUS_STYLE: Record<
  StationLiveStatus,
  {
    dotClass: string;
    textClass: string;
    iconBgClass: string;
    surfaceClass: string;
  }
> = {
  'Needs Triage': {
    dotClass: 'bg-rose-500 animate-pulse',
    textClass: 'text-rose-700 dark:text-rose-300',
    iconBgClass:
      'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900',
    surfaceClass:
      'border-rose-200/90 dark:border-rose-900/70 bg-rose-50/20 dark:bg-rose-950/10',
  },
  'New Deltas': {
    dotClass: 'bg-orange-500 animate-pulse',
    textClass: 'text-orange-700 dark:text-orange-300',
    iconBgClass:
      'bg-orange-50 text-orange-700 border-orange-200/80 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-900',
    surfaceClass:
      'border-orange-200/90 dark:border-orange-900/70 bg-orange-50/20 dark:bg-orange-950/10',
  },
  Idle: {
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    iconBgClass:
      'bg-stone-100 text-stone-600 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700',
    surfaceClass:
      'border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900',
  },
};

function formatStationTime(iso: string | null): string {
  if (!iso) return 'Awaiting first sync';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatSyncStatusLabel(rawStatus?: string): string {
  const s = String(rawStatus || 'idle').toLowerCase();
  if (s === 'no_deltas') return 'Up to date (no deltas)';
  if (s === 'ok') return 'Synced with new alerts';
  if (s === 'error') return 'Sync error';
  return 'Ready';
}

export const DeltaStationBoard: React.FC<DeltaStationBoardProps> = ({
  deltas,
  monitorState,
  selectedStationId = null,
  compact = false,
  syncing = false,
  defaultViewMode = '3d',
  hideViewToggle = false,
  researching = false,
  newResearchCount = 0,
  onSelectStation,
  onTriggerSync,
  onOpenAllAlerts,
  onOpenResearch,
  onOpenAgentChat,
}) => {
  const [viewMode, setViewMode] = useState<StationBoardViewMode>(defaultViewMode);

  const stations: MonitorStationSnapshot[] = useMemo(
    () => buildStationSnapshots(deltas, monitorState),
    [deltas, monitorState]
  );

  const summaryCounts = useMemo(() => {
    let needsTriage = 0;
    let newDeltas = 0;
    let idle = 0;
    for (const st of stations) {
      if (st.status === 'Needs Triage') needsTriage += 1;
      else if (st.status === 'New Deltas') newDeltas += 1;
      else idle += 1;
    }
    return { needsTriage, newDeltas, idle };
  }, [stations]);

  return (
    <div className="space-y-4">
      {/* Live Monitor Watermark, View Toggle & Station Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-200/80 dark:border-stone-800">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
            <span className="font-medium text-stone-800 dark:text-stone-200">
              Watermark:{' '}
              <span className="font-mono tabular-nums">
                {monitorState?.lastCheckedAt
                  ? formatStationTime(monitorState.lastCheckedAt)
                  : 'Not yet synced'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatSyncStatusLabel(monitorState?.lastSyncStatus)}</span>
            {typeof monitorState?.lastDeltaCount === 'number' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Last batch: {monitorState.lastDeltaCount}
                </span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="font-mono tabular-nums text-rose-700 dark:text-rose-300 font-medium">
              {summaryCounts.needsTriage} Needs Triage
            </span>
            <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">
              ·
            </span>
            <span className="font-mono tabular-nums text-orange-700 dark:text-orange-300 font-medium">
              {summaryCounts.newDeltas} New Deltas
            </span>
            <span className="text-stone-300 dark:text-stone-700" aria-hidden="true">
              ·
            </span>
            <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
              {summaryCounts.idle} Idle
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hideViewToggle && (
            <div className="inline-flex items-center p-1 rounded-lg bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === '3d'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>3D Office View</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('pixel')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'pixel'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>Pixel Office View</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'cards'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Card View</span>
              </button>
            </div>
          )}

          {onTriggerSync && (
            <button
              type="button"
              onClick={onTriggerSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Checking...' : 'Run Delta Check'}</span>
            </button>
          )}
          {onOpenAgentChat && (
            <button
              type="button"
              onClick={() => onOpenAgentChat(selectedStationId || 'all')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/70 transition-colors whitespace-nowrap"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Chat with Agent</span>
            </button>
          )}
          {onOpenAllAlerts && (
            <button
              type="button"
              onClick={onOpenAllAlerts}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition-colors whitespace-nowrap"
            >
              <span>Open Triage Modal</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {monitorState?.lastError && (
        <div className="px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          Last sync warning: {monitorState.lastError}
        </div>
      )}

      {viewMode === 'pixel' ? (
        <DeltaPixelOffice
          deltas={deltas}
          monitorState={monitorState}
          selectedStationId={selectedStationId}
          deltaSyncing={syncing}
          compact={compact}
          researching={researching}
          newResearchCount={newResearchCount}
          onSelectStation={onSelectStation}
          onTriggerSync={onTriggerSync}
          onOpenResearch={onOpenResearch}
        />
      ) : viewMode === '3d' ? (
        <Suspense
          fallback={
            <div className="h-[380px] rounded-xl border border-stone-800 bg-[#11151d] flex items-center justify-center text-xs text-stone-400">
              Loading 3D IT Operations Floor...
            </div>
          }
        >
          <DeltaOffice3D
            deltas={deltas}
            monitorState={monitorState}
            selectedStationId={selectedStationId}
            deltaSyncing={syncing}
            compact={compact}
            researching={researching}
            newResearchCount={newResearchCount}
            onSelectStation={onSelectStation}
            onTriggerSync={onTriggerSync}
            onOpenResearch={onOpenResearch}
          />
        </Suspense>
      ) : (
        <div
          className={
            compact
              ? 'grid grid-cols-1 md:grid-cols-2 gap-3'
              : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4'
          }
        >
          {stations.map((station) => {
            const style = STATUS_STYLE[station.status];
            const isSelected = selectedStationId === station.id;

            return (
              <button
                key={station.id}
                type="button"
                onClick={() => onSelectStation(station.id)}
                className={`group text-left rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 min-h-[144px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                  style.surfaceClass
                } ${
                  isSelected
                    ? 'ring-2 ring-orange-500 border-orange-400 dark:border-orange-600'
                    : 'hover:border-orange-300 dark:hover:border-orange-700 hover:shadow-xs'
                }`}
              >
                <div className="space-y-2.5 w-full">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${style.iconBgClass}`}
                      >
                        {STATION_ICONS[station.id] || <Server className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate group-hover:text-orange-700 dark:group-hover:text-orange-300 transition-colors">
                          {station.name}
                        </h3>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                          {station.role}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${style.textClass}`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${style.dotClass}`}
                        aria-hidden="true"
                      />
                      {station.status}
                    </span>
                  </div>

                  {station.latestDelta ? (
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-stone-800 dark:text-stone-200 line-clamp-1">
                        {station.latestDelta.title}
                      </p>
                      <p className="text-xs text-stone-600 dark:text-stone-400 line-clamp-2 leading-relaxed">
                        {station.latestDelta.summary}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                      Monitoring {station.sourceTables.join(', ').replace(/_/g, ' ')}. No delta alerts recorded in the current window.
                    </p>
                  )}
                </div>

                <div className="pt-2.5 border-t border-stone-200/70 dark:border-stone-800 flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400 w-full">
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    <span className="font-mono tabular-nums text-stone-700 dark:text-stone-300 font-medium">
                      {station.unacknowledgedCount} pending
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums truncate">
                      {formatStationTime(station.lastActivityAt)}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-medium text-stone-700 dark:text-stone-300 group-hover:text-orange-600 dark:group-hover:text-orange-400 shrink-0 transition-colors">
                    <span>{station.unacknowledgedCount > 0 ? 'Triage' : 'View'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

