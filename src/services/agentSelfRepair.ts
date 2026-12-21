import type {
  AgentChatResponse,
  AgentErrorCategory,
  AgentSelfRepairReport,
} from '../types/cmms';
import {
  getSavedApiBaseUrl,
  isKnownStaticHost,
  normalizeApiBaseUrl,
  saveApiBaseUrl,
} from './apiOrigin';
import { getSupabaseClient } from './supabaseClient';

export interface AnalyzedAgentError {
  category: AgentErrorCategory;
  diagnosis: string;
  fixHint: string;
}

export function analyzeAgentError(rawError: string): AnalyzedAgentError {
  const msg = (rawError || '').trim();
  const lower = msg.toLowerCase();

  if (
    lower.includes('empty response') ||
    lower.includes('empty reply') ||
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('timeout')
  ) {
    return {
      category: 'transient_model',
      diagnosis:
        'The AI model experienced temporary high demand or returned an incomplete response.',
      fixHint:
        'Switch to an alternate model, compact conversation history, and retry automatically.',
    };
  }

  if (
    lower.includes('gemini_api_key is missing') ||
    lower.includes('anthropic_api_key') ||
    lower.includes('credit balance') ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('secret is not configured') ||
    lower.includes('supabase is not configured') ||
    lower.includes('gemini api authentication failed') ||
    lower.includes('anthropic api') ||
    lower.includes('bound service account') ||
    lower.includes('deleted or disabled') ||
    lower.includes('unauthenticated') ||
    lower.includes('settings > secrets')
  ) {
    return {
      category: 'configuration',
      diagnosis:
        lower.includes('credit balance')
          ? 'The Anthropic Claude account has no remaining API billing credits ($0.00).'
          : lower.includes('service account') || lower.includes('deleted or disabled')
          ? 'The Gemini API key in Settings > Secrets is bound to a deleted or disabled Google Cloud service account.'
          : 'The backend or Edge Function needs an active GEMINI_API_KEY or ANTHROPIC_API_KEY secret.',
      fixHint:
        lower.includes('credit balance')
          ? 'Add billing credits in platform.claude.com/settings/billing or provide an active GEMINI_API_KEY in Settings > Secrets.'
          : 'Update GEMINI_API_KEY or add ANTHROPIC_API_KEY in Settings > Secrets (hosted server) or Supabase Edge Function Secrets (agent-chat).',
    };
  }

  if (
    lower.includes('401') ||
    lower.includes('unauthorized') ||
    lower.includes('jwt') ||
    lower.includes('session') ||
    lower.includes('authentication')
  ) {
    return {
      category: 'auth',
      diagnosis:
        'Your operator authentication session token expired or was rejected.',
      fixHint:
        'Refresh the Supabase operator session token or sign out and back in.',
    };
  }

  if (
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit')
  ) {
    return {
      category: 'quota',
      diagnosis:
        'Gemini API rate limit or quota was temporarily reached.',
      fixHint:
        'Wait 30–60 seconds before retrying, or verify your Gemini API billing/quota tier.',
    };
  }

  if (
    lower.includes('static host') ||
    lower.includes('edge function') ||
    lower.includes('unavailable') ||
    lower.includes('404') ||
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('cors')
  ) {
    return {
      category: 'routing',
      diagnosis:
        'The chat transport endpoint (/api/agent/chat or Edge Function agent-chat) could not be reached from this host.',
      fixHint:
        'Deploy the Supabase "agent-chat" Edge Function, open the hosted server URL, or connect a Hosted Backend Server URL.',
    };
  }

  if (lower.includes('tool') || lower.includes('cmms_state')) {
    return {
      category: 'tool_execution',
      diagnosis: 'A CMMS tool query or database update failed during execution.',
      fixHint:
        'Inspect CMMS records, repair mismatched IDs/dates, and retry the operation.',
    };
  }

  return {
    category: 'unknown',
    diagnosis: msg || 'An unexpected error interrupted the agent response.',
    fixHint: 'Verify session health, backend reachability, and retry with compacted context.',
  };
}

export async function probeApiHealth(baseUrl = ''): Promise<boolean> {
  const cleanBase = baseUrl ? normalizeApiBaseUrl(baseUrl) : '';
  const prefix = `${import.meta.env.BASE_URL || '/'}api/health`.replace(/\/{2,}/g, '/');
  const paths = cleanBase
    ? [`${cleanBase}/api/health`, `${cleanBase}${prefix}`]
    : Array.from(new Set([prefix, '/api/health']));

  for (const url of paths) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as { ok?: boolean };
        if (data?.ok) return true;
      }
    } catch {
      // ignore probe failure
    } finally {
      window.clearTimeout(timer);
    }
  }
  return false;
}

export interface SelfRepairResult {
  repaired: boolean;
  response?: AgentChatResponse;
  report: AgentSelfRepairReport;
  finalError?: string;
}

