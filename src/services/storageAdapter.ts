import {
  AssetBundle,
  CmmsDatabase,
  GoogleSheetLink,
  GoogleSheetTargetModule,
  ItNote,
  MaintenanceTask,
  NoteCategory,
} from '../types/cmms';
import {
  DEFAULT_ASSET_BUNDLES,
  DEFAULT_CHECKLIST,
  DEFAULT_GOOGLE_SHEET_LINKS,
  SEED_DATABASE,
} from '../data/seedData';
import { getSupabaseClient } from './supabaseClient';

const STORAGE_KEY = 'opsmaint_cmms_db_v1';
const THEME_KEY = 'opsmaint_cmms_theme';
const REMOTE_ROW_ID = 1;

export interface CmmsStorageAdapter {
  readonly providerName: string;
  load(): Promise<CmmsDatabase>;
  save(db: CmmsDatabase): Promise<void>;
  reset(): Promise<CmmsDatabase>;
}

const SYNC_BROADCAST_CHANNEL = 'tristellar-cmms-state-sync';
const LOCAL_TAB_CHANNEL = 'tristellar_cmms_sync_v1';
const CLIENT_SYNC_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function parseIsoMs(iso: unknown): number {
  if (typeof iso !== 'string' || !iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

const PENDING_SYNC_KEY = 'opsmaint_cmms_pending_sync_v1';

function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'object'
        ? JSON.stringify(err)
        : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('err_network') ||
    lower.includes('network request failed') ||
    lower.includes('aborted')
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Shared CMMS snapshot stored in Supabase; localStorage is used only for legacy import or offline retry buffer. */
class SupabaseCmmsAdapter implements CmmsStorageAdapter {
  readonly providerName = 'supabase';
  private lastKnownUpdatedAtMs = 0;
  private pendingSaves = 0;
  private inFlightSave: Promise<void> | null = null;
  private queuedSnapshot: CmmsDatabase | null = null;
  private onlineRetryListenerAttached = false;
  private activeRealtimeChannel: ReturnType<ReturnType<typeof getSupabaseClient>['channel']> | null =
    null;

  getLastKnownUpdatedAtMs(): number {
    return this.lastKnownUpdatedAtMs;
  }

  hasPendingSaves(): boolean {
    return this.pendingSaves > 0 || this.queuedSnapshot !== null;
  }

  setRealtimeChannel(
    channel: ReturnType<ReturnType<typeof getSupabaseClient>['channel']> | null
  ): void {
    this.activeRealtimeChannel = channel;
  }

  private recordKnownTimestamp(iso: unknown): void {
    const ms = parseIsoMs(iso);
    if (ms > this.lastKnownUpdatedAtMs) {
      this.lastKnownUpdatedAtMs = ms;
    }
  }

  broadcastChanged(updatedAt?: string): void {
    const stamp = updatedAt || new Date().toISOString();
    this.recordKnownTimestamp(stamp);

    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        const bc = new BroadcastChannel(LOCAL_TAB_CHANNEL);
        bc.postMessage({ senderId: CLIENT_SYNC_ID, updatedAt: stamp });
        bc.close();
      } catch {
        // ignore BroadcastChannel failures
      }
    }

    if (this.activeRealtimeChannel) {
      void this.activeRealtimeChannel
        .send({
          type: 'broadcast',
          event: 'cmms-state-updated',
          payload: { senderId: CLIENT_SYNC_ID, updatedAt: stamp },
        })
        .catch(() => undefined);
    }
  }

  private savePendingOfflineSnapshot(payload: CmmsDatabase): void {
    try {
      window.localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(payload));
    } catch {
      // ignore quota/storage errors
    }
    if (typeof window !== 'undefined' && !this.onlineRetryListenerAttached) {
      this.onlineRetryListenerAttached = true;
      window.addEventListener('online', () => {
        void this.flushPendingOfflineSnapshot();
      });
    }
  }

  private clearPendingOfflineSnapshot(): void {
    try {
      window.localStorage.removeItem(PENDING_SYNC_KEY);
    } catch {
      // ignore storage errors
    }
  }

  private async flushPendingOfflineSnapshot(): Promise<void> {
    if (this.inFlightSave) return;
    try {
      const raw = window.localStorage.getItem(PENDING_SYNC_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<CmmsDatabase>;
      if (!parsed || typeof parsed !== 'object') {
        this.clearPendingOfflineSnapshot();
        return;
      }
      await this.save(normalizeDatabase(parsed));
    } catch {
      // will retry on next edit or online event
    }
  }

  async load(): Promise<CmmsDatabase> {
    const supabase = getSupabaseClient();
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      throw new Error('Sign in before loading the shared CMMS workspace.');
    }

    const { data, error } = await supabase
      .from('cmms_state')
      .select('payload, updated_at')
      .eq('id', REMOTE_ROW_ID)
      .maybeSingle();
    if (error) throw error;
    if (data?.payload && typeof data.payload === 'object') {
      const normalized = normalizeDatabase(data.payload as Partial<CmmsDatabase>);
      this.recordKnownTimestamp(data.updated_at);
      this.recordKnownTimestamp(normalized.updatedAt);

      // If this browser buffered a newer snapshot offline, flush it cleanly.
      try {
        const rawPending = window.localStorage.getItem(PENDING_SYNC_KEY);
        if (rawPending) {
          const parsedPending = normalizeDatabase(
            JSON.parse(rawPending) as Partial<CmmsDatabase>
          );
          if (parseIsoMs(parsedPending.updatedAt) > parseIsoMs(normalized.updatedAt)) {
            void this.save(parsedPending);
            return parsedPending;
          }
          this.clearPendingOfflineSnapshot();
        }
      } catch {
        this.clearPendingOfflineSnapshot();
      }

      return normalized;
    }

    // Seed the shared row once. If this browser has the old local dataset, migrate it
    // with an insert-if-absent so another browser cannot overwrite the winning row.
    const initialData = this.readLegacyData() ?? structuredClone(SEED_DATABASE);
    const payload = { ...normalizeDatabase(initialData), updatedAt: new Date().toISOString() };
    const { error: insertError } = await supabase
      .from('cmms_state')
      .insert({ id: REMOTE_ROW_ID, payload, updated_by: sessionData.session.user.id });

    if (insertError && insertError.code !== '23505') throw insertError;
    if (!insertError) this.clearLegacyData();

    const { data: winner, error: reloadError } = await supabase
      .from('cmms_state')
      .select('payload, updated_at')
      .eq('id', REMOTE_ROW_ID)
      .single();
    if (reloadError) throw reloadError;
    const normalizedWinner = normalizeDatabase(winner.payload as Partial<CmmsDatabase>);
    this.recordKnownTimestamp(winner.updated_at);
    this.recordKnownTimestamp(normalizedWinner.updatedAt);
    return normalizedWinner;
  }

  private async persistSnapshotWithRetry(db: CmmsDatabase): Promise<void> {
    const supabase = getSupabaseClient();
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      throw new Error('Sign in before saving changes to the shared CMMS workspace.');
    }

    const nowIso = new Date().toISOString();
    const payload: CmmsDatabase = {
      ...normalizeDatabase(db),
      version: 1,
      updatedAt: nowIso,
    };

    const maxAttempts = 3;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.savePendingOfflineSnapshot(payload);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('cmms_state')
          .upsert({
            id: REMOTE_ROW_ID,
            payload,
            updated_at: nowIso,
            updated_by: sessionData.session.user.id,
          })
          .select('updated_at')
          .maybeSingle();
        if (error) {
          if (isTransientNetworkError(error)) {
            lastError = error;
            if (attempt < maxAttempts) {
              await sleepMs(attempt * 650);
              continue;
            }
            this.savePendingOfflineSnapshot(payload);
            console.warn('CMMS update buffered locally after transient network interruption.');
            return;
          }
          throw error;
        }

        const persistedIso =
          typeof data?.updated_at === 'string' && data.updated_at ? data.updated_at : nowIso;
        this.recordKnownTimestamp(persistedIso);
        this.recordKnownTimestamp(nowIso);
        this.clearLegacyData();
        this.clearPendingOfflineSnapshot();
        this.broadcastChanged(persistedIso);
        return;
      } catch (err) {
        if (isTransientNetworkError(err)) {
          lastError = err;
          if (attempt < maxAttempts) {
            await sleepMs(attempt * 650);
            continue;
          }
          this.savePendingOfflineSnapshot(payload);
          console.warn('CMMS update buffered locally after transient network interruption.');
          return;
        }
        throw err;
      }
    }

    if (lastError) {
      this.savePendingOfflineSnapshot(payload);
    }
  }

  async save(db: CmmsDatabase): Promise<void> {
    this.queuedSnapshot = db;
    if (this.inFlightSave) {
      await this.inFlightSave;
      return;
    }

    this.pendingSaves += 1;
    const drainQueue = async () => {
      while (this.queuedSnapshot) {
        const nextSnapshot = this.queuedSnapshot;
        this.queuedSnapshot = null;
        await this.persistSnapshotWithRetry(nextSnapshot);
      }
    };

    const run = drainQueue();
    this.inFlightSave = run;
    try {
      await run;
    } finally {
      this.inFlightSave = null;
      this.pendingSaves = Math.max(0, this.pendingSaves - 1);
    }
  }

  async checkRemoteUpdatedAt(): Promise<string | null> {
    const supabase = getSupabaseClient();
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return null;
    const { data, error } = await supabase
      .from('cmms_state')
      .select('updated_at')
      .eq('id', REMOTE_ROW_ID)
      .maybeSingle();
    if (error || !data?.updated_at) return null;
    return String(data.updated_at);
  }

  async reset(): Promise<CmmsDatabase> {
    const fresh = structuredClone(SEED_DATABASE);
    await this.save(fresh);
    return fresh;
  }

  private readLegacyData(): Partial<CmmsDatabase> | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<CmmsDatabase>;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  private clearLegacyData(): void {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage cleanup is best-effort; shared data is already persisted remotely.
    }
  }
}

