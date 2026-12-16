import { GoogleSheetLink, GoogleSheetTargetModule } from '../types/cmms';
import { getApiCandidateUrls, getSavedApiBaseUrl, isKnownStaticHost } from './apiOrigin';
import { getSupabaseClient } from './supabaseClient';

export interface SheetPullResponse {
  ok: boolean;
  moduleResolved: string;
  processed: number;
  created: number;
  updated: number;
  summary: string;
  syncedAt: string;
}

export const OPEN_SHEETS_AUTOSYNC_EVENT = 'tristellar:open-sheets-autosync';

export function dispatchOpenSheetsAutoSync(detail?: {
  moduleTarget?: GoogleSheetTargetModule;
  link?: GoogleSheetLink | null;
}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(OPEN_SHEETS_AUTOSYNC_EVENT, {
      detail: detail || {},
    })
  );
}

export async function pullGoogleSheetNow(params: {
  sheetUrl: string;
  csvUrl?: string;
  moduleTarget?: string;
  sheetName?: string;
}): Promise<SheetPullResponse> {
  const supabase = getSupabaseClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Sign in to CMMS first before syncing Google Sheets.');
  }

  let serverErrorMsg: string | null = null;

  if (!isKnownStaticHost() || Boolean(getSavedApiBaseUrl())) {
    const candidates = getApiCandidateUrls('/api/sheets/pull');
    for (const endpoint of candidates) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(params),
        });
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) continue;
        const payload = (await res.json()) as SheetPullResponse & { error?: string };
        if (res.ok) {
          return payload;
        }
        serverErrorMsg = payload.error || `Sync failed (HTTP ${res.status}).`;
        // Fall through to Edge Function if Express lacks service/config
        if (res.status !== 404 && res.status !== 500) {
          throw new Error(serverErrorMsg);
        }
      } catch (err) {
        if (err instanceof Error && serverErrorMsg && err.message === serverErrorMsg) {
          throw err;
        }
      }
    }
  }

  const { data, error } = await supabase.functions.invoke('sheets-sync', {
    body: {
      mode: 'pull',
      ...params,
    },
  });

  if (error) {
    throw new Error(
      serverErrorMsg ||
        error.message ||
        'Google Sheet pull failed. Deploy the "sheets-sync" Edge Function or run on the hosted server.'
    );
  }
  const result = data as (SheetPullResponse & { error?: string }) | null;
  if (!result || result.error) {
    throw new Error(result?.error || serverErrorMsg || 'Google Sheet pull failed.');
  }
  return result;
}
