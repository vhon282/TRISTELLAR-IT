import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Server,
  ClipboardCheck,
  PackageSearch,
  RadioTower,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  Moon,
  DatabaseBackup,
  Menu,
  X,
  ArrowRight,
  MessageSquareText,
  LogOut,
  Headset,
  BellRing,
  Bot,
  CalendarDays,
  FileSpreadsheet,
  ExternalLink,
  KeyRound,
} from 'lucide-react';
import {
  ActiveModule,
  AgentChatId,
  AnyDeskEntry,
  Asset,
  AssetBundle,
  AssetCategory,
  AuditSession,
  CmmsDatabase,
  CmmsDelta,
  ConsumableItem,
  CustodyEvent,
  DeltaStatus,
  DisposalKeepItem,
  GlobalSearchResult,
  GoogleSheetLink,
  GoogleSheetTargetModule,
  ItNote,
  MaintenanceResetPayload,
  MaintenanceTask,
  MonitorState,
  OnlinePresenceUser,
  RadioEntry,
  SoftwareLicense,
  SparePartRequest,
  TeamChatMessage,
  WifiAuthorizedDevice,
  WifiVoucher,
  WifiVoucherSubmission,
} from './types/cmms';
import {
  DEFAULT_ANYDESK_ENTRIES,
  DEFAULT_CHECKLIST,
  DEFAULT_GOOGLE_SHEET_LINKS,
  SEED_DATABASE,
  SEED_MOUSE_DISPOSAL_BATCH,
} from './data/seedData';
import { mergeConchuAndTopologyAssets } from './data/conchuTopologyAssets';
import { generateUid } from './utils/csv';
import { fetchSeedHelpdeskTickets } from './utils/helpdeskTickets';
import {
  fetchSeedWifiVouchers,
  mergeWifiVouchers,
  removeExpiredWifiVouchers,
} from './utils/wifiVouchers';
import {
  fetchSeedAssetInventory,
  mergeAssetInventoryRows,
} from './utils/assetInventorySeed';
import { decodeBundleFromQueryParam } from './utils/assetBundles';
import {
  applyDefaultPhotoMatchesToAssets,
  matchHardwarePhotoLocally,
} from './utils/assetPhotos';
import { applyAutoTrashToDisposalItems } from './utils/itamHelpers';
import { classifyAssetCategory } from './utils/assetCategorizer';
import { resolveAssetPhotosViaApi } from './services/assetPhotoLookup';
import {
  loadThemePreference,
  notifyCmmsStateChanged,
  saveThemePreference,
  storageAdapter,
  subscribeCmmsStateSync,
} from './services/storageAdapter';
import {
  getOrCreateClientId,
  mergeChatMessage,
  mergeItNote,
  mergeItNoteLists,
  teamSocket,
} from './services/teamSocket';
import { ExecutiveDashboard } from './components/modules/ExecutiveDashboard';
import { AssetRegistryModule } from './components/modules/AssetRegistryModule';
import { PreventiveMaintenanceModule } from './components/modules/PreventiveMaintenanceModule';
import { PartsDisposalModule } from './components/modules/PartsDisposalModule';
import {
  CommsDirectoryModule,
  CommsSubTab,
} from './components/modules/CommsDirectoryModule';
import { TeamNotesModule } from './components/modules/TeamNotesModule';
import { HelpdeskReportModule } from './components/modules/HelpdeskReportModule';
import { OperationsCalendarModule } from './components/modules/OperationsCalendarModule';
import { LicensesConsumablesModule } from './components/modules/LicensesConsumablesModule';
import { BackupRestoreModal } from './components/modals/BackupRestoreModal';
import { CheckoutSubmission } from './components/modals/CheckoutHandoverModal';
import { DeltaAlertModal } from './components/modals/DeltaAlertModal';
import { GoogleSheetLinkModal } from './components/modals/GoogleSheetLinkModal';
import { GoogleSheetAutoSyncModal } from './components/modals/GoogleSheetAutoSyncModal';
import { AgentChatModal } from './components/modals/AgentChatModal';
import {
  OPEN_SHEETS_AUTOSYNC_EVENT,
  pullGoogleSheetNow,
} from './services/googleSheetsSync';
import { applySheetRowsToCmmsPayload } from './utils/sheetSyncMapper';
import { LoginScreen } from './components/auth/LoginScreen';

const AiAgentOfficeModule = lazy(() =>
  import('./components/modules/AiAgentOfficeModule').then((m) => ({
    default: m.AiAgentOfficeModule,
  }))
);
const ScannedBundlePage = lazy(() =>
  import('./components/bundles/ScannedBundlePage').then((m) => ({
    default: m.ScannedBundlePage,
  }))
);
const VoucherRegistrationPage = lazy(() =>
  import('./components/vouchers/VoucherRegistrationPage').then((m) => ({
    default: m.VoucherRegistrationPage,
  }))
);
const StaffTicketSubmissionPage = lazy(() =>
  import('./components/tickets/StaffTicketSubmissionPage').then((m) => ({
    default: m.StaffTicketSubmissionPage,
  }))
);
import {
  AuthUser,
  clearAuthSession,
  loadAuthSession,
  saveAuthSession,
} from './services/auth';
import {
  MONITOR_STATIONS,
  acknowledgeManyDeltas,
  fetchMonitorState,
  fetchRecentDeltas,
  mergeCmmsDeltaLists,
  subscribeCmmsDeltas,
  subscribeMonitorState,
  triggerMonitorSync,
  updateDeltaStatus,
} from './services/deltaMonitor';
import {
  applyVoucherSubmissions,
  deleteRemoteVoucherSubmission,
  fetchRemoteVoucherSubmissions,
  isVoucherFormRoute,
  mergeVoucherSubmissionLists,
  readLocalVoucherSubmissions,
  subscribeVoucherSubmissions,
} from './services/voucherSubmissions';
import {
  fetchRemoteStaffTicketSubmissions,
  isStaffTicketFormRoute,
  mergeStaffTicketSubmissionsIntoHelpdesk,
  readLocalStaffTicketSubmissions,
  subscribeStaffTicketSubmissions,
} from './services/publicTicketSubmissions';
import { getSupabaseClient } from './services/supabaseClient';

interface NavItem {
  id: ActiveModule;
  label: string;
  icon: React.ReactNode;
}

const VALID_ACTIVE_MODULES: ReadonlySet<ActiveModule> = new Set([
  'dashboard',
  'ai-office',
  'assets',
  'maintenance',
  'calendar',
  'parts',
  'licenses',
  'comms',
  'helpdesk',
  'team',
]);

function getInitialActiveModule(): ActiveModule {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('page') as ActiveModule | null;
    if (raw && VALID_ACTIVE_MODULES.has(raw)) {
      return raw;
    }
  } catch {
    // ignore URL errors
  }
  return 'ai-office';
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'assets',
    label: 'Asset Registry',
    icon: <Server className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'maintenance',
    label: 'Preventive Maint.',
    icon: <ClipboardCheck className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'calendar',
    label: 'Operations Calendar',
    icon: <CalendarDays className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'parts',
    label: 'Parts & Disposal',
    icon: <PackageSearch className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'licenses',
    label: 'Licenses & Supplies',
    icon: <KeyRound className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'comms',
    label: 'IT Comms Hub',
    icon: <RadioTower className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'helpdesk',
    label: 'Helpdesk Report',
    icon: <Headset className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'team',
    label: 'Team Chat & Notes',
    icon: <MessageSquareText className="w-4 h-4 shrink-0" />,
  },
];