function normalizeTask(task: MaintenanceTask, idx: number): MaintenanceTask {
  const hasStructuredChecklist =
    Array.isArray(task.checklistItems) &&
    task.checklistItems.length >= 18 &&
    Boolean(task.checklistItems[0]?.section);

  const checklistItems = hasStructuredChecklist
    ? task.checklistItems
    : DEFAULT_CHECKLIST.map((item) => ({
        ...item,
        checked: task.status === 'Done',
        remarks: '',
      }));

  const parsedYear =
    (Number.isFinite(Number(task.year)) && Number(task.year) > 1990 ? Number(task.year) : 0) ||
    Number((task.scheduledDate || '').slice(0, 4)) ||
    Number((task.actualDate || '').slice(0, 4)) ||
    Number((task.seqNumber || '').slice(0, 4)) ||
    2026;

  const validQuarter =
    task.quarter === 'Q1' || task.quarter === 'Q2' || task.quarter === 'Q3' || task.quarter === 'Q4'
      ? task.quarter
      : 'Q4';
  const normalizedTech = (task.technician as string) === 'Shem' ? 'Vhon' : task.technician;

  return {
    ...task,
    technician: normalizedTech,
    year: parsedYear,
    quarter: validQuarter,
    seqNumber: task.seqNumber || `${parsedYear}4TH-${String(idx + 1).padStart(2, '0')}`,
    formCode: task.formCode || 'INF-SUP-PRMC-2025 / SUP-PRMC-2022-00',
    checklistItems,
  };
}

