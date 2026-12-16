import type { GoogleSheetTargetModule } from '../types/cmms.ts';

export const MODULE_TARGET_LABELS: Record<GoogleSheetTargetModule, string> = {
  helpdesk: 'Helpdesk Report',
  maintenance: 'Preventive Maint.',
  assets: 'Asset Registry',
  comms: 'IT Comms Hub',
  dashboard: 'Dashboard Only',
};

export const MODULE_TARGET_OPTIONS: {
  value: GoogleSheetTargetModule;
  label: string;
}[] = [
  { value: 'helpdesk', label: 'Helpdesk Report (+ Dashboard)' },
  { value: 'maintenance', label: 'Preventive Maint. (+ Dashboard)' },
  { value: 'assets', label: 'Asset Registry (+ Dashboard)' },
  { value: 'comms', label: 'IT Comms Hub (+ Dashboard)' },
  { value: 'dashboard', label: 'Dashboard Quick Links Only' },
];

export type SheetSyncTarget = GoogleSheetTargetModule | 'parts' | 'auto';

export function normalizeGoogleSheetUrl(raw: string): {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: '', error: 'Please enter a Google Sheets URL.' };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: '',
        error: 'Only http:// or https:// spreadsheet links are allowed.',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        valid: false,
        normalizedUrl: '',
        error: 'Please enter a valid web URL (e.g. https://docs.google.com/spreadsheets/...).',
      };
    }
    return { valid: true, normalizedUrl: parsed.toString() };
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Invalid URL format. Paste the full Google Sheets link.',
    };
  }
}

export function extractSheetMeta(url: string): { sheetId?: string; gid?: string } {
  try {
    const parsed = new URL(url);
    const idMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    const gidFromQuery = parsed.searchParams.get('gid');
    const gidFromHash = parsed.hash.match(/gid=(\d+)/)?.[1];
    return {
      sheetId: idMatch?.[1],
      gid: gidFromQuery || gidFromHash || undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Converts a standard Google Sheets URL (or published CSV URL) into a safe CSV download URL.
 * Strictly validates that the host is docs.google.com under /spreadsheets/.
 */
export function buildGoogleSheetCsvExportUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;
    if (!parsed.pathname.startsWith('/spreadsheets/')) return null;

    if (
      parsed.pathname.includes('/pub') &&
      (parsed.searchParams.get('output') === 'csv' || parsed.searchParams.get('single') === 'true')
    ) {
      parsed.searchParams.set('output', 'csv');
      return parsed.toString();
    }

    const meta = extractSheetMeta(parsed.toString());
    if (!meta.sheetId) return null;
    const exportUrl = new URL(
      `https://docs.google.com/spreadsheets/d/${meta.sheetId}/export`
    );
    exportUrl.searchParams.set('format', 'csv');
    if (meta.gid) {
      exportUrl.searchParams.set('gid', meta.gid);
    }
    return exportUrl.toString();
  } catch {
    return null;
  }
}