export async function runAgentSelfRepair(params: {
  rawError: string;
  currentModel?: string;
  onProgress?: (statusText: string) => void;
  retryOperation: (opts?: {
    compactHistoryLimit?: number;
    overrideModel?: 'gemini-3.5-flash-lite' | 'gemini-2.5-flash' | 'gemini-4-hydrogen';
  }) => Promise<AgentChatResponse>;
}): Promise<SelfRepairResult> {
  const { rawError, currentModel, onProgress, retryOperation } = params;
  const analysis = analyzeAgentError(rawError);
  const checksRun: string[] = [`Classified error as ${analysis.category}`];

  onProgress?.(`Analyzing error (${analysis.category}): ${analysis.diagnosis}`);

  // Strategy 1: Auth / expired token -> refresh Supabase session and retry
  if (analysis.category === 'auth' || analysis.category === 'unknown') {
    onProgress?.('Refreshing Supabase operator session...');
    try {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.auth.refreshSession();
      checksRun.push(
        !error && data.session?.access_token
          ? 'Refreshed Supabase session token'
          : 'Checked Supabase session (no refreshable session)'
      );
      if (!error && data.session?.access_token) {
        onProgress?.('Session refreshed — retrying agent request...');
        try {
          const response = await retryOperation();
          const report: AgentSelfRepairReport = {
            repaired: true,
            errorCategory: analysis.category,
            originalError: rawError,
            diagnosis: analysis.diagnosis,
            fixApplied: 'Refreshed expired Supabase session token and re-sent request.',
            checksRun,
          };
          return {
            repaired: true,
            response: { ...response, selfRepair: response.selfRepair ?? report },
            report,
          };
        } catch (retryErr) {
          checksRun.push(
            `Retry after session refresh failed: ${
              retryErr instanceof Error ? retryErr.message : 'Unknown error'
            }`
          );
        }
      }
    } catch {
      checksRun.push('Supabase session refresh unavailable');
    }
  }

  // Strategy 2: Routing / static host / broken saved URL -> probe & switch transport
  if (
    analysis.category === 'routing' ||
    analysis.category === 'configuration' ||
    analysis.category === 'unknown'
  ) {
    onProgress?.('Probing available backend & Edge Function routes...');
    const savedBase = getSavedApiBaseUrl();
    const envBase =
      typeof import.meta.env.VITE_API_BASE_URL === 'string'
        ? normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL)
        : '';

    let routeChanged = false;
    let routeFixDesc = '';

    if (savedBase) {
      const savedHealthy = await probeApiHealth(savedBase);
      checksRun.push(`Probed saved server ${savedBase}: ${savedHealthy ? 'healthy' : 'unreachable'}`);
      if (!savedHealthy) {
        saveApiBaseUrl('');
        routeChanged = true;
        routeFixDesc =
          'Cleared unreachable custom Backend Server URL to fall back to default route / Supabase Edge Function.';
      }
    }

    if (!routeChanged && isKnownStaticHost() && envBase && envBase !== savedBase) {
      const envHealthy = await probeApiHealth(envBase);
      checksRun.push(`Probed configured VITE_API_BASE_URL: ${envHealthy ? 'healthy' : 'unreachable'}`);
      if (envHealthy) {
        saveApiBaseUrl(envBase);
        routeChanged = true;
        routeFixDesc = `Switched API transport to healthy backend (${envBase}).`;
      }
    }

    if (!routeChanged && !isKnownStaticHost()) {
      const localHealthy = await probeApiHealth();
      checksRun.push(`Probed same-origin /api/health: ${localHealthy ? 'healthy' : 'unavailable'}`);
    }

    if (routeChanged) {
      onProgress?.('Route repaired — retrying agent request...');
      try {
        const response = await retryOperation({ compactHistoryLimit: 6 });
        const report: AgentSelfRepairReport = {
          repaired: true,
          errorCategory: analysis.category,
          originalError: rawError,
          diagnosis: analysis.diagnosis,
          fixApplied: routeFixDesc,
          checksRun,
        };
        return {
          repaired: true,
          response: { ...response, selfRepair: response.selfRepair ?? report },
          report,
        };
      } catch (retryErr) {
        checksRun.push(
          `Retry after route repair failed: ${
            retryErr instanceof Error ? retryErr.message : 'Unknown error'
          }`
        );
      }
    }
  }

  // Strategy 3: Transient model demand / empty response -> switch model + backoff + compact history + retry
  if (analysis.category === 'transient_model' || analysis.category === 'tool_execution') {
    const alternateModel =
      currentModel === 'gemini-3.5-flash-lite'
        ? 'gemini-2.5-flash'
        : 'gemini-3.5-flash-lite';
    onProgress?.(
      `Retrying with ${alternateModel} and compacted conversation context...`
    );
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    checksRun.push(
      `Switched to ${alternateModel} and compacted history to last 4 turns`
    );
    try {
      const response = await retryOperation({
        compactHistoryLimit: 4,
        overrideModel: alternateModel,
      });
      const report: AgentSelfRepairReport = {
        repaired: true,
        errorCategory: analysis.category,
        originalError: rawError,
        diagnosis: analysis.diagnosis,
        fixApplied: `Switched to ${alternateModel} with compacted history and completed request.`,
        checksRun,
      };
      return {
        repaired: true,
        response: { ...response, selfRepair: response.selfRepair ?? report },
        report,
      };
    } catch (retryErr) {
      checksRun.push(
        `Retry with ${alternateModel} failed: ${
          retryErr instanceof Error ? retryErr.message : 'Unknown error'
        }`
      );
    }
  }

  if (analysis.category === 'quota') {
    checksRun.push('Paused automatic retry to avoid additional 429 quota consumption');
  }

  return {
    repaired: false,
    finalError: rawError,
    report: {
      repaired: false,
      errorCategory: analysis.category,
      originalError: rawError,
      diagnosis: analysis.diagnosis,
      fixApplied: analysis.fixHint,
      checksRun,
    },
  };
}