const DEMO_VOUCHER_IDS = new Set(['wv-001', 'wv-002', 'wv-003', 'wv-004', 'wv-005', 'wv-006']);

export function normalizeDatabase(partial: Partial<CmmsDatabase>): CmmsDatabase {
  const rawTasks = Array.isArray(partial.maintenanceTasks)
    ? partial.maintenanceTasks
    : structuredClone(SEED_DATABASE.maintenanceTasks);
  const rawCctv = Array.isArray(partial.cctvEntries) ? partial.cctvEntries : structuredClone(SEED_DATABASE.cctvEntries);
  const rawRadio = Array.isArray(partial.radioEntries) ? partial.radioEntries : structuredClone(SEED_DATABASE.radioEntries);
  const rawAuthDevices = Array.isArray(partial.wifiAuthorizedDevices)
    ? partial.wifiAuthorizedDevices
    : structuredClone(SEED_DATABASE.wifiAuthorizedDevices);
  const rawVouchers = Array.isArray(partial.wifiVouchers)
    ? partial.wifiVouchers.filter((v) => !DEMO_VOUCHER_IDS.has(v.id))
    : [];

  return {
    version: typeof partial.version === 'number' ? partial.version : 1,
    updatedAt: typeof partial.updatedAt === 'string' ? partial.updatedAt : new Date().toISOString(),
    assets: Array.isArray(partial.assets) ? partial.assets : structuredClone(SEED_DATABASE.assets),
    maintenanceTasks: rawTasks.map(normalizeTask),
    spareParts: Array.isArray(partial.spareParts) ? partial.spareParts : structuredClone(SEED_DATABASE.spareParts),
    disposalItems: Array.isArray(partial.disposalItems) ? partial.disposalItems : structuredClone(SEED_DATABASE.disposalItems),
    anydeskEntries: Array.isArray(partial.anydeskEntries) ? partial.anydeskEntries : structuredClone(SEED_DATABASE.anydeskEntries),
    cctvEntries: rawCctv.map((c) => c.statusNotes === 'Online · Verified by Shem' ? { ...c, statusNotes: 'Online · Verified by Vhon' } : c),
    radioEntries: rawRadio.map((r) => r.personnelOrUnit === 'Mac / Francis / Shem' ? { ...r, personnelOrUnit: 'Mac / Francis / Vhon' } : r),
    wifiAuthorizedDevices: rawAuthDevices.map((d) => d.employeeName === 'Shem Navarro' ? { ...d, employeeName: 'Vhon' } : d),
    wifiVouchers: rawVouchers,
    helpdeskReports: Array.isArray(partial.helpdeskReports) && partial.helpdeskReports.length > 0
      ? partial.helpdeskReports
      : structuredClone(SEED_DATABASE.helpdeskReports),
    helpdeskTickets: Array.isArray(partial.helpdeskTickets) ? partial.helpdeskTickets : [],
    googleSheetLinks: Array.isArray(partial.googleSheetLinks)
      ? normalizeGoogleSheetLinks(partial.googleSheetLinks)
      : structuredClone(DEFAULT_GOOGLE_SHEET_LINKS),
    assetBundles: Array.isArray(partial.assetBundles)
      ? normalizeAssetBundles(partial.assetBundles)
      : structuredClone(DEFAULT_ASSET_BUNDLES),
    ...(Array.isArray(partial.itNotes) ? { itNotes: normalizeItNotes(partial.itNotes) } : {}),
    calendarActivities: Array.isArray(partial.calendarActivities) ? partial.calendarActivities : [],
    softwareLicenses: Array.isArray(partial.softwareLicenses) ? partial.softwareLicenses : [],
    consumables: Array.isArray(partial.consumables) ? partial.consumables : [],
    auditSessions: Array.isArray(partial.auditSessions) ? partial.auditSessions : [],
  };
}