export default function App() {
  const [db, setDb] = useState<CmmsDatabase>(() => structuredClone(SEED_DATABASE));
  const [isLoaded, setIsLoaded] = useState(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [activeModule, setActiveModule] = useState<ActiveModule>(() =>
    getInitialActiveModule()
  );
  const [commsSubTab, setCommsSubTab] = useState<CommsSubTab>('anydesk');
  const [assetViewMode, setAssetViewMode] = useState<
    'inventory' | 'schedule' | 'bundles' | 'audit'
  >('inventory');
  const [assetBranchJump, setAssetBranchJump] = useState<string>('ALL');
  const [pmSearchJump, setPmSearchJump] = useState<string>('');
  const [pmPresetScheduleDate, setPmPresetScheduleDate] = useState<string | null>(null);
  const [requestedNewTicket, setRequestedNewTicket] = useState<{
    branchLocation?: string;
    description?: string;
    department?: string;
    nonce: number;
  } | null>(null);

  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapperRef = useRef<HTMLDivElement | null>(null);

  const [authUser, setAuthUser] = useState<AuthUser | null>(() => loadAuthSession());
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [editingSheetLink, setEditingSheetLink] = useState<GoogleSheetLink | null>(null);
  const [sheetDefaultTarget, setSheetDefaultTarget] =
    useState<GoogleSheetTargetModule>('dashboard');
  const [autoSyncModalOpen, setAutoSyncModalOpen] = useState(false);
  const [autoSyncInitialLink, setAutoSyncInitialLink] =
    useState<GoogleSheetLink | null>(null);
  const [autoSyncDefaultTarget, setAutoSyncDefaultTarget] =
    useState<GoogleSheetTargetModule>('dashboard');

  const [scannedRoute, setScannedRoute] = useState<{
    active: boolean;
    bundle: AssetBundle | null;
    error?: string;
  }>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawBundle = params.get('bundle');
      if (rawBundle !== null) {
        const decoded = decodeBundleFromQueryParam(rawBundle);
        return { active: true, bundle: decoded.bundle, error: decoded.error };
      }
    } catch {
      // ignore URL parsing errors
    }
    return { active: false, bundle: null };
  });
  const [voucherFormRoute] = useState<boolean>(() => isVoucherFormRoute());
  const [ticketFormRoute] = useState<boolean>(() => isStaffTicketFormRoute());
  const publicPortalRoute = voucherFormRoute || ticketFormRoute;
  const [previewBundle, setPreviewBundle] = useState<AssetBundle | null>(null);
  const [voucherSubmissions, setVoucherSubmissions] = useState<WifiVoucherSubmission[]>(
    () => readLocalVoucherSubmissions()
  );

  // Real-time Team Chat & IT Notes state (Supabase Realtime + Presence)
  const [teamMessages, setTeamMessages] = useState<TeamChatMessage[]>([]);
  const [itNotes, setItNotes] = useState<ItNote[]>([]);
  const dbItNotesRef = useRef<ItNote[]>([]);
  const deletedNoteIdsRef = useRef<Set<string>>(new Set());
  const [onlineUsers, setOnlineUsers] = useState<OnlinePresenceUser[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const activeModuleRef = useRef<ActiveModule>(activeModule);
  const operatorNameRef = useRef<string>(authUser?.displayName || '');

  // Delta Monitor alerts state (Supabase Realtime INSERT & UPDATE on cmms_deltas + monitor_state)
  const [cmmsDeltas, setCmmsDeltas] = useState<CmmsDelta[]>([]);
  const [monitorState, setMonitorState] = useState<MonitorState | null>(null);
  const [selectedDeltaStationId, setSelectedDeltaStationId] = useState<string | null>(null);
  const [deltaModalOpen, setDeltaModalOpen] = useState(false);
  const [deltaSyncing, setDeltaSyncing] = useState(false);
  const [deltaSyncNotice, setDeltaSyncNotice] = useState<string | null>(null);
  const [deltaSyncError, setDeltaSyncError] = useState<string | null>(null);
  const [deltaUpdatingIds, setDeltaUpdatingIds] = useState<string[]>([]);
  const seenPopupDeltaIdsRef = useRef<Set<string>>(new Set());

  const [agentChatModalOpen, setAgentChatModalOpen] = useState(false);
  const [selectedChatAgentId, setSelectedChatAgentId] = useState<AgentChatId>('all');

  const openAgentChat = (agentId?: string | null) => {
    const validIds = new Set<AgentChatId>([
      'all',
      'assets-fleet',
      'preventive-maint',
      'helpdesk-triage',
      'parts-disposal',
      'wifi-portal',
      'comms-handover',
    ]);
    const normalized = (agentId || 'all') as AgentChatId;
    setSelectedChatAgentId(validIds.has(normalized) ? normalized : 'all');
    setAgentChatModalOpen(true);
  };

  const refreshWorkspaceAfterAgentMutation = async () => {
    try {
      const [reloadedDb, refreshedDeltas, teamState] = await Promise.all([
        storageAdapter.load(),
        fetchRecentDeltas(100),
        teamSocket.loadInitialState().catch(() => null),
      ]);
      remoteLoadedDbRef.current = reloadedDb;
      dbItNotesRef.current = reloadedDb.itNotes ?? [];
      setDb(reloadedDb);
      setItNotes((prev) =>
        mergeItNoteLists(
          mergeItNoteLists(prev, teamState?.notes ?? [], deletedNoteIdsRef.current),
          reloadedDb.itNotes ?? [],
          deletedNoteIdsRef.current
        )
      );
      setCmmsDeltas((prev) => mergeCmmsDeltaLists(prev, refreshedDeltas));
      notifyCmmsStateChanged(reloadedDb.updatedAt);
    } catch {
      // Best-effort refresh after agent action
    }
  };

  useEffect(() => {
    operatorNameRef.current = authUser?.displayName || '';
  }, [authUser]);

  useEffect(() => {
    activeModuleRef.current = activeModule;
    if (activeModule === 'team') {
      setUnreadChatCount(0);
    }
  }, [activeModule]);

  const [reloadingHelpdeskLog, setReloadingHelpdeskLog] = useState(false);
  const [reloadingVouchers, setReloadingVouchers] = useState(false);
  const shouldPersistDbRef = useRef(false);
  const remoteLoadedDbRef = useRef<CmmsDatabase | null>(null);

  const HELPDESK_SEED_KEY = 'tristellar_helpdesk_tickets_seeded_v6';
  const WIFI_VOUCHER_SEED_KEY = 'tristellar_wifi_vouchers_seeded_v5';
  const DISPOSAL_MOUSE_BATCH_SEED_KEY = 'tristellar_disposal_mouse_batch_v2';
  const CONCHU_TOPOLOGY_SYNC_KEY = 'tristellar_conchu_topology_assets_v2';
  const ASSET_INVENTORY_SYNC_KEY = 'tristellar_asset_inventory_e79f7d87_v2';
  const ANYDESK_DIRECTORY_SYNC_KEY = 'tristellar_anydesk_roster_v3';
  const ASSET_PHOTO_HYDRATE_KEY = 'tristellar_asset_photos_v2';
  const ASSET_SMART_CATEGORY_KEY = 'tristellar_smart_categories_v1';

  const handleReloadInitialVouchers = async () => {
    setReloadingVouchers(true);
    try {
      const [seededVouchers, remoteSubs] = await Promise.all([
        fetchSeedWifiVouchers(),
        fetchRemoteVoucherSubmissions(),
      ]);
      const allSubs = mergeVoucherSubmissionLists(
        remoteSubs,
        readLocalVoucherSubmissions()
      );
      setVoucherSubmissions(allSubs);
      if (seededVouchers.length > 0 || allSubs.length > 0) {
        updateDb((prev) => {
          const seededCodes = new Set(
            seededVouchers.map((v) => v.voucherCode.trim().toLowerCase())
          );
          const cleanedPrev = prev.wifiVouchers.filter((v) => {
            const code = v.voucherCode.trim().toLowerCase();
            if ((code === 'f48rb8' || code === 'kgcz47') && !seededCodes.has(code) && !v.employeeName) {
              return false;
            }
            return true;
          });
          const mergedSeed =
            seededVouchers.length > 0
              ? mergeWifiVouchers(cleanedPrev, seededVouchers)
              : cleanedPrev;
          const applied = applyVoucherSubmissions(mergedSeed, allSubs);
          const cleanedActive = removeExpiredWifiVouchers(applied.vouchers).vouchers;
          return {
            ...prev,
            wifiVouchers: cleanedActive,
          };
        });
        try {
          window.localStorage.setItem(WIFI_VOUCHER_SEED_KEY, '1');
        } catch {
          // ignore storage errors
        }
      }
    } catch {
      // ignore fetch errors if offline
    } finally {
      setReloadingVouchers(false);
    }
  };

  const handleReloadInitialHelpdeskLog = async () => {
    setReloadingHelpdeskLog(true);
    try {
      const seededTickets = await fetchSeedHelpdeskTickets();
      if (seededTickets.length > 0) {
        const seed2026Report = SEED_DATABASE.helpdeskReports.find((r) => r.year === 2026);
        updateDb((prev) => ({
          ...prev,
          helpdeskTickets: seededTickets,
          helpdeskReports: seed2026Report
            ? prev.helpdeskReports.map((r) => (r.year === 2026 ? seed2026Report : r))
            : prev.helpdeskReports,
        }));
        try {
          window.localStorage.setItem(HELPDESK_SEED_KEY, '1');
        } catch {
          // ignore storage errors
        }
      }
    } catch {
      // ignore fetch errors if offline
    } finally {
      setReloadingHelpdeskLog(false);
    }
  };

  // Load persisted CMMS data once authenticated and hydrate 2026 Helpdesk Ticket Log + Portal Vouchers if needed
  useEffect(() => {
    if (!authUser || publicPortalRoute) return;
    let cancelled = false;

    storageAdapter
      .load()
      .then(async (loaded) => {
        if (cancelled) return;
        dbItNotesRef.current = loaded.itNotes ?? [];
        setDb(loaded);
        if (loaded.itNotes && loaded.itNotes.length > 0) {
          setItNotes((prev) =>
            mergeItNoteLists(prev, loaded.itNotes ?? [], deletedNoteIdsRef.current)
          );
        }
        setIsLoaded(true);

        let alreadySeededV6 = false;
        try {
          alreadySeededV6 = window.localStorage.getItem(HELPDESK_SEED_KEY) === '1';
        } catch {
          alreadySeededV6 = false;
        }

        let alreadySeededVouchersV1 = false;
        try {
          alreadySeededVouchersV1 =
            window.localStorage.getItem(WIFI_VOUCHER_SEED_KEY) === '1';
        } catch {
          alreadySeededVouchersV1 = false;
        }

        const existingCount = loaded.helpdeskTickets?.length ?? 0;
        if (existingCount === 0 || (!alreadySeededV6 && existingCount < 1478)) {
          try {
            const seededTickets = await fetchSeedHelpdeskTickets();
            if (!cancelled && seededTickets.length > 0) {
              const seed2026Report = SEED_DATABASE.helpdeskReports.find(
                (r) => r.year === 2026
              );
              updateDb((prev) => {
                const existingNos = new Set(prev.helpdeskTickets.map((t) => t.ticketNo));
                const nextTickets =
                  prev.helpdeskTickets.length <= 1440
                    ? seededTickets
                    : [
                        ...prev.helpdeskTickets,
                        ...seededTickets.filter((t) => !existingNos.has(t.ticketNo)),
                      ];
                return {
                  ...prev,
                  helpdeskTickets: nextTickets,
                  helpdeskReports: seed2026Report
                    ? prev.helpdeskReports.map((r) =>
                        r.year === 2026 ? seed2026Report : r
                      )
                    : prev.helpdeskReports,
                };
              });
              try {
                window.localStorage.setItem(HELPDESK_SEED_KEY, '1');
              } catch {
                // ignore
              }
            }
          } catch {
            // ignore if asset unavailable
          }
        }

        const existingVoucherCount = loaded.wifiVouchers?.length ?? 0;
        const hasExpiredVouchers = (loaded.wifiVouchers ?? []).some(
          (v) =>
            v.status === 'Expired' ||
            (v.portalStatus || '').trim().toLowerCase() === 'expired'
        );
        if (existingVoucherCount === 0 || !alreadySeededVouchersV1 || hasExpiredVouchers) {
          try {
            const seededVouchers =
              existingVoucherCount === 0 || !alreadySeededVouchersV1
                ? await fetchSeedWifiVouchers()
                : [];
            if (!cancelled) {
              updateDb((prev) => {
                const seededCodes = new Set(
                  seededVouchers.map((v) => v.voucherCode.trim().toLowerCase())
                );
                const cleanedPrev = prev.wifiVouchers.filter((v) => {
                  const code = v.voucherCode.trim().toLowerCase();
                  if ((code === 'f48rb8' || code === 'kgcz47') && !seededCodes.has(code) && !v.employeeName) {
                    return false;
                  }
                  return true;
                });
                const merged =
                  seededVouchers.length > 0
                    ? mergeWifiVouchers(cleanedPrev, seededVouchers)
                    : cleanedPrev;
                const activeOnly = removeExpiredWifiVouchers(merged);
                if (
                  seededVouchers.length === 0 &&
                  activeOnly.removedCount === 0 &&
                  cleanedPrev.length === prev.wifiVouchers.length
                ) {
                  return prev;
                }
                return {
                  ...prev,
                  wifiVouchers: activeOnly.vouchers,
                };
              });
              try {
                window.localStorage.setItem(WIFI_VOUCHER_SEED_KEY, '1');
              } catch {
                // ignore
              }
            }
          } catch {
            if (!cancelled && hasExpiredVouchers) {
              updateDb((prev) => {
                const activeOnly = removeExpiredWifiVouchers(prev.wifiVouchers);
                if (activeOnly.removedCount === 0) return prev;
                return { ...prev, wifiVouchers: activeOnly.vouchers };
              });
            }
          }
        }

        // Sync any public Ruijie voucher registration submissions (remote + local queue)
        try {
          const remoteSubs = await fetchRemoteVoucherSubmissions();
          const allSubs = mergeVoucherSubmissionLists(
            remoteSubs,
            readLocalVoucherSubmissions()
          );
          if (!cancelled) {
            setVoucherSubmissions(allSubs);
          }
          if (!cancelled && allSubs.length > 0) {
            updateDb((prev) => {
              const applied = applyVoucherSubmissions(prev.wifiVouchers, allSubs);
              if (!applied.changed) return prev;
              return {
                ...prev,
                wifiVouchers: applied.vouchers,
              };
            });
          }
        } catch {
          // ignore if submissions table is not yet created
        }

        // Sync any public Staff Helpdesk Ticket submissions into helpdeskTickets
        try {
          const remoteTicketSubs = await fetchRemoteStaffTicketSubmissions();
          const localTicketSubs = readLocalStaffTicketSubmissions();
          const subMap = new Map([...remoteTicketSubs, ...localTicketSubs].map((s) => [s.id, s]));
          const allTicketSubs = Array.from(subMap.values());
          if (!cancelled && allTicketSubs.length > 0) {
            updateDb((prev) => {
              const merged = mergeStaffTicketSubmissionsIntoHelpdesk(
                prev.helpdeskTickets,
                allTicketSubs
              );
              if (merged.addedCount === 0) return prev;
              return {
                ...prev,
                helpdeskTickets: merged.tickets,
              };
            });
          }
        } catch {
          // ignore if staff_ticket_submissions table is not yet created
        }

        // One-time idempotent merge of the 9 cataloged defective mouse turnover logs
        let alreadySeededMouseBatch = false;
        try {
          alreadySeededMouseBatch =
            window.localStorage.getItem(DISPOSAL_MOUSE_BATCH_SEED_KEY) === '1';
        } catch {
          alreadySeededMouseBatch = false;
        }
        if (!alreadySeededMouseBatch && !cancelled) {
          const mouseBatchIds = new Set(SEED_MOUSE_DISPOSAL_BATCH.map((m) => m.id));
          const mouseBatchTags = new Set(
            SEED_MOUSE_DISPOSAL_BATCH.map((m) =>
              m.assetTag.replace(/\s+/g, '').toUpperCase()
            )
          );
          updateDb((prev) => {
            let changed = false;
            const normalizedExisting = prev.disposalItems.map((d) => {
              const normTag = d.assetTag.replace(/\s+/g, '').toUpperCase();
              if (
                (mouseBatchIds.has(d.id) || mouseBatchTags.has(normTag)) &&
                d.status !== 'Defective'
              ) {
                changed = true;
                return { ...d, status: 'Defective' as const };
              }
              return d;
            });

            const existingIds = new Set(normalizedExisting.map((d) => d.id));
            const existingTags = new Set(
              normalizedExisting.map((d) =>
                d.assetTag.replace(/\s+/g, '').toUpperCase()
              )
            );
            const missing = SEED_MOUSE_DISPOSAL_BATCH.filter(
              (item) =>
                !existingIds.has(item.id) &&
                !existingTags.has(item.assetTag.replace(/\s+/g, '').toUpperCase())
            );
            if (!changed && missing.length === 0) return prev;
            return {
              ...prev,
              disposalItems: [...missing, ...normalizedExisting],
            };
          });
          try {
            window.localStorage.setItem(DISPOSAL_MOUSE_BATCH_SEED_KEY, '1');
          } catch {
            // ignore
          }
        }

        // Auto-move any Defective disposal items aged >= 3 months (90 days) to Trash / Disposed
        if (!cancelled) {
          updateDb((prev) => {
            const auto = applyAutoTrashToDisposalItems(prev.disposalItems || []);
            if (!auto.changed) return prev;
            return {
              ...prev,
              disposalItems: auto.items,
            };
          });
        }

        // One-time idempotent cross-reference update & insert for Conchu (Cattaleya Building) + Network Topology assets
        let alreadySyncedConchuTopology = false;
        try {
          alreadySyncedConchuTopology =
            window.localStorage.getItem(CONCHU_TOPOLOGY_SYNC_KEY) === '1';
        } catch {
          alreadySyncedConchuTopology = false;
        }
        if (!alreadySyncedConchuTopology && !cancelled) {
          updateDb((prev) => {
            const merged = mergeConchuAndTopologyAssets(prev.assets);
            if (!merged.changed) return prev;
            return {
              ...prev,
              assets: merged.assets,
            };
          });
          try {
            window.localStorage.setItem(CONCHU_TOPOLOGY_SYNC_KEY, '1');
          } catch {
            // ignore
          }
        }

        // One-time idempotent sync from uploaded IT ASSET INVENTORY CSV (ASSET_INVENTORY_e79f7d87)
        let alreadySyncedAssetInventory = false;
        try {
          alreadySyncedAssetInventory =
            window.localStorage.getItem(ASSET_INVENTORY_SYNC_KEY) === '1';
        } catch {
          alreadySyncedAssetInventory = false;
        }
        if (!alreadySyncedAssetInventory && !cancelled) {
          try {
            const inventoryAssets = await fetchSeedAssetInventory();
            if (!cancelled && inventoryAssets.length > 0) {
              updateDb((prev) => {
                const merged = mergeAssetInventoryRows(prev.assets, inventoryAssets);
                if (!merged.changed) return prev;
                return {
                  ...prev,
                  assets: merged.assets,
                };
              });
              try {
                window.localStorage.setItem(ASSET_INVENTORY_SYNC_KEY, '1');
              } catch {
                // ignore
              }
            }
          } catch {
            // ignore if asset CSV unavailable
          }
        }

        // One-time idempotent sync for real AnyDesk directory (removes old placeholder samples)
        let alreadySyncedAnydesk = false;
        try {
          alreadySyncedAnydesk =
            window.localStorage.getItem(ANYDESK_DIRECTORY_SYNC_KEY) === '1';
        } catch {
          alreadySyncedAnydesk = false;
        }
        if (!alreadySyncedAnydesk && !cancelled) {
          const legacyPlaceholderIds = new Set([
            '412889501',
            '793204118',
            '658912340',
            '309445812',
            '882109443',
            '519002774',
            '940118265',
          ]);
          updateDb((prev) => {
            const cleaned = prev.anydeskEntries.filter(
              (entry) => !legacyPlaceholderIds.has(entry.anydeskId.trim().toLowerCase())
            );
            const byKey = new Map<string, number>();
            cleaned.forEach((entry, idx) =>
              byKey.set(entry.anydeskId.trim().toLowerCase(), idx)
            );
            const nextEntries = [...cleaned];
            for (const incoming of DEFAULT_ANYDESK_ENTRIES) {
              const key = incoming.anydeskId.trim().toLowerCase();
              const existingIdx = byKey.get(key);
              if (existingIdx === undefined) {
                byKey.set(key, nextEntries.length);
                nextEntries.push(incoming);
              }
            }
            const kioskIds = new Set([
              '1964929791',
              '1269461266',
              '1418031561',
              '1202392938',
            ]);
            const kioskEntries: AnyDeskEntry[] = [];
            const otherEntries: AnyDeskEntry[] = [];
            for (const entry of nextEntries) {
              if (kioskIds.has(entry.anydeskId.trim().toLowerCase())) {
                kioskEntries.push({
                  ...entry,
                  categoryStatus: 'Favorite',
                  isFavorite: true,
                });
              } else {
                otherEntries.push(entry);
              }
            }
            kioskEntries.sort((a, b) =>
              a.serverOrPcName.localeCompare(b.serverOrPcName, undefined, {
                numeric: true,
                sensitivity: 'base',
              })
            );
            return {
              ...prev,
              anydeskEntries: [...kioskEntries, ...otherEntries],
            };
          });
          try {
            window.localStorage.setItem(ANYDESK_DIRECTORY_SYNC_KEY, '1');
          } catch {
            // ignore
          }
        }

        // Resolve actual product photos (or explicit 'N/A') for any assets missing photoUrl
        if (!cancelled) {
          const initialAssets = Array.isArray(loaded.assets) ? loaded.assets : [];
          const { changed: needsLocalPhotoHydration } =
            applyDefaultPhotoMatchesToAssets(initialAssets);

          if (needsLocalPhotoHydration) {
            updateDb((prev) => {
              const applied = applyDefaultPhotoMatchesToAssets(prev.assets);
              if (!applied.changed) return prev;
              return {
                ...prev,
                assets: applied.assets,
              };
            });
          }

          let alreadyHydratedRemotePhotos = false;
          try {
            alreadyHydratedRemotePhotos =
              window.localStorage.getItem(ASSET_PHOTO_HYDRATE_KEY) === '1';
          } catch {
            alreadyHydratedRemotePhotos = false;
          }

          if (!alreadyHydratedRemotePhotos) {
            const hydratedLocal = applyDefaultPhotoMatchesToAssets(initialAssets).assets;
            const unresolvedWithDetails = hydratedLocal.filter(
              (a) =>
                (!a.photoUrl || a.photoUrl === 'N/A') &&
                Boolean(a.brand?.trim()) &&
                Boolean(a.model?.trim())
            );

            if (unresolvedWithDetails.length > 0) {
              try {
                const { data: sessionData } = await getSupabaseClient().auth.getSession();
                const accessToken = sessionData.session?.access_token;
                if (accessToken) {
                  const results = await resolveAssetPhotosViaApi(unresolvedWithDetails, accessToken);
                  if (results) {
                    const updatesById = new Map<string, string>();
                    for (const item of results) {
                      if (item.id && item.matched && item.photoUrl && item.photoUrl !== 'N/A') {
                        updatesById.set(item.id, item.photoUrl);
                      }
                    }
                    if (!cancelled && updatesById.size > 0) {
                      updateDb((prev) => ({
                        ...prev,
                        assets: prev.assets.map((asset) => {
                          const found = updatesById.get(asset.id);
                          return found ? { ...asset, photoUrl: found } : asset;
                        }),
                      }));
                    }
                  }
                }
              } catch {
                // Local matcher + explicit N/A already applied; remote lookup is optional
              }
            }

            try {
              window.localStorage.setItem(ASSET_PHOTO_HYDRATE_KEY, '1');
            } catch {
              // ignore
            }
          }
        }

        // One-time idempotent smart categorization pass across all existing assets
        let alreadyCategorized = false;
        try {
          alreadyCategorized =
            window.localStorage.getItem(ASSET_SMART_CATEGORY_KEY) === '1';
        } catch {
          alreadyCategorized = false;
        }
        if (!alreadyCategorized && !cancelled) {
          updateDb((prev) => {
            let changed = false;
            const nextAssets = prev.assets.map((asset) => {
              const nextCat = classifyAssetCategory(asset).category;
              if (nextCat === asset.category) return asset;
              changed = true;
              return { ...asset, category: nextCat };
            });
            if (!changed) return prev;
            return { ...prev, assets: nextAssets };
          });
          try {
            window.localStorage.setItem(ASSET_SMART_CATEGORY_KEY, '1');
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authUser, publicPortalRoute]);

  // Listen for live Ruijie voucher registrations + visibility/polling fallback so Used status auto-updates reliably
  useEffect(() => {
    if (!authUser || publicPortalRoute) return;
    let disposed = false;

    const syncVouchers = async () => {
      try {
        const remoteSubs = await fetchRemoteVoucherSubmissions();
        const allSubs = mergeVoucherSubmissionLists(
          remoteSubs,
          readLocalVoucherSubmissions()
        );
        if (disposed || allSubs.length === 0) return;
        setVoucherSubmissions((prev) => mergeVoucherSubmissionLists(allSubs, prev));
        updateDb((prev) => {
          const applied = applyVoucherSubmissions(prev.wifiVouchers, allSubs);
          if (!applied.changed) return prev;
          return {
            ...prev,
            wifiVouchers: applied.vouchers,
          };
        });
      } catch {
        // ignore transient errors
      }
    };

    const unsub = subscribeVoucherSubmissions((submission) => {
      setVoucherSubmissions((prev) => mergeVoucherSubmissionLists([submission], prev));
      updateDb((prev) => {
        const applied = applyVoucherSubmissions(prev.wifiVouchers, [submission]);
        if (!applied.changed) return prev;
        return {
          ...prev,
          wifiVouchers: applied.vouchers,
        };
      });
    });

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncVouchers();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncVouchers();
      }
    }, 25_000);

    return () => {
      disposed = true;
      unsub();
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(pollTimer);
    };
  }, [authUser, publicPortalRoute]);

  // Listen for live Staff Ticket submissions (no-login portal) + visibility/polling fallback
  useEffect(() => {
    if (!authUser || publicPortalRoute) return;
    let disposed = false;

    const syncTicketSubmissions = async () => {
      try {
        const remoteTicketSubs = await fetchRemoteStaffTicketSubmissions();
        const localTicketSubs = readLocalStaffTicketSubmissions();
        const subMap = new Map([...remoteTicketSubs, ...localTicketSubs].map((s) => [s.id, s]));
        const allTicketSubs = Array.from(subMap.values());
        if (disposed || allTicketSubs.length === 0) return;
        updateDb((prev) => {
          const merged = mergeStaffTicketSubmissionsIntoHelpdesk(
            prev.helpdeskTickets,
            allTicketSubs
          );
          if (merged.addedCount === 0) return prev;
          return {
            ...prev,
            helpdeskTickets: merged.tickets,
          };
        });
      } catch {
        // ignore transient errors
      }
    };

    const unsub = subscribeStaffTicketSubmissions((submission) => {
      updateDb((prev) => {
        const merged = mergeStaffTicketSubmissionsIntoHelpdesk(
          prev.helpdeskTickets,
          [submission]
        );
        if (merged.addedCount === 0) return prev;
        return {
          ...prev,
          helpdeskTickets: merged.tickets,
        };
      });
    });

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncTicketSubmissions();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncTicketSubmissions();
      }
    }, 25_000);

    return () => {
      disposed = true;
      unsub();
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(pollTimer);
    };
  }, [authUser, publicPortalRoute]);

  // Live cross-tab & cross-device CMMS state sync (Realtime broadcast, postgres_changes, focus & polling)
  useEffect(() => {
    if (!authUser || publicPortalRoute) return;
    return subscribeCmmsStateSync((freshDb) => {
      remoteLoadedDbRef.current = freshDb;
      dbItNotesRef.current = freshDb.itNotes ?? [];
      setDb(freshDb);
      if (freshDb.itNotes && freshDb.itNotes.length > 0) {
        setItNotes((prev) =>
          mergeItNoteLists(prev, freshDb.itNotes ?? [], deletedNoteIdsRef.current)
        );
      }
    });
  }, [authUser, publicPortalRoute]);

  useEffect(() => {
    const onOpenAutoSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        moduleTarget?: GoogleSheetTargetModule;
        link?: GoogleSheetLink | null;
      }>).detail;
      setAutoSyncDefaultTarget(detail?.moduleTarget || 'dashboard');
      setAutoSyncInitialLink(detail?.link || null);
      setAutoSyncModalOpen(true);
    };
    window.addEventListener(OPEN_SHEETS_AUTOSYNC_EVENT, onOpenAutoSync);
    return () => window.removeEventListener(OPEN_SHEETS_AUTOSYNC_EVENT, onOpenAutoSync);
  }, []);

  useEffect(() => {
    if (!authUser || publicPortalRoute || !isLoaded) return;
    const autoLinks = (db.googleSheetLinks || []).filter((l) => Boolean(l.autoSyncEnabled));
    if (autoLinks.length === 0) return;

    let cancelled = false;
    let running = false;

    const runAutoPull = async () => {
      if (cancelled || running || document.visibilityState === 'hidden') return;
      running = true;
      let anyMutated = false;
      const syncUpdates = new Map<string, { lastSyncedAt: string; lastSyncSummary: string }>();
      try {
        for (const link of autoLinks) {
          if (cancelled) break;
          try {
            const res = await pullGoogleSheetNow({
              sheetUrl: link.url,
              csvUrl: link.csvUrl,
              moduleTarget: link.moduleTarget === 'dashboard' ? undefined : link.moduleTarget,
            });
            if (res.processed > 0) {
              anyMutated = true;
              syncUpdates.set(link.id, {
                lastSyncedAt: res.syncedAt,
                lastSyncSummary: res.summary,
              });
            } else if (!link.lastSyncedAt) {
              syncUpdates.set(link.id, {
                lastSyncedAt: res.syncedAt,
                lastSyncSummary: res.summary,
              });
            }
          } catch {
            // Skip transient sheet pull errors during background auto-poll
          }
        }
        if (anyMutated && !cancelled) {
          await refreshWorkspaceAfterAgentMutation();
        }
        if (syncUpdates.size > 0 && !cancelled) {
          updateDb((prev) => ({
            ...prev,
            googleSheetLinks: (prev.googleSheetLinks || []).map((l) => {
              const upd = syncUpdates.get(l.id);
              return upd
                ? { ...l, lastSyncedAt: upd.lastSyncedAt, lastSyncSummary: upd.lastSyncSummary }
                : l;
            }),
          }));
        }
      } finally {
        running = false;
      }
    };

    const initialTimer = window.setTimeout(runAutoPull, 1_500);
    const timer = window.setInterval(runAutoPull, 120_000);
    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, [authUser, publicPortalRoute, isLoaded, JSON.stringify((db.googleSheetLinks || []).filter((l) => l.autoSyncEnabled).map((l) => `${l.id}:${l.url}:${l.csvUrl || ''}`))]);

  // Load recent unacknowledged deltas & monitor_state on mount + subscribe to INSERT/UPDATE Realtime
  useEffect(() => {
    if (!authUser || publicPortalRoute) {
      setCmmsDeltas([]);
      setMonitorState(null);
      setSelectedDeltaStationId(null);
      seenPopupDeltaIdsRef.current.clear();
      return;
    }

    let cancelled = false;

    const markUnseenAndAutoOpen = (items: CmmsDelta[]) => {
      let hasNewUnacknowledged = false;
      for (const item of items) {
        if (item.status === 'unacknowledged' && !seenPopupDeltaIdsRef.current.has(item.id)) {
          seenPopupDeltaIdsRef.current.add(item.id);
          hasNewUnacknowledged = true;
        }
      }
      if (hasNewUnacknowledged) {
        setDeltaModalOpen(true);
      }
    };

    fetchRecentDeltas(100)
      .then((initial) => {
        if (cancelled) return;
        setCmmsDeltas((prev) => mergeCmmsDeltaLists(prev, initial));
        markUnseenAndAutoOpen(initial);
      })
      .catch(() => undefined);

    fetchMonitorState()
      .then((state) => {
        if (!cancelled && state) {
          setMonitorState(state);
        }
      })
      .catch(() => undefined);

    const unsubscribeDeltas = subscribeCmmsDeltas({
      onInsert: (delta) => {
        if (cancelled) return;
        setCmmsDeltas((prev) => mergeCmmsDeltaLists(prev, [delta]));
        markUnseenAndAutoOpen([delta]);
      },
      onUpdate: (delta) => {
        if (cancelled) return;
        setCmmsDeltas((prev) => mergeCmmsDeltaLists(prev, [delta]));
      },
    });

    const unsubscribeMonitor = subscribeMonitorState((nextState) => {
      if (!cancelled) {
        setMonitorState(nextState);
      }
    });

    return () => {
      cancelled = true;
      unsubscribeDeltas();
      unsubscribeMonitor();
    };
  }, [authUser, publicPortalRoute]);

  const unacknowledgedDeltaCount = useMemo(
    () => cmmsDeltas.filter((d) => d.status === 'unacknowledged').length,
    [cmmsDeltas]
  );

  const handleTriggerDeltaSync = async () => {
    setDeltaSyncing(true);
    setDeltaSyncNotice(null);
    setDeltaSyncError(null);
    try {
      let result;
      try {
        result = await triggerMonitorSync();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
        if (msg.includes('401') || msg.includes('unauthorized') || msg.includes('jwt')) {
          const { data } = await getSupabaseClient().auth.refreshSession();
          if (data.session?.access_token) {
            result = await triggerMonitorSync();
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }
      if (result.upserted > 0 || !result.skippedGemini) {
        setDeltaSyncNotice(
          result.message ||
            `Detected ${result.deltasFound} change(s) and updated ${result.upserted} delta alert(s).`
        );
        const refreshed = await fetchRecentDeltas(100);
        setCmmsDeltas((prev) => mergeCmmsDeltaLists(prev, refreshed));
      } else {
        setDeltaSyncNotice(
          result.message || 'No new or updated CMMS records since last check.'
        );
      }
      const nextState = await fetchMonitorState();
      if (nextState) {
        setMonitorState(nextState);
      }
    } catch (err) {
      setDeltaSyncError(
        err instanceof Error ? err.message : 'Unable to run Delta Monitor sync.'
      );
    } finally {
      setDeltaSyncing(false);
    }
  };

  const handleUpdateDeltaStatus = async (id: string, status: DeltaStatus) => {
    setDeltaUpdatingIds((prev) => [...prev, id]);
    setDeltaSyncError(null);
    try {
      const updated = await updateDeltaStatus(
        id,
        status,
        authUser?.displayName || 'IT Operator'
      );
      if (updated) {
        setCmmsDeltas((prev) => mergeCmmsDeltaLists(prev, [updated]));
      }
    } catch (err) {
      setDeltaSyncError(
        err instanceof Error ? err.message : 'Failed to update alert status.'
      );
    } finally {
      setDeltaUpdatingIds((prev) => prev.filter((itemId) => itemId !== id));
    }
  };

  const handleAcknowledgeAllDeltas = async (stationId?: string | null) => {
    const stationDef = stationId
      ? MONITOR_STATIONS.find((s) => s.id === stationId) || null
      : null;
    const allowedTables = stationDef ? new Set(stationDef.sourceTables) : null;

    const targetIds = cmmsDeltas
      .filter(
        (d) =>
          d.status === 'unacknowledged' &&
          (!allowedTables || allowedTables.has(d.sourceTable))
      )
      .map((d) => d.id);
    if (targetIds.length === 0) return;

    setDeltaUpdatingIds((prev) => Array.from(new Set([...prev, ...targetIds])));
    setDeltaSyncError(null);
    const operatorName = authUser?.displayName || 'IT Operator';
    try {
      await acknowledgeManyDeltas(targetIds, 'acknowledged', operatorName);
      const nowIso = new Date().toISOString();
      setCmmsDeltas((prev) =>
        prev.map((item) =>
          targetIds.includes(item.id)
            ? {
                ...item,
                status: 'acknowledged',
                acknowledgedBy: operatorName,
                acknowledgedAt: nowIso,
                updatedAt: nowIso,
              }
            : item
        )
      );
    } catch (err) {
      setDeltaSyncError(
        err instanceof Error ? err.message : 'Failed to acknowledge alerts.'
      );
    } finally {
      setDeltaUpdatingIds((prev) => prev.filter((id) => !targetIds.includes(id)));
    }
  };

  // Initial Team Chat/Notes load + Supabase Realtime subscription & Presence when signed in
  useEffect(() => {
    if (!authUser || publicPortalRoute) {
      teamSocket.disconnect();
      setOnlineUsers([]);
      return;
    }

    setOnlineUsers([
      {
        clientId: clientIdRef.current,
        userName: authUser.displayName,
        role: authUser.role || 'IT Support',
      },
    ]);

    const unsubEvents = teamSocket.onEvent((event) => {
      if (event.type === 'team:init') {
        setTeamMessages(event.messages);
        setItNotes((prev) =>
          mergeItNoteLists(
            mergeItNoteLists(prev, event.notes, deletedNoteIdsRef.current),
            dbItNotesRef.current,
            deletedNoteIdsRef.current
          )
        );
        if (event.onlineUsers) {
          setOnlineUsers(event.onlineUsers);
        }
      } else if (event.type === 'presence:update') {
        setOnlineUsers(event.onlineUsers);
      } else if (event.type === 'chat:created') {
        setTeamMessages((prev) => mergeChatMessage(prev, event.message));
        if (
          activeModuleRef.current !== 'team' &&
          event.message.sender.toLowerCase() !==
            operatorNameRef.current.trim().toLowerCase()
        ) {
          setUnreadChatCount((c) => c + 1);
        }
      } else if (event.type === 'chat:deleted') {
        setTeamMessages((prev) => prev.filter((m) => m.id !== event.id));
      } else if (event.type === 'note:upserted') {
        deletedNoteIdsRef.current.delete(event.note.id);
        setItNotes((prev) => mergeItNote(prev, event.note));
      } else if (event.type === 'note:deleted') {
        deletedNoteIdsRef.current.add(event.id);
        setItNotes((prev) => prev.filter((n) => n.id !== event.id));
      }
    });

    teamSocket.connect({
      clientId: clientIdRef.current,
      userName: authUser.displayName,
      role: authUser.role || 'IT Support',
    });

    return () => {
      unsubEvents();
      teamSocket.disconnect();
    };
  }, [authUser]);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  // Close global search dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchWrapperRef.current &&
        !searchWrapperRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const updateDb = (updater: (prev: CmmsDatabase) => CmmsDatabase) => {
    shouldPersistDbRef.current = true;
    setDb((prev) => updater(prev));
  };

  useEffect(() => {
    if (!isLoaded || !shouldPersistDbRef.current) return;
    if (remoteLoadedDbRef.current === db) {
      shouldPersistDbRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      shouldPersistDbRef.current = false;
      storageAdapter.save(db).catch((err) => {
        console.warn('CMMS update persistence deferred:', err);
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [db, isLoaded]);

  // Global live search across all modules
  const globalResults = useMemo<GlobalSearchResult[]>(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return [];
    const results: GlobalSearchResult[] = [];

    for (const a of db.assets) {
      if (
        a.equipmentName.toLowerCase().includes(q) ||
        a.assetCode.toLowerCase().includes(q) ||
        a.serialNumber.toLowerCase().includes(q) ||
        a.assignedTo.toLowerCase().includes(q) ||
        a.branchLocation.toLowerCase().includes(q)
      ) {
        results.push({
          id: a.id,
          module: 'assets',
          title: a.equipmentName,
          subtitle: `Asset · ${a.branchLocation} · ${a.assignedTo || 'Unassigned'}`,
          code: a.assetCode,
        });
      }
    }

    for (const ad of db.anydeskEntries) {
      if (
        ad.anydeskId.toLowerCase().includes(q) ||
        ad.serverOrPcName.toLowerCase().includes(q) ||
        ad.branchDescription.toLowerCase().includes(q)
      ) {
        results.push({
          id: ad.id,
          module: 'comms',
          subTab: 'anydesk',
          title: ad.serverOrPcName,
          subtitle: `AnyDesk · ${ad.branchDescription}`,
          code: ad.anydeskId,
        });
      }
    }

    for (const rad of db.radioEntries) {
      if (
        rad.callsign.toLowerCase().includes(q) ||
        rad.departmentRole.toLowerCase().includes(q) ||
        rad.personnelOrUnit.toLowerCase().includes(q)
      ) {
        results.push({
          id: rad.id,
          module: 'comms',
          subTab: 'radio',
          title: `${rad.callsign} — ${rad.departmentRole}`,
          subtitle: rad.personnelOrUnit,
          code: rad.channelNo,
        });
      }
    }

    for (const v of db.wifiVouchers) {
      if (
        v.voucherCode.toLowerCase().includes(q) ||
        v.employeeName.toLowerCase().includes(q) ||
        v.employeeNumber.toLowerCase().includes(q)
      ) {
        results.push({
          id: v.id,
          module: 'comms',
          subTab: 'wifi',
          title: v.employeeName
            ? `Voucher ${v.voucherCode} (${v.employeeName})`
            : `Available Voucher ${v.voucherCode}`,
          subtitle: `${v.deviceType} · ${v.status}`,
          code: v.employeeNumber || v.status,
        });
      }
    }

    for (const p of db.spareParts) {
      if (p.item.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)) {
        results.push({
          id: p.id,
          module: 'parts',
          title: p.item,
          subtitle: `Spare Part · Stock Left: ${p.stockLeft}`,
          code: p.type,
        });
      }
    }

    for (const note of itNotes) {
      if (
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.branchLocation.toLowerCase().includes(q) ||
        (note.assetCode && note.assetCode.toLowerCase().includes(q))
      ) {
        results.push({
          id: note.id,
          module: 'team',
          title: note.title,
          subtitle: `IT Note · ${note.category} · ${note.branchLocation}`,
          code: note.assetCode || note.author,
        });
      }
    }

    for (const rep of db.helpdeskReports || []) {
      const yearTotal = rep.months.reduce(
        (sum, m) => sum + m.doneResolved + m.pending + m.onGoing,
        0
      );
      const matchedPersonnel = rep.personnels.find((p) =>
        p.name.toLowerCase().includes(q)
      );
      if (
        String(rep.year).includes(q) ||
        'helpdesk'.includes(q) ||
        matchedPersonnel
      ) {
        results.push({
          id: `hd-${rep.year}`,
          module: 'helpdesk',
          title: `${rep.year} IT Helpdesk Report`,
          subtitle: matchedPersonnel
            ? `${matchedPersonnel.name}: ${matchedPersonnel.count} tickets · Annual Total: ${yearTotal}`
            : `Annual Tickets: ${yearTotal} · Personnels: ${rep.personnels.length}`,
          code: String(rep.year),
        });
      }
    }

    for (const sheet of db.googleSheetLinks || []) {
      if (
        sheet.label.toLowerCase().includes(q) ||
        (sheet.description || '').toLowerCase().includes(q) ||
        'google sheet'.includes(q) ||
        'spreadsheet'.includes(q)
      ) {
        results.push({
          id: sheet.id,
          module: sheet.moduleTarget,
          title: sheet.label,
          subtitle: `Google Sheet · ${sheet.description || 'Live spreadsheet source'}`,
          code: 'SHEET',
        });
      }
    }

    for (const bundle of db.assetBundles || []) {
      const itemsText = [
        ...bundle.registryAssets.map((r) => `${r.assetCode} ${r.equipmentName}`),
        ...bundle.accessories.map((a) => a.name),
      ].join(' ');
      if (
        bundle.bundleCode.toLowerCase().includes(q) ||
        bundle.bundleName.toLowerCase().includes(q) ||
        bundle.assigneeName.toLowerCase().includes(q) ||
        bundle.branchLocation.toLowerCase().includes(q) ||
        itemsText.toLowerCase().includes(q)
      ) {
        results.push({
          id: bundle.id,
          module: 'assets',
          subTab: 'bundles',
          title: `${bundle.bundleCode} — ${bundle.assigneeName}`,
          subtitle: `Computer Set · ${bundle.branchLocation} · ${bundle.bundleName}`,
          code: bundle.bundleCode,
        });
      }
    }

    for (const t of db.helpdeskTickets || []) {
      if (
        String(t.ticketNo) === q ||
        t.description.toLowerCase().includes(q) ||
        t.solution.toLowerCase().includes(q) ||
        t.notedBy.toLowerCase().includes(q) ||
        t.attendedBy.toLowerCase().includes(q) ||
        t.branchLocation.toLowerCase().includes(q)
      ) {
        results.push({
          id: t.id,
          module: 'helpdesk',
          title: `Ticket #${t.ticketNo}: ${t.description}`,
          subtitle: `${t.branchLocation} · ${t.notedBy || 'Staff'} → ${t.attendedBy || 'IT'}`,
          code: t.date,
        });
      }
    }

    return results.slice(0, 10);
  }, [globalQuery, db, itNotes]);

  const handleNavigate = (module: ActiveModule, subTab?: string) => {
    setActiveModule(module);
    if (module === 'comms' && subTab) {
      setCommsSubTab(subTab as CommsSubTab);
    }
    if (module === 'assets' && subTab) {
      setAssetViewMode(subTab as 'inventory' | 'schedule' | 'bundles');
    }
    try {
      const url = new URL(window.location.href);
      if (module === 'ai-office') {
        url.searchParams.delete('page');
      } else {
        url.searchParams.set('page', module);
      }
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore history errors
    }
    setMobileMenuOpen(false);
  };

  // Upsert helpers
  const upsertById = <T extends { id: string }>(list: T[], item: T): T[] => {
    const exists = list.some((x) => x.id === item.id);
    return exists ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];
  };

  const handleSaveAsset = (asset: Asset) => {
    const resolvedAsset: Asset = {
      ...asset,
      photoUrl:
        asset.photoUrl && asset.photoUrl.trim()
          ? asset.photoUrl.trim()
          : matchHardwarePhotoLocally(asset).photoUrl,
    };
    updateDb((prev) => ({
      ...prev,
      assets: upsertById(prev.assets, resolvedAsset),
    }));
  };

  const handleBatchUpdateAssetPhotos = (updates: Record<string, string>) => {
    updateDb((prev) => {
      let changed = false;
      const nextAssets = prev.assets.map((asset) => {
        const nextUrl = updates[asset.id];
        if (typeof nextUrl !== 'string') return asset;
        if ((asset.photoUrl || '') === nextUrl) return asset;
        changed = true;
        return { ...asset, photoUrl: nextUrl };
      });
      if (!changed) return prev;
      return {
        ...prev,
        assets: nextAssets,
      };
    });
  };

  const handleBatchUpdateAssetCategories = (updates: Record<string, AssetCategory>) => {
    updateDb((prev) => {
      let changed = false;
      const nextAssets = prev.assets.map((asset) => {
        const nextCat = updates[asset.id];
        if (!nextCat || asset.category === nextCat) return asset;
        changed = true;
        return { ...asset, category: nextCat };
      });
      if (!changed) return prev;
      return {
        ...prev,
        assets: nextAssets,
      };
    });
  };

  const handleBatchUpdateAssets = (
    assetIds: string[],
    patch: Partial<Pick<Asset, 'category' | 'condition' | 'operationalStatus' | 'assignedTo'>>
  ) => {
    if (assetIds.length === 0 || Object.keys(patch).length === 0) return;
    const idSet = new Set(assetIds);
    updateDb((prev) => {
      let changed = false;
      const nextAssets = prev.assets.map((asset) => {
        if (!idSet.has(asset.id)) return asset;
        changed = true;
        return {
          ...asset,
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.condition !== undefined ? { condition: patch.condition } : {}),
          ...(patch.operationalStatus !== undefined
            ? { operationalStatus: patch.operationalStatus }
            : {}),
          ...(patch.assignedTo !== undefined ? { assignedTo: patch.assignedTo } : {}),
        };
      });
      if (!changed) return prev;
      return {
        ...prev,
        assets: nextAssets,
      };
    });
  };

  const handleBatchTransferAssets = (
    assetIds: string[],
    payload: {
      toBranch: string;
      assignedTo?: string;
      department?: string;
      notes?: string;
      signatureDataUrl?: string;
    }
  ) => {
    if (assetIds.length === 0 || !payload.toBranch.trim()) return;
    const idSet = new Set(assetIds);
    const nowIso = new Date().toISOString();
    const operatorLabel = authUser?.displayName || 'IT Operator';
    updateDb((prev) => {
      let changed = false;
      const nextAssets = prev.assets.map((asset) => {
        if (!idSet.has(asset.id)) return asset;
        changed = true;
        const nextAssignee =
          payload.assignedTo !== undefined && payload.assignedTo.trim()
            ? payload.assignedTo.trim()
            : asset.assignedTo;
        const event: CustodyEvent = {
          id: generateUid('cst'),
          action: 'transfer',
          assignedTo: nextAssignee || 'Branch Stock',
          department: payload.department?.trim() || '',
          notes: payload.notes?.trim() || undefined,
          signatureDataUrl: payload.signatureDataUrl,
          operatorName: operatorLabel,
          timestamp: nowIso,
          fromBranch: asset.branchLocation,
          toBranch: payload.toBranch.trim(),
        };
        return {
          ...asset,
          branchLocation: payload.toBranch.trim(),
          ...(payload.assignedTo !== undefined && payload.assignedTo.trim()
            ? { assignedTo: payload.assignedTo.trim() }
            : {}),
          custodyHistory: [...(asset.custodyHistory || []), event],
        };
      });
      if (!changed) return prev;
      return {
        ...prev,
        assets: nextAssets,
      };
    });
  };

  const handleDeleteAsset = (assetId: string) => {
    updateDb((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== assetId),
    }));
  };

  const handleBulkImportAssetsAndPm = (
    newAssets: Asset[],
    newTasks: MaintenanceTask[]
  ) => {
    updateDb((prev) => {
      let nextAssets = [...prev.assets];
      for (const item of newAssets) {
        const resolvedItem: Asset = {
          ...item,
          photoUrl:
            item.photoUrl && item.photoUrl.trim()
              ? item.photoUrl.trim()
              : matchHardwarePhotoLocally(item).photoUrl,
        };
        nextAssets = upsertById(nextAssets, resolvedItem);
      }
      const nextTasks =
        newTasks.length > 0
          ? [...newTasks, ...prev.maintenanceTasks]
          : prev.maintenanceTasks;
      return {
        ...prev,
        assets: nextAssets,
        maintenanceTasks: nextTasks,
      };
    });
  };

  const handleSaveMaintenanceTask = (
    task: MaintenanceTask,
    updateParentAsset: boolean
  ) => {
    updateDb((prev) => {
      const nextTasks = upsertById(prev.maintenanceTasks, task);
      let nextAssets = prev.assets;

      if (updateParentAsset) {
        const now = new Date();
        const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        nextAssets = prev.assets.map((asset) => {
          const matches =
            asset.id === task.assetId ||
            (task.assetCode &&
              asset.assetCode.toLowerCase() === task.assetCode.toLowerCase());
          if (!matches) return asset;
          return {
            ...asset,
            condition: task.resultCondition,
            operationalStatus: task.setAssetStatusTo,
            lastMaintenanceDate:
              task.status === 'Done'
                ? task.actualDate || localToday
                : asset.lastMaintenanceDate,
          };
        });
      }

      return {
        ...prev,
        maintenanceTasks: nextTasks,
        assets: nextAssets,
      };
    });
  };

  const handleResetMaintenance = (payload: MaintenanceResetPayload) => {
    const getTaskYear = (t: MaintenanceTask): number =>
      (Number.isFinite(Number(t.year)) && Number(t.year) > 1990 ? Number(t.year) : 0) ||
      Number((t.scheduledDate || '').slice(0, 4)) ||
      Number((t.actualDate || '').slice(0, 4)) ||
      Number((t.seqNumber || '').slice(0, 4)) ||
      2026;

    const normalizeQuarter = (q: string | undefined): MaintenanceTask['quarter'] => {
      const upper = (q || '').toUpperCase();
      if (upper === 'Q1' || upper === 'Q2' || upper === 'Q3' || upper === 'Q4') {
        return upper;
      }
      return 'Q4';
    };

    const quarterDefaultMonth = (q: MaintenanceTask['quarter']): string =>
      q === 'Q1' ? '01' : q === 'Q2' ? '04' : q === 'Q3' ? '07' : '10';

    const shiftYearInDate = (
      dateStr: string,
      targetYear: number,
      quarter: MaintenanceTask['quarter']
    ): string => {
      if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return `${targetYear}-${quarterDefaultMonth(quarter)}-15`;
      }
      const [, mm, dd] = dateStr.split('-');
      if (mm === '02' && dd === '29') {
        const isLeap =
          (targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0;
        return `${targetYear}-02-${isLeap ? '29' : '28'}`;
      }
      return `${targetYear}-${mm}-${dd}`;
    };

    const quarterLabel = (q: MaintenanceTask['quarter']): string =>
      q === 'Q1' ? '1ST' : q === 'Q2' ? '2ND' : q === 'Q3' ? '3RD' : '4TH';

    const targetYearNum = Number(payload.targetYear) || new Date().getFullYear() + 1;

    updateDb((prev) => {
      let nextTasks: MaintenanceTask[] = prev.maintenanceTasks;

      if (payload.mode === 'clear') {
        nextTasks =
          payload.sourceYear === 'ALL' || payload.sourceYear === 'FROM_ASSETS'
            ? []
            : prev.maintenanceTasks.filter(
                (t) => getTaskYear(t) !== Number(payload.sourceYear)
              );
      } else if (payload.mode === 'reset-pending') {
        nextTasks = prev.maintenanceTasks.map((t) => {
          if (
            payload.sourceYear !== 'ALL' &&
            payload.sourceYear !== 'FROM_ASSETS' &&
            getTaskYear(t) !== Number(payload.sourceYear)
          ) {
            return t;
          }
          return {
            ...t,
            year: getTaskYear(t),
            actualDate: '',
            status: 'Pending',
            remarks: '',
            checklistItems: DEFAULT_CHECKLIST.map((c) => ({
              ...c,
              checked: false,
              remarks: '',
            })),
          };
        });
      } else if (payload.mode === 'rollover') {
        let clonedForTarget: MaintenanceTask[] = [];

        if (payload.sourceYear === 'FROM_ASSETS') {
          clonedForTarget = prev.assets.map((asset, idx) => ({
            id: generateUid('pm'),
            assetId: asset.id,
            assetCode: asset.assetCode,
            equipmentName: asset.equipmentName,
            branchLocation: asset.branchLocation,
            seqNumber: `${targetYearNum}1ST-${String(idx + 1).padStart(2, '0')}`,
            formCode: 'INF-SUP-PRMC-2025 / SUP-PRMC-2022-00',
            description: `${asset.brand} ${asset.model}`.trim() || asset.equipmentName,
            incharge: asset.assignedTo || '',
            position: '',
            department: '',
            quarter: 'Q1',
            year: targetYearNum,
            technician: 'Mac',
            scheduledDate: `${targetYearNum}-01-15`,
            actualDate: '',
            status: 'Pending',
            checklistItems: DEFAULT_CHECKLIST.map((c) => ({
              ...c,
              checked: false,
              remarks: '',
            })),
            remarks: '',
            resultCondition: asset.condition,
            setAssetStatusTo: asset.operationalStatus,
          }));
        } else {
          let sourcePool: MaintenanceTask[];
          if (payload.sourceYear === 'ALL') {
            const years = prev.maintenanceTasks.map(getTaskYear);
            const latestYear = years.length > 0 ? Math.max(...years) : new Date().getFullYear();
            sourcePool = prev.maintenanceTasks.filter((t) => getTaskYear(t) === latestYear);
          } else {
            sourcePool = prev.maintenanceTasks.filter(
              (t) => getTaskYear(t) === Number(payload.sourceYear)
            );
          }

          clonedForTarget = sourcePool.map((t, idx) => {
            const q = normalizeQuarter(t.quarter);
            return {
              ...t,
              id: generateUid('pm'),
              quarter: q,
              year: targetYearNum,
              seqNumber: `${targetYearNum}${quarterLabel(q)}-${String(idx + 1).padStart(2, '0')}`,
              scheduledDate: shiftYearInDate(
                t.scheduledDate || t.actualDate,
                targetYearNum,
                q
              ),
              actualDate: '',
              status: 'Pending',
              remarks: '',
              checklistItems: DEFAULT_CHECKLIST.map((c) => ({
                ...c,
                checked: false,
                remarks: '',
              })),
            };
          });
        }

        if (clonedForTarget.length === 0) {
          return prev;
        }

        if (payload.keepHistory) {
          const retained = prev.maintenanceTasks.filter(
            (t) => getTaskYear(t) !== targetYearNum
          );
          nextTasks = [...clonedForTarget, ...retained];
        } else {
          nextTasks = clonedForTarget;
        }
      }

      const nextAssets = payload.resetAssetLastPmDate
        ? prev.assets.map((a) => ({ ...a, lastMaintenanceDate: '' }))
        : prev.assets;

      return {
        ...prev,
        maintenanceTasks: nextTasks,
        assets: nextAssets,
      };
    });
  };

  const handleOpenAddSheetLink = (
    defaultTarget: GoogleSheetTargetModule = 'dashboard'
  ) => {
    setEditingSheetLink(null);
    setSheetDefaultTarget(defaultTarget);
    setSheetModalOpen(true);
  };

  const handleOpenEditSheetLink = (link: GoogleSheetLink) => {
    setEditingSheetLink(link);
    setSheetDefaultTarget(link.moduleTarget);
    setSheetModalOpen(true);
  };

  const handleSaveSheetLink = (link: GoogleSheetLink) => {
    updateDb((prev) => ({
      ...prev,
      googleSheetLinks: upsertById(prev.googleSheetLinks || [], link),
    }));
  };

  const handleDeleteSheetLink = (id: string) => {
    updateDb((prev) => ({
      ...prev,
      googleSheetLinks: (prev.googleSheetLinks || []).filter((l) => l.id !== id),
    }));
  };

  const handleRestoreDefaultSheets = () => {
    updateDb((prev) => {
      const existing = prev.googleSheetLinks || [];
      const defaultIds = new Set(DEFAULT_GOOGLE_SHEET_LINKS.map((d) => d.id));
      const customOnly = existing.filter((l) => !defaultIds.has(l.id));
      return {
        ...prev,
        googleSheetLinks: [
          ...structuredClone(DEFAULT_GOOGLE_SHEET_LINKS),
          ...customOnly,
        ],
      };
    });
  };

  const handleSaveBundle = (bundle: AssetBundle) => {
    updateDb((prev) => ({
      ...prev,
      assetBundles: upsertById(prev.assetBundles || [], bundle),
    }));
  };

  const handleDeleteBundle = (bundleId: string) => {
    updateDb((prev) => ({
      ...prev,
      assetBundles: (prev.assetBundles || []).filter((b) => b.id !== bundleId),
    }));
  };

  const handleCheckoutAsset = (asset: Asset, submission: CheckoutSubmission) => {
    const isCheckout = submission.action === 'checkout';
    updateDb((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => {
        if (a.id !== asset.id) return a;
        const nextHistory = [...(a.custodyHistory || []), submission.event];
        return {
          ...a,
          custodyStatus: isCheckout ? 'checked_out' : 'available',
          checkedOutTo: isCheckout ? submission.assignedTo : undefined,
          checkedOutDepartment: isCheckout ? submission.department : undefined,
          checkedOutAt: isCheckout ? submission.event.timestamp : undefined,
          expectedReturnDate: isCheckout ? submission.expectedReturnDate || undefined : undefined,
          checkoutNotes: isCheckout ? submission.notes || undefined : undefined,
          checkoutSignature: isCheckout ? submission.signatureDataUrl : undefined,
          assignedTo: isCheckout ? submission.assignedTo : a.assignedTo,
          custodyHistory: nextHistory,
        };
      }),
    }));
  };

  const handleCheckoutBundle = (bundle: AssetBundle, submission: CheckoutSubmission) => {
    const isCheckout = submission.action === 'checkout';
    const linkedIds = new Set((bundle.registryAssets || []).map((r) => r.assetId));
    const linkedCodes = new Set(
      (bundle.registryAssets || []).map((r) => (r.assetCode || '').toLowerCase()).filter(Boolean)
    );
    updateDb((prev) => ({
      ...prev,
      assetBundles: (prev.assetBundles || []).map((b) => {
        if (b.id !== bundle.id) return b;
        return {
          ...b,
          assigneeName: isCheckout ? submission.assignedTo : b.assigneeName,
          department: isCheckout && submission.department ? submission.department : b.department,
          custodyStatus: isCheckout ? 'checked_out' : 'available',
          checkedOutAt: isCheckout ? submission.event.timestamp : undefined,
          expectedReturnDate: isCheckout ? submission.expectedReturnDate || undefined : undefined,
          checkoutNotes: isCheckout ? submission.notes || undefined : undefined,
          checkoutSignature: isCheckout ? submission.signatureDataUrl : undefined,
          custodyHistory: [...(b.custodyHistory || []), submission.event],
          updatedAt: submission.event.timestamp,
        };
      }),
      assets: prev.assets.map((a) => {
        const matches =
          linkedIds.has(a.id) ||
          (a.assetCode && linkedCodes.has(a.assetCode.toLowerCase()));
        if (!matches) return a;
        const itemEvent = {
          ...submission.event,
          id: `${submission.event.id}-${a.id}`,
          bundleCode: bundle.bundleCode,
        };
        return {
          ...a,
          custodyStatus: isCheckout ? 'checked_out' : 'available',
          checkedOutTo: isCheckout ? submission.assignedTo : undefined,
          checkedOutDepartment: isCheckout ? submission.department : undefined,
          checkedOutAt: isCheckout ? submission.event.timestamp : undefined,
          expectedReturnDate: isCheckout ? submission.expectedReturnDate || undefined : undefined,
          checkoutNotes: isCheckout ? submission.notes || undefined : undefined,
          checkoutSignature: isCheckout ? submission.signatureDataUrl : undefined,
          assignedTo: isCheckout ? submission.assignedTo : a.assignedTo,
          custodyHistory: [...(a.custodyHistory || []), itemEvent],
        };
      }),
    }));
  };

  const handleSaveAuditSession = (session: AuditSession) => {
    updateDb((prev) => ({
      ...prev,
      auditSessions: upsertById(prev.auditSessions || [], session),
    }));
  };

  const handleSaveLicense = (item: SoftwareLicense) => {
    updateDb((prev) => ({
      ...prev,
      softwareLicenses: upsertById(prev.softwareLicenses || [], item),
    }));
  };

  const handleDeleteLicense = (id: string) => {
    updateDb((prev) => ({
      ...prev,
      softwareLicenses: (prev.softwareLicenses || []).filter((l) => l.id !== id),
    }));
  };

  const handleSaveConsumable = (item: ConsumableItem) => {
    updateDb((prev) => ({
      ...prev,
      consumables: upsertById(prev.consumables || [], item),
    }));
  };

  const handleDeleteConsumable = (id: string) => {
    updateDb((prev) => ({
      ...prev,
      consumables: (prev.consumables || []).filter((c) => c.id !== id),
    }));
  };

  const handleCloseScannedView = () => {
    setPreviewBundle(null);
    setScannedRoute({ active: false, bundle: null });
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('bundle')) {
        url.searchParams.delete('bundle');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // ignore history errors
    }
  };

  const handleSignOut = () => {
    clearAuthSession();
    setAuthUser(null);
    setMobileMenuOpen(false);
    setBackupModalOpen(false);
    setSheetModalOpen(false);
  };

  if (voucherFormRoute) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-stone-50 dark:bg-stone-950" />}>
        <VoucherRegistrationPage />
      </Suspense>
    );
  }

  if (ticketFormRoute) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-stone-50 dark:bg-stone-950" />}>
        <StaffTicketSubmissionPage />
      </Suspense>
    );
  }

  if (previewBundle || scannedRoute.active) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-stone-50 dark:bg-stone-950" />}>
        <ScannedBundlePage
          bundle={previewBundle || scannedRoute.bundle}
          error={previewBundle ? undefined : scannedRoute.error}
          liveAssets={authUser ? db.assets : []}
          isAuthenticated={Boolean(authUser)}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onBackToPortal={handleCloseScannedView}
        />
      </Suspense>
    );
  }

  if (!authUser) {
    return (
      <LoginScreen
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onLoginSuccess={(user) => {
          saveAuthSession(user);
          setAuthUser(user);
          setActiveModule(getInitialActiveModule());
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-stone-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Collapsible Navigation Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-[100dvh] bg-white dark:bg-stone-900 border-r border-stone-200 dark:border-stone-800 flex flex-col transition-all duration-200 shrink-0 ${
          sidebarCollapsed ? 'lg:w-[68px]' : 'lg:w-[248px]'
        } ${
          mobileMenuOpen
            ? 'translate-x-0 w-[260px]'
            : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Sidebar Brand */}
        <div className="h-14 px-3 flex items-center justify-between border-b border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className={`flex items-center gap-2 min-w-0 text-left ${
              sidebarCollapsed ? 'lg:justify-center lg:w-full' : ''
            }`}
            title="TRISTELLAR IT DEPT."
          >
            <div className="inline-flex items-center justify-center rounded-md bg-white dark:bg-white/95 px-1.5 py-0.5 shrink-0">
              <img
                src={`${import.meta.env.BASE_URL}assets/aistudio/TTC.Logo.Tagline_MKT_Ver7824_3b47c9b8.png`}
                alt="TriStellar — Bigas ng Bayan"
                className={
                  sidebarCollapsed
                    ? 'h-5 w-auto max-w-[44px] object-contain'
                    : 'h-7 w-auto max-w-[108px] object-contain'
                }
              />
            </div>
            {!sidebarCollapsed && (
              <span className="font-display font-bold text-[11px] tracking-tight text-stone-800 dark:text-stone-100 whitespace-nowrap truncate">
                IT DEPT.
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-md text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeModule === item.id;
            const showUnread = item.id === 'team' && unreadChatCount > 0;
            const badgeCount = showUnread ? unreadChatCount : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`relative w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100/70 dark:hover:bg-stone-800/60'
                } ${sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''}`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  {item.icon}
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {showUnread && (
                  <span
                    className={`font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-600 text-white ${
                      sidebarCollapsed ? 'absolute top-1.5 right-1.5 px-1 py-0' : ''
                    }`}
                  >
                    {badgeCount > 9 ? '9+' : badgeCount}
                  </span>
                )}
              </button>
            );
          })}

          {/* Separated AI Agent Office page link (lazy-loaded on demand) */}
          <div className="pt-3 mt-3 border-t border-stone-200 dark:border-stone-800">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleNavigate('ai-office')}
                title={sidebarCollapsed ? 'AI Agent Office (3D)' : undefined}
                className={`relative flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  activeModule === 'ai-office'
                    ? 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100/70 dark:hover:bg-stone-800/60'
                } ${sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''}`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Bot className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && (
                    <span className="truncate">AI Agent Office</span>
                  )}
                </span>
                {unacknowledgedDeltaCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-600 text-white ${
                      sidebarCollapsed ? 'absolute top-1.5 right-1.5 px-1 py-0' : ''
                    }`}
                  >
                    {unacknowledgedDeltaCount > 9 ? '9+' : unacknowledgedDeltaCount}
                  </span>
                )}
              </button>
              {!sidebarCollapsed && (
                <a
                  href={`${import.meta.env.BASE_URL}?page=ai-office`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open AI Agent Office in a new tab"
                  aria-label="Open AI Agent Office in a new tab"
                  className="p-2 rounded-lg text-stone-400 hover:text-orange-600 dark:hover:text-orange-400 hover:bg-stone-100/70 dark:hover:bg-stone-800/60 transition-colors shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        </nav>

        {/* Mobile Operator & Sign Out Footer */}
        <div className="lg:hidden p-3 border-t border-stone-200 dark:border-stone-800 space-y-2 bg-stone-50/70 dark:bg-stone-950/50">
          <div className="px-2 py-1 flex items-center justify-between gap-2 text-xs">
            <span className="text-stone-500 dark:text-stone-400">Signed in as</span>
            <span className="font-semibold text-stone-900 dark:text-stone-100 truncate">
              {authUser.displayName}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 dark:hover:border-rose-800 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out / Switch Operator</span>
          </button>
        </div>

        {/* Collapse Sidebar Toggle (Desktop) */}
        <div className="hidden lg:block p-3 border-t border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <>
                <PanelLeftClose className="w-4 h-4" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-stone-900/95 backdrop-blur border-b border-stone-200 dark:border-stone-800 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Global Search Bar */}
            <div ref={searchWrapperRef} className="relative flex-1 min-w-0 max-w-md">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setGlobalQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Global search: asset code, AnyDesk ID, callsign, voucher..."
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />

              {searchFocused && globalQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl shadow-lg overflow-hidden z-50">
                  {globalResults.length === 0 ? (
                    <div className="p-4 text-xs text-stone-500 dark:text-stone-400 text-center">
                      No matching records across modules.
                    </div>
                  ) : (
                    <div className="divide-y divide-stone-100 dark:divide-stone-800 max-h-80 overflow-y-auto">
                      {globalResults.map((res) => (
                        <button
                          key={`${res.module}-${res.id}`}
                          type="button"
                          onClick={() => {
                            handleNavigate(res.module, res.subTab);
                            setSearchFocused(false);
                            setGlobalQuery('');
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-stone-50 dark:hover:bg-stone-800/60 flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                              {res.title}
                            </p>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                              {res.subtitle}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {res.code && (
                              <span className="font-mono text-[11px] font-medium text-orange-600 dark:text-orange-400">
                                {res.code}
                              </span>
                            )}
                            <ArrowRight className="w-3.5 h-3.5 text-stone-400" />
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Top Bar Right Controls: Operator, Backup/Restore JSON, Theme Toggle, Sign Out */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center px-2 py-1 text-xs font-medium text-stone-500 dark:text-stone-400 whitespace-nowrap shrink-0">
              Operator:
              <strong className="ml-1 font-semibold text-stone-900 dark:text-stone-100">
                {authUser.displayName}
              </strong>
            </span>

            <button
              type="button"
              onClick={() => {
                setDeltaSyncError(null);
                setSelectedDeltaStationId(null);
                setDeltaModalOpen(true);
              }}
              aria-label="Open Delta Monitor Alerts"
              title="Delta Monitor Alerts"
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                unacknowledgedDeltaCount > 0
                  ? 'border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/50 text-orange-800 dark:text-orange-200 hover:bg-orange-100 dark:hover:bg-orange-950'
                  : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Delta Alerts</span>
              {unacknowledgedDeltaCount > 0 && (
                <span className="font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-600 text-white">
                  {unacknowledgedDeltaCount > 99 ? '99+' : unacknowledgedDeltaCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openAgentChat('all')}
              aria-label="Chat with Operations Agents"
              title="Chat with Operations Agents"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50/80 dark:bg-orange-950/40 text-orange-800 dark:text-orange-200 hover:bg-orange-100 dark:hover:bg-orange-950/70 transition-colors whitespace-nowrap shrink-0"
            >
              <Bot className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Chat Agent</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAutoSyncDefaultTarget(
                  activeModule === 'assets' ||
                    activeModule === 'maintenance' ||
                    activeModule === 'helpdesk' ||
                    activeModule === 'comms'
                    ? activeModule
                    : 'dashboard'
                );
                setAutoSyncInitialLink(null);
                setAutoSyncModalOpen(true);
              }}
              aria-label="Connect Google Sheets"
              title="Google Sheets & Drive Sync"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Google Sheets</span>
            </button>

            <button
              type="button"
              onClick={() => setBackupModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Backup / Restore JSON</span>
              <span className="sm:hidden">Backup</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="p-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shrink-0"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 dark:hover:border-rose-800 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Active Module Content */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {!isLoaded ? (
            <div className="space-y-4">
              <div className="h-8 w-64 rounded-lg bg-stone-200 dark:bg-stone-800 animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-24 rounded-xl bg-stone-200 dark:bg-stone-800 animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeModule === 'dashboard' && (
                <ExecutiveDashboard
                  db={db}
                  onNavigate={handleNavigate}
                  onFilterAssetsByBranch={(branch) => {
                    setAssetBranchJump(branch);
                    setActiveModule('assets');
                  }}
                  onAddSheetLink={handleOpenAddSheetLink}
                  onEditSheetLink={handleOpenEditSheetLink}
                  onDeleteSheetLink={handleDeleteSheetLink}
                  onRestoreDefaultSheets={handleRestoreDefaultSheets}
                  unacknowledgedDeltaCount={unacknowledgedDeltaCount}
                  onOpenDeltaAlerts={() => {
                    setDeltaSyncError(null);
                    setSelectedDeltaStationId(null);
                    setDeltaModalOpen(true);
                  }}
                  deltas={cmmsDeltas}
                  monitorState={monitorState}
                  deltaSyncing={deltaSyncing}
                  onTriggerDeltaSync={handleTriggerDeltaSync}
                  onOpenDeltaAlertsForStation={(stationId) => {
                    setDeltaSyncError(null);
                    setSelectedDeltaStationId(stationId);
                    setDeltaModalOpen(true);
                  }}
                  onOpenAgentChat={(agentId) => openAgentChat(agentId)}
                  operatorName={authUser.displayName}
                  onDataMutated={refreshWorkspaceAfterAgentMutation}
                />
              )}

              {activeModule === 'ai-office' && (
                <Suspense
                  fallback={
                    <div className="h-[calc(100vh-7.5rem)] min-h-[580px] rounded-xl border border-slate-800 bg-[#0b1220] flex items-center justify-center text-xs text-slate-400">
                      Loading AI Agent Office...
                    </div>
                  }
                >
                  <AiAgentOfficeModule
                    db={db}
                    deltas={cmmsDeltas}
                    monitorState={monitorState}
                    voucherSubmissions={voucherSubmissions}
                    itNotes={itNotes}
                    deltaSyncing={deltaSyncing}
                    operatorName={authUser.displayName}
                    onTriggerDeltaSync={handleTriggerDeltaSync}
                    onOpenDeltaAlerts={() => {
                      setDeltaSyncError(null);
                      setSelectedDeltaStationId(null);
                      setDeltaModalOpen(true);
                    }}
                    onOpenDeltaAlertsForStation={(stationId) => {
                      setDeltaSyncError(null);
                      setSelectedDeltaStationId(stationId);
                      setDeltaModalOpen(true);
                    }}
                    onNavigate={handleNavigate}
                    onDataMutated={refreshWorkspaceAfterAgentMutation}
                    onSaveVoucher={(entry: WifiVoucher) =>
                      updateDb((prev) => ({
                        ...prev,
                        wifiVouchers: upsertById(prev.wifiVouchers, entry),
                      }))
                    }
                  />
                </Suspense>
              )}

              {activeModule === 'assets' && (
                <AssetRegistryModule
                  assets={db.assets}
                  maintenanceTasks={db.maintenanceTasks}
                  assetBundles={db.assetBundles || []}
                  initialBranchFilter={assetBranchJump}
                  initialViewMode={assetViewMode}
                  onViewModeChange={setAssetViewMode}
                  auditSessions={db.auditSessions || []}
                  operatorName={authUser?.displayName || 'IT Operator'}
                  onSaveAuditSession={handleSaveAuditSession}
                  onCheckoutAsset={handleCheckoutAsset}
                  onCheckoutBundle={handleCheckoutBundle}
                  onLogTicketForAsset={(asset) => {
                    setRequestedNewTicket({
                      branchLocation: asset.branchLocation,
                      description: `Repair / Issue for [${asset.assetCode}] ${asset.equipmentName}${asset.serialNumber ? ` (SN: ${asset.serialNumber})` : ''}`,
                      department: asset.checkedOutDepartment || 'OPERATION',
                      nonce: Date.now(),
                    });
                    setActiveModule('helpdesk');
                  }}
                  disposalItems={db.disposalItems}
                  onSendAssetToDisposal={(asset) => {
                    const today = new Date().toISOString().slice(0, 10);
                    const normTag = (asset.assetCode || '').replace(/\s+/g, '').toUpperCase();
                    updateDb((prev) => {
                      const idx = prev.disposalItems.findIndex(
                        (d) => normTag && (d.assetTag || '').replace(/\s+/g, '').toUpperCase() === normTag
                      );
                      if (idx >= 0) {
                        const next = [...prev.disposalItems];
                        next[idx] = {
                          ...next[idx],
                          status: 'For Disposal',
                          defectiveSince: next[idx].defectiveSince || today,
                        };
                        return { ...prev, disposalItems: next };
                      }
                      const newEntry: DisposalKeepItem = {
                        id: generateUid('dk'),
                        model: asset.model || asset.equipmentName,
                        brand: asset.brand || '',
                        status: 'For Disposal',
                        fromBranch: asset.branchLocation || 'Main',
                        assetTag: asset.assetCode || '',
                        turnoverDate: today,
                        department: asset.checkedOutDepartment || 'IT',
                        equipmentType: asset.category || 'Equipment',
                        endBranch: 'Main Warehouse',
                        assortedItem: asset.specification || asset.notes || '',
                        qty: 1,
                        area: asset.assignedTo || 'Asset Registry',
                        defectiveSince: today,
                      };
                      return {
                        ...prev,
                        disposalItems: [newEntry, ...prev.disposalItems],
                      };
                    });
                  }}
                  onMoveAssetToTrash={(asset) => {
                    const today = new Date().toISOString().slice(0, 10);
                    const nowIso = new Date().toISOString();
                    const normTag = (asset.assetCode || '').replace(/\s+/g, '').toUpperCase();
                    updateDb((prev) => {
                      const idx = prev.disposalItems.findIndex(
                        (d) => normTag && (d.assetTag || '').replace(/\s+/g, '').toUpperCase() === normTag
                      );
                      let nextDisposals: DisposalKeepItem[];
                      if (idx >= 0) {
                        nextDisposals = [...prev.disposalItems];
                        nextDisposals[idx] = {
                          ...nextDisposals[idx],
                          status: 'Disposed',
                          isUnrepairable: true,
                          autoTrashed: false,
                          trashedAt: nowIso,
                          trashReason: 'Condition BAD & Operational Status DOWN (Trashed from Asset Registry)',
                        };
                      } else {
                        const newEntry: DisposalKeepItem = {
                          id: generateUid('dk'),
                          model: asset.model || asset.equipmentName,
                          brand: asset.brand || '',
                          status: 'Disposed',
                          fromBranch: asset.branchLocation || 'Main',
                          assetTag: asset.assetCode || '',
                          turnoverDate: today,
                          department: asset.checkedOutDepartment || 'IT',
                          equipmentType: asset.category || 'Equipment',
                          endBranch: 'Main Warehouse',
                          assortedItem: asset.specification || asset.notes || '',
                          qty: 1,
                          area: asset.assignedTo || 'Asset Registry',
                          isUnrepairable: true,
                          defectiveSince: today,
                          trashedAt: nowIso,
                          trashReason: 'Condition BAD & Operational Status DOWN (Trashed from Asset Registry)',
                          autoTrashed: false,
                        };
                        nextDisposals = [newEntry, ...prev.disposalItems];
                      }
                      const nextAssets = prev.assets.map((a) =>
                        a.id === asset.id
                          ? {
                              ...a,
                              operationalStatus: 'RETIRED' as const,
                              notes: [a.notes, `Moved to Trash / Disposed on ${today}`]
                                .filter(Boolean)
                                .join(' · '),
                            }
                          : a
                      );
                      return {
                        ...prev,
                        assets: nextAssets,
                        disposalItems: nextDisposals,
                      };
                    });
                  }}
                  googleSheetLinks={db.googleSheetLinks || []}
                  onAddSheetLink={handleOpenAddSheetLink}
                  onEditSheetLink={handleOpenEditSheetLink}
                  onSaveAsset={handleSaveAsset}
                  onBatchUpdateAssetPhotos={handleBatchUpdateAssetPhotos}
                  onBatchUpdateAssetCategories={handleBatchUpdateAssetCategories}
                  onBatchUpdateAssets={handleBatchUpdateAssets}
                  onBatchTransferAssets={handleBatchTransferAssets}
                  onDeleteAsset={handleDeleteAsset}
                  onSaveBundle={handleSaveBundle}
                  onDeleteBundle={handleDeleteBundle}
                  onPreviewScannedBundle={(bundle) => setPreviewBundle(bundle)}
                  onBulkImportAssetsAndPm={handleBulkImportAssetsAndPm}
                  onOpenMaintenanceForAsset={(code) => {
                    setPmSearchJump(code);
                    setActiveModule('maintenance');
                  }}
                />
              )}

              {activeModule === 'maintenance' && (
                <PreventiveMaintenanceModule
                  tasks={db.maintenanceTasks}
                  assets={db.assets}
                  db={db}
                  voucherSubmissions={voucherSubmissions}
                  itNotes={itNotes}
                  cmmsDeltas={cmmsDeltas}
                  initialSearch={pmSearchJump}
                  initialPresetScheduleDate={pmPresetScheduleDate}
                  onConsumePresetScheduleDate={() => setPmPresetScheduleDate(null)}
                  onNavigateModule={handleNavigate}
                  googleSheetLinks={db.googleSheetLinks || []}
                  onAddSheetLink={handleOpenAddSheetLink}
                  onEditSheetLink={handleOpenEditSheetLink}
                  onSaveTask={handleSaveMaintenanceTask}
                  onDeleteTask={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      maintenanceTasks: prev.maintenanceTasks.filter((t) => t.id !== id),
                    }))
                  }
                  onBulkImportTasks={(imported) =>
                    updateDb((prev) => ({
                      ...prev,
                      maintenanceTasks: [...imported, ...prev.maintenanceTasks],
                    }))
                  }
                  onResetMaintenance={handleResetMaintenance}
                />
              )}

              {activeModule === 'calendar' && (
                <OperationsCalendarModule
                  db={db}
                  voucherSubmissions={voucherSubmissions}
                  itNotes={itNotes}
                  cmmsDeltas={cmmsDeltas}
                  authorName={authUser?.displayName || 'IT Operator'}
                  onNavigateModule={handleNavigate}
                  onAssignPmFromCalendar={(dateStr) => {
                    setPmPresetScheduleDate(dateStr);
                    setActiveModule('maintenance');
                  }}
                  onSaveMaintenanceTask={(task) => handleSaveMaintenanceTask(task, false)}
                  onDeleteMaintenanceTask={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      maintenanceTasks: prev.maintenanceTasks.filter((t) => t.id !== id),
                    }))
                  }
                  onSaveActivity={(activity) =>
                    updateDb((prev) => ({
                      ...prev,
                      calendarActivities: upsertById(prev.calendarActivities ?? [], activity),
                    }))
                  }
                  onDeleteActivity={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      calendarActivities: (prev.calendarActivities ?? []).filter((a) => a.id !== id),
                    }))
                  }
                  onSaveNote={(note) => {
                    deletedNoteIdsRef.current.delete(note.id);
                    setItNotes((prev) => mergeItNote(prev, note));
                    teamSocket.upsertNote(note);
                    updateDb((prev) => {
                      const nextNotes = mergeItNote(prev.itNotes ?? [], note);
                      dbItNotesRef.current = nextNotes;
                      return { ...prev, itNotes: nextNotes };
                    });
                  }}
                  onDeleteNote={(id) => {
                    deletedNoteIdsRef.current.add(id);
                    setItNotes((prev) => prev.filter((n) => n.id !== id));
                    teamSocket.deleteNote(id);
                    updateDb((prev) => {
                      const nextNotes = (prev.itNotes ?? []).filter((n) => n.id !== id);
                      dbItNotesRef.current = nextNotes;
                      return { ...prev, itNotes: nextNotes };
                    });
                  }}
                />
              )}

              {activeModule === 'parts' && (
                <PartsDisposalModule
                  spareParts={db.spareParts}
                  disposalItems={db.disposalItems}
                  onSaveSparePart={(item: SparePartRequest) =>
                    updateDb((prev) => ({
                      ...prev,
                      spareParts: upsertById(prev.spareParts, item),
                    }))
                  }
                  onDeleteSparePart={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      spareParts: prev.spareParts.filter((p) => p.id !== id),
                    }))
                  }
                  onBulkImportSpareParts={(items) =>
                    updateDb((prev) => ({
                      ...prev,
                      spareParts: [...items, ...prev.spareParts],
                    }))
                  }
                  onSaveDisposalItem={(item: DisposalKeepItem) =>
                    updateDb((prev) => ({
                      ...prev,
                      disposalItems: upsertById(prev.disposalItems, item),
                    }))
                  }
                  onDeleteDisposalItem={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      disposalItems: prev.disposalItems.filter((d) => d.id !== id),
                    }))
                  }
                  onBulkImportDisposalItems={(items) =>
                    updateDb((prev) => ({
                      ...prev,
                      disposalItems: [...items, ...prev.disposalItems],
                    }))
                  }
                  onRunAutoTrash={() => {
                    const auto = applyAutoTrashToDisposalItems(db.disposalItems || []);
                    if (auto.changed) {
                      updateDb((prev) => {
                        const next = applyAutoTrashToDisposalItems(prev.disposalItems || []);
                        return next.changed ? { ...prev, disposalItems: next.items } : prev;
                      });
                    }
                    return auto.autoTrashedCount;
                  }}
                />
              )}

              {activeModule === 'licenses' && (
                <LicensesConsumablesModule
                  licenses={db.softwareLicenses || []}
                  consumables={db.consumables || []}
                  onSaveLicense={handleSaveLicense}
                  onDeleteLicense={handleDeleteLicense}
                  onSaveConsumable={handleSaveConsumable}
                  onDeleteConsumable={handleDeleteConsumable}
                />
              )}

              {activeModule === 'comms' && (
                <CommsDirectoryModule
                  initialSubTab={commsSubTab}
                  googleSheetLinks={db.googleSheetLinks || []}
                  onAddSheetLink={handleOpenAddSheetLink}
                  onEditSheetLink={handleOpenEditSheetLink}
                  anydeskEntries={db.anydeskEntries}
                  radioEntries={db.radioEntries}
                  wifiAuthorizedDevices={db.wifiAuthorizedDevices}
                  wifiVouchers={db.wifiVouchers}
                  voucherSubmissions={voucherSubmissions}
                  onDeleteVoucherSubmission={(id) => {
                    setVoucherSubmissions((prev) => prev.filter((s) => s.id !== id));
                    void deleteRemoteVoucherSubmission(id);
                  }}
                  onSaveAnydesk={(entry: AnyDeskEntry) =>
                    updateDb((prev) => ({
                      ...prev,
                      anydeskEntries: upsertById(prev.anydeskEntries, entry),
                    }))
                  }
                  onDeleteAnydesk={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      anydeskEntries: prev.anydeskEntries.filter((x) => x.id !== id),
                    }))
                  }
                  onBulkImportAnydesk={(items) =>
                    updateDb((prev) => ({
                      ...prev,
                      anydeskEntries: [...items, ...prev.anydeskEntries],
                    }))
                  }
                  onSaveRadio={(entry: RadioEntry) =>
                    updateDb((prev) => ({
                      ...prev,
                      radioEntries: upsertById(prev.radioEntries, entry),
                    }))
                  }
                  onDeleteRadio={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      radioEntries: prev.radioEntries.filter((x) => x.id !== id),
                    }))
                  }
                  onBulkImportRadio={(items) =>
                    updateDb((prev) => ({
                      ...prev,
                      radioEntries: [...items, ...prev.radioEntries],
                    }))
                  }
                  onSaveAuthorizedDevice={(entry: WifiAuthorizedDevice) =>
                    updateDb((prev) => ({
                      ...prev,
                      wifiAuthorizedDevices: upsertById(prev.wifiAuthorizedDevices, entry),
                    }))
                  }
                  onDeleteAuthorizedDevice={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      wifiAuthorizedDevices: prev.wifiAuthorizedDevices.filter(
                        (x) => x.id !== id
                      ),
                    }))
                  }
                  onBulkImportAuthorizedDevices={(items) =>
                    updateDb((prev) => ({
                      ...prev,
                      wifiAuthorizedDevices: [...items, ...prev.wifiAuthorizedDevices],
                    }))
                  }
                  onSaveVoucher={(entry: WifiVoucher) =>
                    updateDb((prev) => ({
                      ...prev,
                      wifiVouchers: upsertById(prev.wifiVouchers, entry),
                    }))
                  }
                  onDeleteVoucher={(id) =>
                    updateDb((prev) => ({
                      ...prev,
                      wifiVouchers: prev.wifiVouchers.filter((x) => x.id !== id),
                    }))
                  }
                  onBulkImportVouchers={(items) =>
                    updateDb((prev) => ({
                      ...prev,
                      wifiVouchers: mergeWifiVouchers(prev.wifiVouchers, items),
                    }))
                  }
                  onReloadVouchers={handleReloadInitialVouchers}
                  reloadingVouchers={reloadingVouchers}
                />
              )}

              {activeModule === 'helpdesk' && (
                <HelpdeskReportModule
                  reports={db.helpdeskReports || []}
                  tickets={db.helpdeskTickets || []}
                  googleSheetLinks={db.googleSheetLinks || []}
                  onAddSheetLink={handleOpenAddSheetLink}
                  onEditSheetLink={handleOpenEditSheetLink}
                  onSaveReports={(nextReports) =>
                    updateDb((prev) => ({
                      ...prev,
                      helpdeskReports: nextReports,
                    }))
                  }
                  onSaveTickets={(nextTickets) =>
                    updateDb((prev) => ({
                      ...prev,
                      helpdeskTickets: nextTickets,
                    }))
                  }
                  onReloadInitialLog={handleReloadInitialHelpdeskLog}
                  reloadingLog={reloadingHelpdeskLog}
                  requestedNewTicket={requestedNewTicket}
                />
              )}

              {activeModule === 'team' && (
                <TeamNotesModule
                  messages={teamMessages}
                  notes={itNotes}
                  onlineUsers={onlineUsers}
                  assets={db.assets}
                  operatorName={authUser.displayName}
                  operatorRole={authUser.role}
                  onSendMessage={(msg) => {
                    setTeamMessages((prev) => mergeChatMessage(prev, msg));
                    teamSocket.sendChatMessage(msg);
                  }}
                  onDeleteMessage={(id) => {
                    setTeamMessages((prev) => prev.filter((m) => m.id !== id));
                    teamSocket.deleteChatMessage(id);
                  }}
                  onUpsertNote={(note) => {
                    deletedNoteIdsRef.current.delete(note.id);
                    setItNotes((prev) => mergeItNote(prev, note));
                    teamSocket.upsertNote(note);
                    updateDb((prev) => {
                      const nextNotes = mergeItNote(prev.itNotes ?? [], note);
                      dbItNotesRef.current = nextNotes;
                      return { ...prev, itNotes: nextNotes };
                    });
                  }}
                  onDeleteNote={(id) => {
                    deletedNoteIdsRef.current.add(id);
                    setItNotes((prev) => prev.filter((n) => n.id !== id));
                    teamSocket.deleteNote(id);
                    updateDb((prev) => {
                      const nextNotes = (prev.itNotes ?? []).filter((n) => n.id !== id);
                      dbItNotesRef.current = nextNotes;
                      return { ...prev, itNotes: nextNotes };
                    });
                  }}
                  onJumpToAsset={(branchOrAll) => {
                    setAssetBranchJump(branchOrAll || 'ALL');
                    setActiveModule('assets');
                  }}
                  onJumpToMaintenance={(code) => {
                    setPmSearchJump(code);
                    setActiveModule('maintenance');
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      <BackupRestoreModal
        isOpen={backupModalOpen}
        onClose={() => setBackupModalOpen(false)}
        db={db}
        onRestore={(restoredDb) => {
          setDb(restoredDb);
          storageAdapter.save(restoredDb).catch(() => undefined);
        }}
        onResetSeed={() => {
          storageAdapter.reset().then((fresh) => setDb(fresh));
        }}
      />

      <GoogleSheetLinkModal
        isOpen={sheetModalOpen}
        editingLink={editingSheetLink}
        defaultModuleTarget={sheetDefaultTarget}
        onClose={() => setSheetModalOpen(false)}
        onSave={handleSaveSheetLink}
      />

      <GoogleSheetAutoSyncModal
        isOpen={autoSyncModalOpen}
        onClose={() => setAutoSyncModalOpen(false)}
        db={db}
        links={db.googleSheetLinks || []}
        initialLink={autoSyncInitialLink}
        defaultModuleTarget={autoSyncDefaultTarget}
        onUpdateLink={handleSaveSheetLink}
        onLinkFromDrive={({ title, url, moduleTarget }) => {
          handleSaveSheetLink({
            id: generateUid('gs'),
            label: title,
            url,
            moduleTarget,
            description: 'Connected via Google Drive',
            isDefault: false,
          });
        }}
        onImportCsvToCmms={async ({ csvText, sheetUrl, sheetName, moduleTarget }) => {
          let resultSummary = '';
          let resultProcessed = 0;
          updateDb((prev) => {
            const syncRes = applySheetRowsToCmmsPayload(
              prev as unknown as Record<string, unknown>,
              {
                csvText,
                sheetUrl,
                sheetName,
                moduleTarget,
              }
            );
            resultSummary = syncRes.summary;
            resultProcessed = syncRes.processed;
            return syncRes.nextPayload as unknown as CmmsDatabase;
          });
          return { summary: resultSummary, processed: resultProcessed };
        }}
        onSyncedReload={refreshWorkspaceAfterAgentMutation}
      />

      <DeltaAlertModal
        isOpen={deltaModalOpen}
        onClose={() => setDeltaModalOpen(false)}
        deltas={cmmsDeltas}
        monitorState={monitorState}
        selectedStationId={selectedDeltaStationId}
        onSelectStationId={setSelectedDeltaStationId}
        syncing={deltaSyncing}
        syncNotice={deltaSyncNotice}
        syncError={deltaSyncError}
        updatingIds={deltaUpdatingIds}
        onTriggerSync={handleTriggerDeltaSync}
        onUpdateStatus={handleUpdateDeltaStatus}
        onAcknowledgeAll={handleAcknowledgeAllDeltas}
        onOpenModule={(mod, sub) => {
          setDeltaModalOpen(false);
          handleNavigate(mod, sub);
        }}
        onAskAgent={(stationId) => {
          setDeltaModalOpen(false);
          openAgentChat(stationId || 'all');
        }}
      />

      <AgentChatModal
        isOpen={agentChatModalOpen}
        onClose={() => setAgentChatModalOpen(false)}
        initialAgentId={selectedChatAgentId}
        deltas={cmmsDeltas}
        monitorState={monitorState}
        operatorName={authUser.displayName}
        onOpenModule={(mod, sub) => handleNavigate(mod, sub)}
        onDataMutated={refreshWorkspaceAfterAgentMutation}
      />
    </div>
  );
}
