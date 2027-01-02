import {
  Asset,
  AssetBundle,
  ConsumableItem,
  DisposalKeepItem,
  SoftwareLicense,
} from '../types/cmms';

export const DEFECTIVE_AUTO_TRASH_DAYS = 90;

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isReturnOverdue(
  custodyStatus?: 'available' | 'checked_out',
  expectedReturnDate?: string
): boolean {
  if (custodyStatus !== 'checked_out' || !expectedReturnDate) return false;
  const target = expectedReturnDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) return false;
  return target < getTodayIsoDate();
}

export function getOverdueDays(expectedReturnDate?: string): number {
  if (!expectedReturnDate) return 0;
  const target = expectedReturnDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) return 0;
  const todayMs = Date.parse(`${getTodayIsoDate()}T00:00:00`);
  const targetMs = Date.parse(`${target}T00:00:00`);
  const diff = Math.floor((todayMs - targetMs) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}

export function countOverdueAssets(assets: Asset[]): number {
  return assets.filter((a) => isReturnOverdue(a.custodyStatus, a.expectedReturnDate)).length;
}

export function countOverdueBundles(bundles: AssetBundle[]): number {
  return bundles.filter((b) => isReturnOverdue(b.custodyStatus, b.expectedReturnDate)).length;
}

export function getLicenseRenewalState(renewalDate?: string): {
  daysUntil: number | null;
  status: 'ok' | 'expiring' | 'expired' | 'none';
} {
  if (!renewalDate) return { daysUntil: null, status: 'none' };
  const target = renewalDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) return { daysUntil: null, status: 'none' };
  const todayMs = Date.parse(`${getTodayIsoDate()}T00:00:00`);
  const targetMs = Date.parse(`${target}T00:00:00`);
  const daysUntil = Math.round((targetMs - todayMs) / (1000 * 60 * 60 * 24));
  if (daysUntil < 0) return { daysUntil, status: 'expired' };
  if (daysUntil <= 30) return { daysUntil, status: 'expiring' };
  return { daysUntil, status: 'ok' };
}

export function countExpiringLicenses(licenses: SoftwareLicense[] = []): {
  expiringSoon: number;
  expired: number;
  totalAlert: number;
} {
  let expiringSoon = 0;
  let expired = 0;
  for (const lic of licenses) {
    const state = getLicenseRenewalState(lic.renewalDate);
    if (state.status === 'expired') expired += 1;
    else if (state.status === 'expiring') expiringSoon += 1;
  }
  return { expiringSoon, expired, totalAlert: expiringSoon + expired };
}

export function isConsumableLowStock(item: ConsumableItem): boolean {
  return Number(item.quantity) <= Number(item.minThreshold);
}

export function countLowStockConsumables(items: ConsumableItem[] = []): number {
  return items.filter(isConsumableLowStock).length;
}

export function maskLicenseKey(key: string): string {
  const clean = (key || '').trim();
  if (!clean) return '—';
  if (clean.length <= 6) return '••••••';
  return `${'•'.repeat(Math.min(14, clean.length - 4))}${clean.slice(-4)}`;
}

function parseIsoDayMs(value?: string): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  const parsed = isoMatch
    ? Date.parse(`${isoMatch[1]}T00:00:00`)
    : Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getDefectiveAgeDays(item: DisposalKeepItem): number {
  const startMs = parseIsoDayMs(item.defectiveSince || item.turnoverDate);
  if (startMs === null) return 0;
  const todayMs = Date.parse(`${getTodayIsoDate()}T00:00:00`);
  const diff = Math.floor((todayMs - startMs) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}

export function canMoveDisposalItemToTrash(item: DisposalKeepItem): boolean {
  return item.status === 'Defective' && Boolean(item.isUnrepairable);
}

export function applyAutoTrashToDisposalItems(items: DisposalKeepItem[]): {
  items: DisposalKeepItem[];
  changed: boolean;
  autoTrashedCount: number;
} {
  let changed = false;
  let autoTrashedCount = 0;
  const nowIso = new Date().toISOString();

  const next = items.map((item) => {
    if (item.status !== 'Defective') return item;
    const ageDays = getDefectiveAgeDays(item);
    if (ageDays >= DEFECTIVE_AUTO_TRASH_DAYS) {
      changed = true;
      autoTrashedCount += 1;
      return {
        ...item,
        status: 'Disposed' as const,
        isUnrepairable: true,
        autoTrashed: true,
        trashedAt: item.trashedAt || nowIso,
        trashReason:
          item.trashReason ||
          `Auto-disposed: Defective for 3+ months (${ageDays} days)`,
      };
    }
    return item;
  });

  return { items: next, changed, autoTrashedCount };
}

export function isAssetBadAndDown(asset: Asset): boolean {
  return asset.condition === 'BAD' && asset.operationalStatus === 'DOWN';
}