const VALID_NOTE_CATEGORY_MAP: Record<string, NoteCategory> = {
  handover: 'Handover',
  runbook: 'Runbook',
  incident: 'Incident',
  maintenance: 'Maintenance',
  config: 'Config',
};

function normalizeItNotes(raw: ItNote[]): ItNote[] {
  const now = new Date().toISOString();
  const byId = new Map<string, ItNote>();
  for (const item of raw) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const catKey = String(item.category || '').trim().toLowerCase();
    byId.set(item.id, {
      id: item.id.trim(),
      title: String(item.title || 'Untitled IT Note').trim(),
      content: String(item.content || '').trim(),
      category: VALID_NOTE_CATEGORY_MAP[catKey] || 'Handover',
      branchLocation: String(item.branchLocation || 'All Branches').trim() || 'All Branches',
      ...(item.assetCode ? { assetCode: String(item.assetCode).trim() } : {}),
      author: String(item.author || 'IT Operator').trim() || 'IT Operator',
      pinned: Boolean(item.pinned),
      createdAt: item.createdAt ? String(item.createdAt) : now,
      updatedAt: item.updatedAt ? String(item.updatedAt) : now,
    });
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (
      (Date.parse(b.updatedAt || b.createdAt || '') || 0) -
      (Date.parse(a.updatedAt || a.createdAt || '') || 0)
    );
  });
}

