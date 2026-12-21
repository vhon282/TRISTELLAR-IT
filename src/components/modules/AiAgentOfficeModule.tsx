import React, { Suspense, lazy } from 'react';
import type {
  ActiveModule,
  CmmsDatabase,
  CmmsDelta,
  ItNote,
  MonitorState,
  WifiVoucherSubmission,
} from '../../types/cmms';

const DeltaOffice3D = lazy(() =>
  import('../monitor/DeltaOffice3D').then((m) => ({ default: m.DeltaOffice3D }))
);

interface AiAgentOfficeModuleProps {
  db?: CmmsDatabase;
  deltas: CmmsDelta[];
  monitorState: MonitorState | null;
  voucherSubmissions?: WifiVoucherSubmission[];
  itNotes?: ItNote[];
  deltaSyncing?: boolean;
  operatorName?: string;
  onTriggerDeltaSync?: () => void;
  onOpenDeltaAlerts?: () => void;
  onOpenDeltaAlertsForStation?: (stationId: string | null) => void;
  onNavigate: (module: ActiveModule, subTab?: string) => void;
  onDataMutated?: () => Promise<void> | void;
  onSaveVoucher?: (entry: CmmsDatabase['wifiVouchers'][number]) => void;
}

export const AiAgentOfficeModule: React.FC<AiAgentOfficeModuleProps> = ({
  db,
  deltas = [],
  monitorState = null,
  voucherSubmissions = [],
  itNotes = [],
  deltaSyncing = false,
  operatorName,
  onTriggerDeltaSync,
  onOpenDeltaAlerts,
  onOpenDeltaAlertsForStation,
  onNavigate,
  onDataMutated,
  onSaveVoucher,
}) => {
  return (
    <Suspense
      fallback={
        <div className="h-[calc(100vh-7.5rem)] min-h-[580px] rounded-xl border border-slate-800 bg-[#0b1220] flex items-center justify-center text-xs text-slate-400">
          Loading Interactive 3D AI Agent Office...
        </div>
      }
    >
      <DeltaOffice3D
        db={db}
        deltas={deltas}
        monitorState={monitorState}
        voucherSubmissions={voucherSubmissions}
        itNotes={itNotes}
        deltaSyncing={deltaSyncing}
        fillViewport
        operatorName={operatorName}
        onTriggerSync={onTriggerDeltaSync}
        onOpenModule={onNavigate}
        onDataMutated={onDataMutated}
        onSaveVoucher={onSaveVoucher}
        onSelectStation={(stationId) => {
          if (onOpenDeltaAlertsForStation) {
            onOpenDeltaAlertsForStation(stationId);
          } else if (onOpenDeltaAlerts) {
            onOpenDeltaAlerts();
          }
        }}
      />
    </Suspense>
  );
};