function normalizeAssetBundles(raw: AssetBundle[]): AssetBundle[] {
  return raw
    .filter((b) => b && typeof b.bundleCode === 'string')
    .map((b, idx) => ({
      id: b.id || `bnd-custom-${idx + 1}`,
      bundleCode: (b.bundleCode || `SET-${String(idx + 1).padStart(3, '0')}`).trim(),
      bundleName: (b.bundleName || 'Computer Set Bundle').trim(),
      assigneeName: (b.assigneeName || 'Unassigned').trim(),
      department: b.department ? String(b.department).trim() : '',
      branchLocation: (b.branchLocation || 'Main').trim(),
      issuedDate: b.issuedDate || '',
      registryAssets: Array.isArray(b.registryAssets) ? b.registryAssets : [],
      accessories: Array.isArray(b.accessories)
        ? b.accessories.map((acc, aIdx) => ({
            id: acc.id || `acc-${idx + 1}-${aIdx + 1}`,
            name: (acc.name || 'Accessory').trim(),
            category: acc.category || 'Other',
            quantity: Math.max(1, Number(acc.quantity) || 1),
            brandModel: acc.brandModel ? String(acc.brandModel).trim() : '',
            serialNumber: acc.serialNumber ? String(acc.serialNumber).trim() : '',
          }))
        : [],
      notes: b.notes ? String(b.notes).trim() : '',
      updatedAt: b.updatedAt || new Date().toISOString(),
      ...(b.custodyStatus ? { custodyStatus: b.custodyStatus } : {}),
      ...(b.checkedOutAt ? { checkedOutAt: b.checkedOutAt } : {}),
      ...(b.expectedReturnDate ? { expectedReturnDate: b.expectedReturnDate } : {}),
      ...(b.checkoutNotes ? { checkoutNotes: b.checkoutNotes } : {}),
      ...(b.checkoutSignature ? { checkoutSignature: b.checkoutSignature } : {}),
      ...(Array.isArray(b.custodyHistory) ? { custodyHistory: b.custodyHistory } : {}),
    }));
}

const VALID_SHEET_MODULES = new Set<GoogleSheetTargetModule>(['helpdesk', 'maintenance', 'assets', 'comms', 'dashboard']);

function normalizeGoogleSheetLinks(raw: GoogleSheetLink[]): GoogleSheetLink[] {
  return raw
    .filter((item) => item && typeof item.url === 'string' && item.url.trim().length > 0)
    .map((item, idx) => {
      const trimmedUrl = item.url.trim();
      const safeUrl = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;
      const target = VALID_SHEET_MODULES.has(item.moduleTarget) ? item.moduleTarget : 'dashboard';
      return {
        id: item.id || `gs-custom-${idx + 1}`,
        label: (item.label || '').trim() || 'Untitled Google Sheet',
        url: safeUrl,
        moduleTarget: target,
        description: item.description ? String(item.description).trim() : '',
        isDefault: Boolean(item.isDefault),
        ...(typeof item.autoSyncEnabled === 'boolean'
          ? { autoSyncEnabled: item.autoSyncEnabled }
          : {}),
        ...(typeof item.csvUrl === 'string' && item.csvUrl.trim()
          ? { csvUrl: item.csvUrl.trim() }
          : {}),
        ...(typeof item.lastSyncedAt === 'string' && item.lastSyncedAt.trim()
          ? { lastSyncedAt: item.lastSyncedAt.trim() }
          : {}),
        ...(typeof item.lastSyncSummary === 'string' && item.lastSyncSummary.trim()
          ? { lastSyncSummary: item.lastSyncSummary.trim() }
          : {}),
      };
    });
}

const supabaseAdapter = new SupabaseCmmsAdapter();
export const storageAdapter: CmmsStorageAdapter = supabaseAdapter;

export function notifyCmmsStateChanged(updatedAt?: string): void {
  supabaseAdapter.broadcastChanged(updatedAt);
}

export function subscribeCmmsStateSync(
  onRemoteChange: (freshDb: CmmsDatabase) => void
): () => void {
  const supabase = getSupabaseClient();
  let disposed = false;
  let pulling = false;

  const pullIfNewer = async (hintUpdatedAt?: string) => {
    if (disposed || pulling || supabaseAdapter.hasPendingSaves()) return;

    const lastKnown = supabaseAdapter.getLastKnownUpdatedAtMs();
    if (hintUpdatedAt) {
      const hintMs = parseIsoMs(hintUpdatedAt);
      if (hintMs > 0 && hintMs <= lastKnown + 200) {
        return;
      }
    }

    pulling = true;
    try {
      const remoteUpdatedAt = hintUpdatedAt || (await supabaseAdapter.checkRemoteUpdatedAt());
      if (disposed || supabaseAdapter.hasPendingSaves()) return;
      if (remoteUpdatedAt) {
        const remoteMs = parseIsoMs(remoteUpdatedAt);
        if (remoteMs > 0 && remoteMs <= supabaseAdapter.getLastKnownUpdatedAtMs() + 200) {
          return;
        }
      }
      const freshDb = await supabaseAdapter.load();
      if (!disposed && !supabaseAdapter.hasPendingSaves()) {
        onRemoteChange(freshDb);
      }
    } catch {
      // Ignore transient offline/auth sync polling errors
    } finally {
      pulling = false;
    }
  };

  const channel = supabase
    .channel(SYNC_BROADCAST_CHANNEL, {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'cmms-state-updated' }, ({ payload }) => {
      if (disposed) return;
      const body = (payload && typeof payload === 'object' ? payload : {}) as {
        senderId?: string;
        updatedAt?: string;
      };
      if (body.senderId && body.senderId === CLIENT_SYNC_ID) return;
      void pullIfNewer(body.updatedAt);
    })
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'cmms_state',
        filter: `id=eq.${REMOTE_ROW_ID}`,
      },
      (payload) => {
        if (disposed || supabaseAdapter.hasPendingSaves()) return;
        const row = (payload.new || {}) as { payload?: unknown; updated_at?: unknown };
        const remoteUpdatedAt =
          typeof row.updated_at === 'string' ? row.updated_at : undefined;
        const remoteMs = parseIsoMs(remoteUpdatedAt);
        if (remoteMs > 0 && remoteMs <= supabaseAdapter.getLastKnownUpdatedAtMs() + 200) {
          return;
        }
        if (row.payload && typeof row.payload === 'object') {
          const normalized = normalizeDatabase(row.payload as Partial<CmmsDatabase>);
          if (
            parseIsoMs(normalized.updatedAt) >
              supabaseAdapter.getLastKnownUpdatedAtMs() + 200 ||
            remoteMs > supabaseAdapter.getLastKnownUpdatedAtMs() + 200
          ) {
            void pullIfNewer(remoteUpdatedAt || normalized.updatedAt);
            return;
          }
        }
        void pullIfNewer(remoteUpdatedAt);
      }
    )
    .subscribe();

  supabaseAdapter.setRealtimeChannel(channel);

  let localTabChannel: BroadcastChannel | null = null;
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      localTabChannel = new BroadcastChannel(LOCAL_TAB_CHANNEL);
      localTabChannel.onmessage = (event) => {
        if (disposed) return;
        const data = (event.data && typeof event.data === 'object' ? event.data : {}) as {
          senderId?: string;
          updatedAt?: string;
        };
        if (data.senderId === CLIENT_SYNC_ID) return;
        void pullIfNewer(data.updatedAt);
      };
    } catch {
      localTabChannel = null;
    }
  }

  const handleFocusOrVisible = () => {
    if (document.visibilityState === 'hidden') return;
    void pullIfNewer();
  };

  window.addEventListener('focus', handleFocusOrVisible);
  document.addEventListener('visibilitychange', handleFocusOrVisible);

  const pollTimer = window.setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    void pullIfNewer();
  }, 8000);

  return () => {
    disposed = true;
    supabaseAdapter.setRealtimeChannel(null);
    window.clearInterval(pollTimer);
    window.removeEventListener('focus', handleFocusOrVisible);
    document.removeEventListener('visibilitychange', handleFocusOrVisible);
    if (localTabChannel) {
      localTabChannel.close();
    }
    void supabase.removeChannel(channel);
  };
}

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function saveThemePreference(theme: 'light' | 'dark'): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore storage errors
  }
}
