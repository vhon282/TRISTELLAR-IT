import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type Content,
  type FunctionDeclaration,
  GoogleGenAI,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AgentChatId,
  AgentExecutedAction,
  ChatChannel,
  DeltaSeverity,
  ItNote,
  NoteCategory,
  OnlinePresenceUser,
  TeamChatMessage,
} from './src/types/cmms.ts';
import { matchHardwarePhotoLocally } from './src/utils/assetPhotos.ts';
import { buildGoogleSheetCsvExportUrl } from './src/utils/googleSheets.ts';
import { applySheetRowsToCmmsPayload } from './src/utils/sheetSyncMapper.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SUPABASE_URL = (
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  ''
).trim();
const SUPABASE_CLIENT_KEY = (
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  ''
).trim();
const SUPABASE_SERVICE_ROLE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY || ''
).trim();
const MONITOR_SYNC_SECRET = (process.env.MONITOR_SYNC_SECRET || '').trim();
const MONITOR_STATE_ID = 'cmms_default';

const isValidSupabaseUrl =
  Boolean(SUPABASE_URL) &&
  /^https?:\/\//i.test(SUPABASE_URL) &&
  !SUPABASE_URL.includes('your-project-id');

const serverSupabase: SupabaseClient | null =
  isValidSupabaseUrl && SUPABASE_CLIENT_KEY
    ? createClient(SUPABASE_URL, SUPABASE_CLIENT_KEY, {
        auth: { persistSession: false },
      })
    : null;

const serviceRoleSupabase: SupabaseClient | null =
  isValidSupabaseUrl && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false },
      })
    : null;

function createUserScopedSupabase(accessToken: string): SupabaseClient | null {
  if (!isValidSupabaseUrl || !SUPABASE_CLIENT_KEY) return null;
  return createClient(SUPABASE_URL, SUPABASE_CLIENT_KEY, {
    auth: { persistSession: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

function constantTimeMatch(expected: string, actual: string): boolean {
  if (!expected || !actual) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

interface RawDeltaCandidate {
  sourceKey: string;
  sourceTable: string;
  sourceId: string;
  changedAt: string;
  excerpt: Record<string, unknown>;
}

function isMissingRelationError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function normalizeAgentNoteCategory(raw: unknown): NoteCategory {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  switch (key) {
    case 'runbook':
      return 'Runbook';
    case 'incident':
      return 'Incident';
    case 'maintenance':
      return 'Maintenance';
    case 'config':
      return 'Config';
    default:
      return 'Handover';
  }
}

function summarizeCmmsStateRow(row: Record<string, unknown>, changedAt: string): RawDeltaCandidate {
  const payload = (row.payload && typeof row.payload === 'object'
    ? row.payload
    : {}) as Record<string, unknown>;
  const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
  const tasks = Array.isArray(payload.maintenanceTasks)
    ? (payload.maintenanceTasks as Record<string, unknown>[])
    : [];
  const parts = Array.isArray(payload.spareParts)
    ? (payload.spareParts as Record<string, unknown>[])
    : [];
  const tickets = Array.isArray(payload.helpdeskTickets)
    ? (payload.helpdeskTickets as Record<string, unknown>[])
    : [];
  const vouchers = Array.isArray(payload.wifiVouchers)
    ? (payload.wifiVouchers as Record<string, unknown>[])
    : [];

  const downOrDegradedAssets = assets
    .filter((a) => {
      const status = String(a.operationalStatus || '');
      return status === 'DOWN' || status === 'DEGRADED' || status === 'MAINTENANCE';
    })
    .slice(0, 8)
    .map((a) => ({
      assetCode: a.assetCode,
      equipmentName: a.equipmentName,
      branch: a.branchLocation,
      status: a.operationalStatus,
      condition: a.condition,
    }));

  const urgentParts = parts
    .filter((p) => Boolean(p.isUrgent) || Number(p.stockLeft ?? 0) === 0)
    .slice(0, 8)
    .map((p) => ({
      item: p.item,
      stockLeft: p.stockLeft,
      requestQuantity: p.requestQuantity,
      isUrgent: p.isUrgent,
    }));

  const openTickets = tickets
    .filter((t) => {
      const st = String(t.status || '').toLowerCase();
      return st && st !== 'done' && st !== 'resolved' && st !== 'closed';
    })
    .slice(0, 6)
    .map((t) => ({
      ticketNo: t.ticketNo,
      branch: t.branchLocation,
      category: t.category,
      description: String(t.description || '').slice(0, 120),
      status: t.status,
    }));

  const pendingPmCount = tasks.filter((t) => String(t.status || '') === 'Pending').length;
  const usedVoucherCount = vouchers.filter((v) => String(v.status || '') === 'Used').length;

  return {
    sourceKey: `cmms_state:1:${changedAt}`,
    sourceTable: 'cmms_state',
    sourceId: '1',
    changedAt,
    excerpt: {
      snapshotUpdatedAt: changedAt,
      totalAssets: assets.length,
      downOrDegradedAssets,
      urgentPartsCount: urgentParts.length,
      urgentParts,
      openHelpdeskCount: openTickets.length,
      openTickets,
      pendingPmCount,
      usedVoucherCount,
    },
  };
}

async function collectDeltasSince(
  client: SupabaseClient,
  watermarkIso: string
): Promise<RawDeltaCandidate[]> {
  const specs: Array<{
    table: string;
    timestampCol: string;
    selectCols: string;
    limit: number;
  }> = [
    {
      table: 'wifi_voucher_submissions',
      timestampCol: 'submitted_at',
      selectCols:
        'id, voucher_code, full_name, employee_number, user_group, department, branch_location, device_type, alias, submitted_at',
      limit: 15,
    },
    {
      table: 'team_chat_messages',
      timestampCol: 'created_at',
      selectCols: 'id, channel, sender, sender_role, content, asset_code, branch_location, created_at',
      limit: 15,
    },
    {
      table: 'it_notes',
      timestampCol: 'updated_at',
      selectCols: 'id, title, content, category, branch_location, asset_code, author, pinned, updated_at',
      limit: 15,
    },
    {
      table: 'assets',
      timestampCol: 'updated_at',
      selectCols:
        'id, asset_code, equipment_name, category, branch_location, assigned_to, condition, operational_status, notes, updated_at',
      limit: 15,
    },
    {
      table: 'maintenance_tasks',
      timestampCol: 'updated_at',
      selectCols:
        'id, asset_code, equipment_name, branch_location, quarter, year, technician, status, result_condition, set_asset_status_to, remarks, updated_at',
      limit: 15,
    },
    {
      table: 'helpdesk_tickets',
      timestampCol: 'updated_at',
      selectCols:
        'id, ticket_no, date, branch_location, department, category, description, attended_by, status, remarks, updated_at',
      limit: 15,
    },
    {
      table: 'spare_parts',
      timestampCol: 'updated_at',
      selectCols: 'id, item, type, request_quantity, stock_left, is_urgent, from_jack, notes, updated_at',
      limit: 15,
    },
    {
      table: 'disposal_items',
      timestampCol: 'updated_at',
      selectCols: 'id, model, brand, status, from_branch, asset_tag, equipment_type, qty, updated_at',
      limit: 15,
    },
    {
      table: 'cmms_state',
      timestampCol: 'updated_at',
      selectCols: 'id, payload, updated_at',
      limit: 1,
    },
  ];

  const results = await Promise.all(
    specs.map(async (spec) => {
      const { data, error } = await client
        .from(spec.table)
        .select(spec.selectCols)
        .gt(spec.timestampCol, watermarkIso)
        .order(spec.timestampCol, { ascending: false })
        .limit(spec.limit);

      if (error) {
        if (isMissingRelationError(error)) {
          return [] as RawDeltaCandidate[];
        }
        throw new Error(`Failed querying ${spec.table}: ${error.message}`);
      }

      if (!Array.isArray(data) || data.length === 0) {
        return [] as RawDeltaCandidate[];
      }

      return data.map((rawRow) => {
        const row = rawRow as unknown as Record<string, unknown>;
        const changedAt = String(row[spec.timestampCol] || new Date().toISOString());
        if (spec.table === 'cmms_state') {
          return summarizeCmmsStateRow(row, changedAt);
        }
        const sourceId = String(row.id || '');
        const cleanExcerpt: Record<string, unknown> = { ...row };
        if (typeof cleanExcerpt.content === 'string') {
          cleanExcerpt.content = cleanExcerpt.content.slice(0, 400);
        }
        if (typeof cleanExcerpt.notes === 'string') {
          cleanExcerpt.notes = cleanExcerpt.notes.slice(0, 300);
        }
        return {
          sourceKey: `${spec.table}:${sourceId}:${changedAt}`,
          sourceTable: spec.table,
          sourceId,
          changedAt,
          excerpt: cleanExcerpt,
        };
      });
    })
  );

  return results
    .flat()
    .sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime())
    .slice(0, 25);
}

class GeminiAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiAuthError';
  }
}

class GeminiQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiQuotaError';
  }
}

function getValidatedGeminiApiKey(): string {
  const raw =
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    '';
  const apiKey = raw.trim().replace(/^['"]|['"]$/g, '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiAuthError(
      'GEMINI_API_KEY is missing or empty on the server. Add a valid Gemini API key in Settings > Secrets.'
    );
  }
  return apiKey;
}

function sanitizeGeminiErrorDetail(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const e = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = e.status ?? e.code;
  const rawMsg = String(e.message || '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]')
    .replace(/AQ\.[0-9A-Za-z._-]{10,}/g, '[redacted]')
    .replace(/sk-ant-[0-9A-Za-z._-]{10,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract structured Google RPC error fields if the SDK wrapped a JSON response body
  const jsonStart = rawMsg.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMsg.slice(jsonStart)) as {
        error?: {
          code?: number;
          message?: string;
          status?: string;
          details?: Array<{ reason?: string; metadata?: Record<string, string> }>;
        };
      };
      const rpcErr = parsed?.error;
      if (rpcErr) {
        const rpcCode = rpcErr.code || status;
        const rpcStatus = rpcErr.status || '';
        const rpcReason = rpcErr.details?.find((d) => d.reason)?.reason || '';
        const rpcMsg = (rpcErr.message || '').trim();
        const parts = [
          rpcCode ? `HTTP ${rpcCode}` : '',
          rpcStatus,
          rpcReason,
          rpcMsg,
        ].filter(Boolean);
        if (parts.length > 0) return parts.join(' · ').slice(0, 360);
      }
    } catch {
      // fall through to plain-text sanitization
    }
  }

  const shortMsg = rawMsg.slice(0, 360);
  if (status && shortMsg) return `HTTP ${status}: ${shortMsg}`;
  if (status) return `HTTP ${status}`;
  return shortMsg;
}

function isGeminiAuthFailure(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = Number(e.status ?? e.code ?? 0);
  const msg = String(e.message || '');
  const lower = msg.toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    msg.includes('API key not valid') ||
    msg.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('PERMISSION_DENIED') ||
    lower.includes('bound service account') ||
    lower.includes('deleted or disabled')
  );
}

function isGeminiQuotaExceeded(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = Number(e.status ?? e.code ?? 0);
  const msg = String(e.message || '').toLowerCase();
  return (
    status === 429 ||
    msg.includes('resource_exhausted') ||
    msg.includes('exceeded your current quota') ||
    msg.includes('quota')
  );
}

function isGeminiTransientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = Number(e.status ?? e.code ?? 0);
  const msg = String(e.message || '').toLowerCase();
  return (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('try again later') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('abort')
  );
}

const MODEL_COOLDOWN_MS = 15 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

function isGeminiCapacityError(err: unknown): boolean {
  return isGeminiTransientError(err) || isGeminiQuotaExceeded(err);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const DEFAULT_FAST_MODEL = 'gemini-3.5-flash-lite';
const MODEL_FALLBACK_ORDER = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-4-hydrogen',
] as const;

function getModelThinkingConfig(model: string): Record<string, unknown> {
  if (model === 'gemini-3.5-flash-lite') {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } };
  }
  if (model === 'gemini-4-hydrogen') {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}

function createScopedTimeoutSignal(
  timeoutMs: number,
  parentSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const clampedMs = Math.max(1500, timeoutMs);
  const timer = setTimeout(() => {
    controller.abort(new Error(`Gemini request timed out after ${Math.round(clampedMs / 1000)}s.`));
  }, clampedMs);

  const onParentAbort = () => {
    controller.abort(parentSignal?.reason ?? new Error('Client disconnected.'));
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      onParentAbort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
  };
}

async function runGeminiWithRetryAndFallback<T>(
  primaryModel: string,
  invoke: (model: string) => Promise<T>,
  shouldStop?: () => boolean
): Promise<T> {
  const now = Date.now();
  const normalizedPrimary =
    primaryModel === 'gemini-3.1-flash-lite' ? DEFAULT_FAST_MODEL : primaryModel;
  const uniqueOrder = Array.from(new Set([normalizedPrimary, ...MODEL_FALLBACK_ORDER]));
  const healthy = uniqueOrder.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
  const cooled = uniqueOrder.filter((m) => (modelCooldownUntil.get(m) ?? 0) > now);
  // Prefer healthy models first; if all are in cooldown, try once in priority order
  const orderedModels = healthy.length > 0 ? healthy : uniqueOrder.slice(0, 2);
  const primaryInCooldown = cooled.includes(normalizedPrimary);

  const attempts = orderedModels.map((model, idx) => ({
    model,
    delayBeforeMs: idx === 0 ? 0 : 150,
  }));

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    if (shouldStop?.()) {
      throw lastErr ?? new Error('Agent request cancelled or timed out.');
    }
    const { model, delayBeforeMs } = attempts[i];
    if (delayBeforeMs > 0) {
      await sleepMs(delayBeforeMs);
    }
    try {
      const result = await invoke(model);
      if (model === normalizedPrimary && primaryInCooldown) {
        modelCooldownUntil.delete(normalizedPrimary);
      }
      return result;
    } catch (err) {
      if (isGeminiAuthFailure(err)) {
        const detail = sanitizeGeminiErrorDetail(err);
        const lowerDetail = detail.toLowerCase();
        const hint =
          lowerDetail.includes('service account') || lowerDetail.includes('deleted or disabled')
            ? 'Gemini API key authentication failed because its bound Google Cloud service account is deleted or disabled. Replace GEMINI_API_KEY in Settings > Secrets.'
            : 'Gemini API authentication failed (check GEMINI_API_KEY and Generative Language API status in Settings > Secrets).';
        throw new GeminiAuthError(`${hint}${detail ? ` Upstream: ${detail}` : ''}`);
      }
      lastErr = err;
      if (isGeminiCapacityError(err)) {
        modelCooldownUntil.set(model, Date.now() + MODEL_COOLDOWN_MS);
      }
      if (isGeminiQuotaExceeded(err)) {
        // Avoid hammering the same model/key when quota is exhausted; only try an untried alternate model once
        const nextUnusedModel = attempts.slice(i + 1).find((a) => a.model !== model);
        const msgLower = String((err as { message?: unknown })?.message || '').toLowerCase();
        if (!nextUnusedModel || msgLower.includes('exceeded your current quota')) {
          throw new GeminiQuotaError(
            'Gemini API rate limit or quota reached (429 RESOURCE_EXHAUSTED). Wait a minute before retrying, or check your Gemini API quota and billing details in Google AI Studio.'
          );
        }
        continue;
      }
      if (!isGeminiTransientError(err) || i === attempts.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

const cachedGeminiClients = new Map<string, GoogleGenAI>();

function getSharedGeminiClient(apiKey: string): GoogleGenAI {
  const existing = cachedGeminiClients.get(apiKey);
  if (existing) return existing;
  const created = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedGeminiClients.set(apiKey, created);
  return created;
}

async function generateGeminiContentWithGuardrails(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const apiKey = getValidatedGeminiApiKey();
  const ai = getSharedGeminiClient(apiKey);

  const primaryModel = typeof params.model === 'string' ? params.model : DEFAULT_FAST_MODEL;
  return runGeminiWithRetryAndFallback(primaryModel, (model) => {
    const { signal, cleanup } = createScopedTimeoutSignal(15_000);
    return ai.models
      .generateContent({
        ...params,
        model,
        config: {
          ...(params.config || {}),
          abortSignal: signal,
          ...getModelThinkingConfig(model),
        },
      })
      .finally(cleanup);
  });
}

class AnthropicApiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'AnthropicApiError';
    this.status = status;
  }
}

const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_DEFAULT_VERSION = '2026-10-21';

function getAnthropicApiKey(): string {
  const raw = process.env.ANTHROPIC_API_KEY || '';
  return raw.trim().replace(/^['"]|['"]$/g, '').trim();
}

function getAnthropicModelCandidates(): string[] {
  const configured = (process.env.ANTHROPIC_MODEL || '').trim();
  const base = [configured, 'claude-opus-5-5', 'claude-sonnet-4-5'].filter(Boolean);
  return Array.from(new Set(base));
}

function redactSecretTokens(input: string): string {
  return String(input || '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]')
    .replace(/AQ\.[0-9A-Za-z._-]{10,}/g, '[redacted]')
    .replace(/sk-ant-[0-9A-Za-z._-]{10,}/g, '[redacted]')
    .replace(/imp_[0-9A-Za-z._-]{10,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
}

const IMPULSE_INFER_URL = 'https://inference.impulselabs.ai/infer';

function getImpulseApiKey(): string {
  const raw = process.env.IMPULSE_API_KEY || '';
  return raw.trim().replace(/^['"]|['"]$/g, '').trim();
}

async function runImpulsePrediction(params: {
  deploymentId?: string;
  inputs: Record<string, unknown>;
  abortSignal?: AbortSignal;
}): Promise<{ ok: boolean; status: number; data?: unknown; error?: string; deploymentId?: string }> {
  const apiKey = getImpulseApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 500,
      error:
        'IMPULSE_API_KEY is not configured on this server. Add it in Settings > Secrets (and optionally set IMPULSE_DEPLOYMENT_ID).',
    };
  }
  const deploymentId = (params.deploymentId || process.env.IMPULSE_DEPLOYMENT_ID || '').trim();
  if (!deploymentId) {
    return {
      ok: false,
      status: 400,
      error:
        'No deployment_id provided. Pass deploymentId or set IMPULSE_DEPLOYMENT_ID in Settings > Secrets.',
    };
  }
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(deploymentId)) {
    return { ok: false, status: 400, error: 'Invalid Impulse deployment_id format.' };
  }
  if (!params.inputs || typeof params.inputs !== 'object' || Array.isArray(params.inputs)) {
    return { ok: false, status: 400, error: 'inputs must be a JSON object of feature values.' };
  }
  const serialized = JSON.stringify({ deployment_id: deploymentId, inputs: params.inputs });
  if (serialized.length > 32_768) {
    return { ok: false, status: 400, error: 'Inference payload is too large (max 32 KB).' };
  }

  const { signal, cleanup } = createScopedTimeoutSignal(12_000, params.abortSignal);
  try {
    const resp = await fetch(IMPULSE_INFER_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: serialized,
      signal,
    });
    const rawText = await resp.text();
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = rawText.slice(0, 500);
    }
    if (!resp.ok) {
      const upstreamErr =
        parsed && typeof parsed === 'object' && 'error' in (parsed as Record<string, unknown>)
          ? String((parsed as Record<string, unknown>).error)
          : typeof parsed === 'string' && parsed
          ? parsed
          : rawText.slice(0, 260) || `HTTP ${resp.status}`;
      const status = resp.status === 401 || resp.status === 403 ? 401 : resp.status;
      return {
        ok: false,
        status,
        deploymentId,
        error: `Impulse API error (HTTP ${resp.status}): ${redactSecretTokens(upstreamErr)}`,
      };
    }
    return { ok: true, status: 200, deploymentId, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      deploymentId,
      error: redactSecretTokens(
        err instanceof Error ? err.message : 'Impulse inference request failed.'
      ),
    };
  } finally {
    cleanup();
  }
}

function convertGeminiSchemaToJsonSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }
  const src = schema as Record<string, unknown>;
  const rawType = typeof src.type === 'string' ? src.type.toLowerCase() : '';
  const out: Record<string, unknown> = {};
  if (rawType) {
    out.type = rawType;
  }
  if (typeof src.description === 'string') {
    out.description = src.description;
  }
  if (Array.isArray(src.enum)) {
    out.enum = src.enum;
  }
  if (Array.isArray(src.required)) {
    out.required = src.required;
  }
  if (src.properties && typeof src.properties === 'object') {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src.properties as Record<string, unknown>)) {
      props[k] = convertGeminiSchemaToJsonSchema(v);
    }
    out.properties = props;
  }
  if (src.items && typeof src.items === 'object') {
    out.items = convertGeminiSchemaToJsonSchema(src.items);
  }
  return out;
}

interface AnthropicToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

function toAnthropicTools(declarations: FunctionDeclaration[]): AnthropicToolDef[] {
  return declarations
    .filter((d) => Boolean(d.name))
    .map((d) => ({
      name: String(d.name),
      description: String(d.description || ''),
      input_schema: d.parameters
        ? convertGeminiSchemaToJsonSchema(d.parameters)
        : { type: 'object', properties: {} },
    }));
}

interface AnthropicContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
  source?: {
    type: 'base64';
    media_type: string;
    data: string;
  };
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

interface AnthropicResponsePayload {
  id?: string;
  model?: string;
  content?: AnthropicContentBlock[];
  stop_reason?: string;
  error?: { type?: string; message?: string };
}

async function runAnthropicAgentTurn(params: {
  apiKey: string;
  systemInstruction: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  userMessage: string;
  attachments: Array<{ mimeType: string; dataBase64: string }>;
  tools: AnthropicToolDef[];
  executeTool: (toolName: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  abortSignal?: AbortSignal;
  turnDeadlineMs?: number;
}): Promise<{ replyText: string; modelUsed: string; steps: number }> {
  const version = (process.env.ANTHROPIC_VERSION || ANTHROPIC_DEFAULT_VERSION).trim() || ANTHROPIC_DEFAULT_VERSION;
  const models = getAnthropicModelCandidates();
  const startedAt = Date.now();
  const deadlineMs = params.turnDeadlineMs ?? 38_000;

  const userContent: AnthropicContentBlock[] = [
    ...params.attachments.map((att) => ({
      type: 'image',
      source: {
        type: 'base64' as const,
        media_type: att.mimeType,
        data: att.dataBase64,
      },
    })),
    { type: 'text', text: params.userMessage },
  ];

  const messages: AnthropicMessage[] = [
    ...params.history
      .filter((h) => Boolean(h.text.trim()))
      .map((h) => ({
        role: (h.role === 'model' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: h.text,
      })),
    { role: 'user', content: userContent },
  ];

  let activeModel = models[0] || 'claude-opus-5-5';
  let finalReply = '';
  let steps = 0;

  for (let step = 0; step < 5; step++) {
    const budget = deadlineMs - (Date.now() - startedAt);
    if (params.abortSignal?.aborted || budget <= 2000) break;
    steps = step + 1;

    let resData: AnthropicResponsePayload | null = null;
    let lastErr: AnthropicApiError | null = null;

    for (let mi = 0; mi < models.length; mi++) {
      const candidate = models[mi];
      const stepBudget = Math.min(18_000, Math.max(2500, deadlineMs - (Date.now() - startedAt)));
      const { signal, cleanup } = createScopedTimeoutSignal(stepBudget, params.abortSignal);
      try {
        const resp = await fetch(ANTHROPIC_MESSAGES_URL, {
          method: 'POST',
          headers: {
            'x-api-key': params.apiKey,
            'anthropic-version': version,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: candidate,
            max_tokens: 1024,
            system: params.systemInstruction,
            messages,
            ...(params.tools.length > 0 ? { tools: params.tools } : {}),
          }),
          signal,
        });
        const rawText = await resp.text();
        let parsed: AnthropicResponsePayload = {};
        try {
          parsed = rawText ? (JSON.parse(rawText) as AnthropicResponsePayload) : {};
        } catch {
          parsed = {};
        }
        if (!resp.ok) {
          const upstreamMsg = redactSecretTokens(
            parsed?.error?.message || rawText.slice(0, 260) || `HTTP ${resp.status}`
          );
          const lower = upstreamMsg.toLowerCase();
          if (resp.status === 401 || resp.status === 403) {
            throw new AnthropicApiError(
              `Anthropic API authentication failed (check ANTHROPIC_API_KEY in Settings > Secrets). Upstream: ${upstreamMsg}`,
              401
            );
          }
          if (lower.includes('credit balance') || lower.includes('billing') || resp.status === 402) {
            throw new AnthropicApiError(
              `Anthropic API billing error: ${upstreamMsg}. Add credits at platform.claude.com/settings/billing or provide an active GEMINI_API_KEY.`,
              402
            );
          }
          if (resp.status === 429) {
            throw new AnthropicApiError(
              `Anthropic API rate limit reached: ${upstreamMsg}`,
              429
            );
          }
          const isModelNotFound = resp.status === 404 || lower.includes('not_found') || lower.includes('model');
          const isTransient = resp.status === 500 || resp.status === 502 || resp.status === 503 || resp.status === 529;
          lastErr = new AnthropicApiError(
            `Anthropic API error (HTTP ${resp.status}): ${upstreamMsg}`,
            resp.status
          );
          if ((isModelNotFound || isTransient) && mi < models.length - 1) {
            continue;
          }
          throw lastErr;
        }
        activeModel = parsed.model || candidate;
        resData = parsed;
        break;
      } catch (err) {
        if (err instanceof AnthropicApiError) {
          if (err.status === 401 || err.status === 402 || err.status === 403 || err.status === 429) {
            throw err;
          }
          lastErr = err;
          if (mi < models.length - 1) continue;
          throw err;
        }
        lastErr = new AnthropicApiError(
          redactSecretTokens(err instanceof Error ? err.message : 'Anthropic request failed.'),
          503
        );
        if (mi < models.length - 1) continue;
        throw lastErr;
      } finally {
        cleanup();
      }
    }

    if (!resData) {
      throw lastErr || new AnthropicApiError('Anthropic Claude did not return a response.', 503);
    }

    const blocks = Array.isArray(resData.content) ? resData.content : [];
    const textChunks = blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text!.trim())
      .filter(Boolean);
    const toolUses = blocks.filter((b) => b.type === 'tool_use' && Boolean(b.id && b.name));

    if (toolUses.length === 0) {
      finalReply = textChunks.join('\n\n').trim();
      break;
    }

    messages.push({ role: 'assistant', content: blocks });
    const toolResults: AnthropicContentBlock[] = [];
    for (const tu of toolUses.slice(0, 8)) {
      let output: Record<string, unknown>;
      try {
        output = await params.executeTool(
          String(tu.name),
          tu.input && typeof tu.input === 'object' ? tu.input : {}
        );
      } catch (toolErr) {
        output = {
          ok: false,
          error: toolErr instanceof Error ? toolErr.message : 'Tool execution failed.',
        };
      }
      toolResults.push({
        type: 'tool_result',
        tool_use_id: String(tu.id),
        content: JSON.stringify(output),
      });
    }
    messages.push({ role: 'user', content: toolResults });
    if (textChunks.length > 0) {
      finalReply = textChunks.join('\n\n').trim();
    }
  }

  return {
    replyText: finalReply.trim(),
    modelUsed: activeModel,
    steps,
  };
}

async function summarizeDeltasWithGemini(deltas: RawDeltaCandidate[]): Promise<
  Array<{
    sourceKey: string;
    category: string;
    severity: DeltaSeverity;
    title: string;
    summary: string;
  }>
> {
  const response = await generateGeminiContentWithGuardrails({
    model: DEFAULT_FAST_MODEL,
    contents: JSON.stringify(
      deltas.map((d) => ({
        sourceKey: d.sourceKey,
        sourceTable: d.sourceTable,
        sourceId: d.sourceId,
        changedAt: d.changedAt,
        data: d.excerpt,
      }))
    ),
    config: {
      systemInstruction: [
        'You are the TRISTELLAR IT DEPT. CMMS Operations Monitor.',
        'Analyze ONLY the provided changed/new database delta records since the last sync.',
        'Return one concise structured alert object for EACH provided input record using its exact sourceKey.',
        'Severity guidelines:',
        '- critical: DOWN/RETIRED critical equipment, out-of-stock urgent spare parts, incident outages, or urgent helpdesk blockers.',
        '- warning: DEGRADED assets, pending maintenance overdue/attention, low stock parts, or follow-up needed.',
        '- info: normal Wi-Fi voucher check-ins, routine handover notes, completed PM tasks, or general IT chat updates.',
        'Keep titles under 80 characters and summaries actionable in 1-2 sentences.',
      ].join('\n'),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sourceKey: { type: Type.STRING },
            category: { type: Type.STRING },
            severity: { type: Type.STRING, enum: ['critical', 'warning', 'info'] },
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
          },
          required: ['sourceKey', 'category', 'severity', 'title', 'summary'],
        },
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty delta summary response.');
  }

  const parsed = JSON.parse(rawText) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('Gemini returned unexpected non-array JSON for delta summaries.');
  }

  return parsed
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const sevRaw = String(item.severity || 'info').toLowerCase();
      const severity: DeltaSeverity =
        sevRaw === 'critical' || sevRaw === 'warning' ? sevRaw : 'info';
      return {
        sourceKey: String(item.sourceKey || '').trim(),
        category: String(item.category || 'Operations').trim().slice(0, 60) || 'Operations',
        severity,
        title: String(item.title || 'CMMS Update Detected').trim().slice(0, 140),
        summary: String(item.summary || '').trim().slice(0, 600),
      };
    })
    .filter((item) => Boolean(item.sourceKey && item.summary));
}

const AGENT_PERSONAS: Record<
  AgentChatId,
  { name: string; role: string; guidance: string }
> = {
  all: {
    name: 'CMMS Operations Coordinator',
    role: 'Cross-Station Telemetry & IT Operations Lead',
    guidance:
      'Provide unified answers spanning assets, preventive maintenance, helpdesk tickets, spare parts, Ruijie Wi-Fi vouchers, team handover notes, and active delta alerts.',
  },
  'assets-fleet': {
    name: 'Asset & Fleet Agent',
    role: 'Hardware Registry & CMMS Snapshot Specialist',
    guidance:
      'Focus on hardware asset inventory, branch distribution, operational statuses (OPERATIONAL, MAINTENANCE, DEGRADED, DOWN, RETIRED), conditions, and assigned custodians.',
  },
  'preventive-maint': {
    name: 'Preventive Maint. Agent',
    role: 'Quarterly PM & Condition Audits Specialist',
    guidance:
      'Focus on preventive maintenance work orders, Q1-Q4 completion progress, Pending vs Done counts, technician workloads, scheduled dates, and upcoming inspections.',
  },
  'helpdesk-triage': {
    name: 'Helpdesk Triage Agent',
    role: 'Branch Tickets & SLA Escalations Specialist',
    guidance:
      'Focus on helpdesk ticket volume, recurring categories, open/pending tickets, resolution trends, and branch escalation bottlenecks.',
  },
  'parts-disposal': {
    name: 'Parts & Disposal Agent',
    role: 'Urgent Spares & Asset Turnovers Specialist',
    guidance:
      'Focus on spare parts stock levels, zero-stock or urgent procurement requests, and disposal/keep asset decisions.',
  },
  'wifi-portal': {
    name: 'Wi-Fi Portal Agent',
    role: 'Ruijie Voucher Check-Ins & Authorized Devices Specialist',
    guidance:
      'Focus on Ruijie Wi-Fi voucher inventory (Available vs Used), employee device authorizations, and recent captive portal voucher registrations.',
  },
  'comms-handover': {
    name: 'Comms & Handover Agent',
    role: 'Team Chat, IT Notes & Remote Comms Directory Specialist',
    guidance:
      'Focus on recent IT shift handover notes, team chat highlights, AnyDesk IDs, CCTV cameras, and two-way radio channels.',
  },
};

async function gatherAgentChatContext(
  client: SupabaseClient,
  agentId: AgentChatId
): Promise<Record<string, unknown>> {
  const needTickets = agentId === 'all' || agentId === 'helpdesk-triage';
  const needVouchers = agentId === 'all' || agentId === 'wifi-portal';
  const needComms = agentId === 'all' || agentId === 'comms-handover';

  const [stateRes, deltasRes, ticketsRes, vouchersRes, notesRes, chatRes] = await Promise.all([
    client.from('cmms_state').select('payload, updated_at').eq('id', 1).maybeSingle(),
    client
      .from('cmms_deltas')
      .select('source_table, category, severity, title, summary, status, detected_at')
      .order('detected_at', { ascending: false })
      .limit(20),
    needTickets
      ? client
          .from('helpdesk_tickets')
          .select('ticket_no, date, branch_location, description, category, status, attended_by')
          .order('updated_at', { ascending: false })
          .limit(15)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    needVouchers
      ? client
          .from('wifi_voucher_submissions')
          .select('employee_name, device_type, branch_location, voucher_code, created_at')
          .order('created_at', { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    needComms
      ? client
          .from('it_notes')
          .select('title, category, branch_location, author, pinned, updated_at')
          .order('updated_at', { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    needComms
      ? client
          .from('team_chat_messages')
          .select('channel, sender, content, branch_location, created_at')
          .order('created_at', { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ]);

  const payload =
    stateRes.data?.payload && typeof stateRes.data.payload === 'object'
      ? (stateRes.data.payload as Record<string, unknown>)
      : {};

  const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
  const tasks = Array.isArray(payload.maintenanceTasks)
    ? (payload.maintenanceTasks as Record<string, unknown>[])
    : [];
  const parts = Array.isArray(payload.spareParts)
    ? (payload.spareParts as Record<string, unknown>[])
    : [];
  const disposalItems = Array.isArray(payload.disposalItems)
    ? (payload.disposalItems as Record<string, unknown>[])
    : [];
  const vouchers = Array.isArray(payload.wifiVouchers)
    ? (payload.wifiVouchers as Record<string, unknown>[])
    : [];
  const authDevices = Array.isArray(payload.wifiAuthorizedDevices)
    ? (payload.wifiAuthorizedDevices as Record<string, unknown>[])
    : [];
  const anydeskEntries = Array.isArray(payload.anydeskEntries)
    ? (payload.anydeskEntries as Record<string, unknown>[])
    : [];
  const cctvEntries = Array.isArray(payload.cctvEntries)
    ? (payload.cctvEntries as Record<string, unknown>[])
    : [];
  const radioEntries = Array.isArray(payload.radioEntries)
    ? (payload.radioEntries as Record<string, unknown>[])
    : [];
  const snapshotTickets = Array.isArray(payload.helpdeskTickets)
    ? (payload.helpdeskTickets as Record<string, unknown>[])
    : [];
  const helpdeskReports = Array.isArray(payload.helpdeskReports)
    ? (payload.helpdeskReports as Record<string, unknown>[])
    : [];

  const branchCounts: Record<string, number> = {};
  const assetStatusCounts: Record<string, number> = {};
  const attentionAssets: Record<string, unknown>[] = [];
  for (const a of assets) {
    const branch = String(a.branchLocation || 'Unknown');
    const opStatus = String(a.operationalStatus || 'OPERATIONAL');
    branchCounts[branch] = (branchCounts[branch] || 0) + 1;
    assetStatusCounts[opStatus] = (assetStatusCounts[opStatus] || 0) + 1;
    if (opStatus !== 'OPERATIONAL' && attentionAssets.length < 25) {
      attentionAssets.push({
        assetCode: a.assetCode,
        equipmentName: a.equipmentName,
        branchLocation: a.branchLocation,
        operationalStatus: opStatus,
        condition: a.condition,
        assignedTo: a.assignedTo,
        lastMaintenanceDate: a.lastMaintenanceDate,
      });
    }
  }

  const pmByStatus: Record<string, number> = {};
  const pmByYearQuarter: Record<string, number> = {};
  const pendingPmList: Record<string, unknown>[] = [];
  for (const t of tasks) {
    const st = String(t.status || 'Pending');
    const yr = String(t.year || 'Unknown');
    const q = String(t.quarter || 'Q4');
    pmByStatus[st] = (pmByStatus[st] || 0) + 1;
    pmByYearQuarter[`${yr}-${q}-${st}`] = (pmByYearQuarter[`${yr}-${q}-${st}`] || 0) + 1;
    if (st === 'Pending' && pendingPmList.length < 25) {
      pendingPmList.push({
        seqNumber: t.seqNumber,
        assetCode: t.assetCode,
        equipmentName: t.equipmentName,
        branchLocation: t.branchLocation,
        quarter: q,
        year: t.year,
        scheduledDate: t.scheduledDate,
        technician: t.technician,
      });
    }
  }

  const urgentPartsList = parts
    .filter((p) => Boolean(p.isUrgent) || Number(p.stockLeft ?? 0) <= 2)
    .slice(0, 20)
    .map((p) => ({
      item: p.item,
      type: p.type,
      stockLeft: p.stockLeft,
      isUrgent: Boolean(p.isUrgent),
      status: p.status,
    }));

  const helpdeskCategoryCounts: Record<string, number> = {};
  for (const t of snapshotTickets) {
    const cat = String(t.category || 'General');
    helpdeskCategoryCounts[cat] = (helpdeskCategoryCounts[cat] || 0) + 1;
  }

  const availableVouchers = vouchers.filter((v) => String(v.status || '') === 'Available').length;
  const usedVouchers = vouchers.filter((v) => String(v.status || '') === 'Used').length;

  const baseContext: Record<string, unknown> = {
    snapshotUpdatedAt: stateRes.data?.updated_at || payload.updatedAt || null,
    overviewCounts: {
      totalAssets: assets.length,
      assetStatusCounts,
      branchCounts,
      totalPmTasks: tasks.length,
      pmByStatus,
      totalSpareParts: parts.length,
      urgentOrLowStockParts: urgentPartsList.length,
      totalDisposalItems: disposalItems.length,
      totalSnapshotTickets: snapshotTickets.length,
      wifiVouchersAvailable: availableVouchers,
      wifiVouchersUsed: usedVouchers,
      wifiAuthorizedDevices: authDevices.length,
      anydeskCount: anydeskEntries.length,
      cctvCount: cctvEntries.length,
      radioCount: radioEntries.length,
    },
    recentDeltaAlerts: Array.isArray(deltasRes.data) ? deltasRes.data : [],
  };

  if (agentId === 'all' || agentId === 'assets-fleet') {
    baseContext.assetsNeedingAttention = attentionAssets;
    baseContext.sampleAssets = assets.slice(0, 15).map((a) => ({
      assetCode: a.assetCode,
      equipmentName: a.equipmentName,
      category: a.category,
      branchLocation: a.branchLocation,
      operationalStatus: a.operationalStatus,
      assignedTo: a.assignedTo,
    }));
  }

  if (agentId === 'all' || agentId === 'preventive-maint') {
    baseContext.pmByYearQuarter = pmByYearQuarter;
    baseContext.pendingPmWorkOrders = pendingPmList;
  }

  if (agentId === 'all' || agentId === 'helpdesk-triage') {
    baseContext.helpdeskCategoryCounts = helpdeskCategoryCounts;
    baseContext.recentDbTickets = Array.isArray(ticketsRes.data) ? ticketsRes.data : [];
    baseContext.recentSnapshotTickets = snapshotTickets.slice(0, 15).map((t) => ({
      ticketNo: t.ticketNo,
      date: t.date,
      branchLocation: t.branchLocation,
      description: t.description,
      category: t.category,
      attendedBy: t.attendedBy,
      status: t.status,
    }));
    baseContext.helpdeskAnnualReports = helpdeskReports.map((r) => ({
      year: r.year,
      monthsCount: Array.isArray(r.months) ? r.months.length : 0,
      personnels: r.personnels,
    }));
  }

  if (agentId === 'all' || agentId === 'parts-disposal') {
    baseContext.urgentAndLowStockParts = urgentPartsList;
    baseContext.disposalItems = disposalItems.slice(0, 20).map((d) => ({
      assetTag: d.assetTag,
      model: d.model,
      brand: d.brand,
      status: d.status,
      fromBranch: d.fromBranch,
      equipmentType: d.equipmentType,
      assortedItem: d.assortedItem,
      qty: d.qty,
      turnoverDate: d.turnoverDate,
    }));
  }

  if (agentId === 'all' || agentId === 'wifi-portal') {
    baseContext.recentPortalVoucherSubmissions = Array.isArray(vouchersRes.data)
      ? vouchersRes.data
      : [];
    baseContext.sampleAvailableVouchers = vouchers
      .filter((v) => String(v.status || '') === 'Available')
      .slice(0, 8)
      .map((v) => ({
        voucherCode: v.voucherCode,
        deviceType: v.deviceType,
      }));
  }

  if (needComms) {
    const tableNotes = Array.isArray(notesRes.data) ? notesRes.data : [];
    const snapshotNotes = Array.isArray(payload.itNotes)
      ? (payload.itNotes as Record<string, unknown>[]).map((n) => ({
          title: n.title,
          category: n.category,
          branch_location: n.branchLocation,
          author: n.author,
          pinned: Boolean(n.pinned),
          updated_at: n.updatedAt || n.createdAt,
        }))
      : [];
    const seenNoteKeys = new Set<string>();
    const mergedNotes: Record<string, unknown>[] = [];
    for (const note of [...tableNotes, ...snapshotNotes]) {
      const k = `${String(note.title || '').toLowerCase()}::${String(note.updated_at || '')}`;
      if (seenNoteKeys.has(k)) continue;
      seenNoteKeys.add(k);
      mergedNotes.push(note);
      if (mergedNotes.length >= 16) break;
    }
    baseContext.teamHandoverNotes = mergedNotes;
    baseContext.recentTeamMessages = Array.isArray(chatRes.data) ? chatRes.data : [];
    baseContext.sampleAnydesk = anydeskEntries.slice(0, 10);
    baseContext.sampleCctv = cctvEntries.slice(0, 10);
    baseContext.sampleRadio = radioEntries.slice(0, 10);
  }

  return baseContext;
}

const AGENT_READ_TOOLS: FunctionDeclaration[] = [
  {
    name: 'search_pm_tasks',
    description:
      'Search and list Preventive Maintenance work orders from the live CMMS database by year, quarter, status, branch, sequence prefix, or keyword.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        year: { type: Type.NUMBER, description: 'Filter by PM year (e.g. 2026, 2030).' },
        quarter: { type: Type.STRING, description: 'Filter by quarter: Q1, Q2, Q3, or Q4.' },
        status: { type: Type.STRING, description: 'Filter by status: Pending or Done.' },
        branchLocation: { type: Type.STRING, description: 'Filter by branch name.' },
        seqPrefix: {
          type: Type.STRING,
          description: 'Filter by sequence number prefix (e.g. 20304TH).',
        },
        query: {
          type: Type.STRING,
          description: 'Keyword matching seqNumber, assetCode, equipmentName, or technician.',
        },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 60).' },
      },
    },
  },
  {
    name: 'search_assets',
    description:
      'Search hardware assets in the live CMMS registry by keyword, branch, operational status, or category.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Keyword matching assetCode, equipmentName, serialNumber, or assignedTo.',
        },
        branchLocation: { type: Type.STRING, description: 'Filter by branch.' },
        operationalStatus: {
          type: Type.STRING,
          description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED.',
        },
        category: { type: Type.STRING, description: 'Computer, Printer, or Peripherals.' },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 40).' },
      },
    },
  },
  {
    name: 'search_spare_parts',
    description:
      'Search spare parts inventory by keyword, urgent flag, or low stock.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Keyword matching part item, type, or description.' },
        isUrgent: { type: Type.BOOLEAN, description: 'Only return urgent spare parts if true.' },
        lowStockOnly: {
          type: Type.BOOLEAN,
          description: 'Only return parts with stockLeft <= 2 if true.',
        },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 40).' },
      },
    },
  },
  {
    name: 'search_disposal_items',
    description:
      'Search Disposal / Keep turnover records by asset tag, model, brand, equipmentType, status, or keyword.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Keyword matching assetTag, model, brand, equipmentType, or assortedItem.' },
        status: { type: Type.STRING, description: 'Optional status filter: Defective, For Disposal, or Keep.' },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 40).' },
      },
    },
  },
  {
    name: 'inspect_cmms_health',
    description:
      'Analyze CMMS database, background monitor_state errors, orphaned PM links, date typos, and asset maintenance sync gaps without modifying records.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'check_telegram_bot',
    description:
      'Verify whether the Telegram bot integration (TELEGRAM_BOT_TOKEN and target chat ID) is configured and reachable.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'predict_with_impulse',
    description:
      'Run a predictive ML inference request against a deployed Impulse AI model (inference.impulselabs.ai) using IMPULSE_API_KEY and a deployment_id.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        deploymentId: {
          type: Type.STRING,
          description: 'Optional Impulse deployment_id. Defaults to IMPULSE_DEPLOYMENT_ID configured on the server.',
        },
        inputs: {
          type: Type.OBJECT,
          description: 'JSON object of feature key-value pairs expected by the deployed model.',
        },
      },
      required: ['inputs'],
    },
  },
];

const AGENT_WRITE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'delete_pm_tasks',
    description:
      'Delete specific Preventive Maintenance work orders from the live CMMS database. Requires seqNumbers, taskIds, or an explicit year filter.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seqNumbers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Exact PM work order sequence numbers to delete (e.g. ["20304TH-01", "20304TH-02"]).',
        },
        taskIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Exact task IDs to delete.',
        },
        year: {
          type: Type.NUMBER,
          description: 'Optional year filter when deleting tasks for a specific year.',
        },
        quarter: {
          type: Type.STRING,
          description: 'Optional quarter filter (Q1, Q2, Q3, Q4).',
        },
        status: {
          type: Type.STRING,
          description: 'Optional status filter (Pending or Done).',
        },
      },
    },
  },
  {
    name: 'update_pm_tasks',
    description:
      'Update status, scheduledDate, actualDate, technician, or remarks on specified PM work orders.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seqNumbers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Exact PM sequence numbers to update (e.g. ["20264TH-01"]).',
        },
        taskIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Exact task IDs to update.',
        },
        status: { type: Type.STRING, description: 'New status: Pending or Done.' },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD scheduled date.' },
        actualDate: { type: Type.STRING, description: 'YYYY-MM-DD completion date.' },
        technician: { type: Type.STRING, description: 'Technician name: Mac, Francis, or Vhon.' },
        remarks: { type: Type.STRING, description: 'Optional updated remarks.' },
      },
    },
  },
  {
    name: 'create_asset',
    description:
      'Add/register a new hardware asset (e.g., router, access point, switch, computer, printer, UPS, or peripheral) into the live CMMS asset registry. Use this when the operator sends hardware details or a device photo and asks to add/register it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        equipmentName: {
          type: Type.STRING,
          description: 'Descriptive name of the hardware (e.g. "Tenda W15E Enterprise Wi-Fi Router").',
        },
        assetCode: {
          type: Type.STRING,
          description: 'Optional asset tag/code (auto-generated if omitted).',
        },
        serialNumber: {
          type: Type.STRING,
          description: 'Serial number (S/N) read from label or provided by operator.',
        },
        category: {
          type: Type.STRING,
          description: 'Must be Computer, Printer, or Peripherals (use Peripherals for routers/APs/switches/UPS).',
        },
        brand: { type: Type.STRING, description: 'Manufacturer brand (e.g. Tenda, Ruijie, HP, Epson).' },
        model: { type: Type.STRING, description: 'Model number/name (e.g. W15E, EG2100-P).' },
        specification: {
          type: Type.STRING,
          description: 'Key specs, MAC address, speed, power rating, or port details.',
        },
        branchLocation: {
          type: Type.STRING,
          description: 'Branch name (Main, Conchu, Bacoor, Amaya, Bulacan). Defaults to Main if unspecified.',
        },
        assignedTo: { type: Type.STRING, description: 'Custodian or department (defaults to IT Dept.).' },
        condition: { type: Type.STRING, description: 'GOOD, FAIR, POOR, or BAD (defaults to GOOD).' },
        operationalStatus: {
          type: Type.STRING,
          description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED (defaults to OPERATIONAL).',
        },
        notes: { type: Type.STRING, description: 'Additional notes (e.g. MAC address, installation note).' },
      },
      required: ['equipmentName'],
    },
  },
  {
    name: 'update_asset',
    description:
      'Update operationalStatus, condition, assignedTo, lastMaintenanceDate, or notes for a specific CMMS asset.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        assetCode: { type: Type.STRING, description: 'Exact assetCode (e.g. TRIS-PC-001).' },
        assetId: { type: Type.STRING, description: 'Exact asset id.' },
        operationalStatus: {
          type: Type.STRING,
          description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED.',
        },
        condition: { type: Type.STRING, description: 'GOOD, FAIR, POOR, or BAD.' },
        assignedTo: { type: Type.STRING, description: 'Assigned custodian name.' },
        lastMaintenanceDate: { type: Type.STRING, description: 'YYYY-MM-DD date.' },
        notes: { type: Type.STRING, description: 'Updated asset notes.' },
      },
    },
  },
  {
    name: 'create_spare_part',
    description:
      'Add a new spare part or consumable item to the CMMS spare parts inventory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        item: { type: Type.STRING, description: 'Spare part name.' },
        type: { type: Type.STRING, description: 'Part category/type (e.g. Network, Power, Printer, Storage).' },
        description: { type: Type.STRING, description: 'Detailed part specification.' },
        stockLeft: { type: Type.NUMBER, description: 'Initial stock count on hand (defaults to 1).' },
        requestQuantity: { type: Type.NUMBER, description: 'Requested reorder quantity (defaults to 0).' },
        isUrgent: { type: Type.BOOLEAN, description: 'Mark urgent true/false.' },
        notes: { type: Type.STRING, description: 'Optional notes.' },
      },
      required: ['item'],
    },
  },
  {
    name: 'update_spare_part',
    description:
      'Update stockLeft, requestQuantity, isUrgent, or notes for a spare part in CMMS.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        partId: { type: Type.STRING, description: 'Exact spare part id.' },
        item: { type: Type.STRING, description: 'Spare part item name to match.' },
        stockLeft: { type: Type.NUMBER, description: 'New stock count on hand.' },
        requestQuantity: { type: Type.NUMBER, description: 'New requested quantity.' },
        isUrgent: { type: Type.BOOLEAN, description: 'Mark urgent true/false.' },
        notes: { type: Type.STRING, description: 'Updated notes.' },
      },
    },
  },
  {
    name: 'create_disposal_items',
    description:
      'Log one or multiple defective, disposal, or keep hardware turnover items (e.g. mice, keyboards, printers, UPS with asset tags like 00070-01) into the Parts & Disposal -> Disposal / Keep tab.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          description: 'Array of turnover items to log.',
          items: {
            type: Type.OBJECT,
            properties: {
              assetTag: { type: Type.STRING, description: 'Asset tag (e.g. 00070-01).' },
              model: { type: Type.STRING, description: 'Model or device description.' },
              brand: { type: Type.STRING, description: 'Manufacturer brand (e.g. A4TECH).' },
              status: { type: Type.STRING, description: 'Defective, For Disposal, or Keep.' },
              fromBranch: { type: Type.STRING, description: 'Source branch (defaults to Main).' },
              department: { type: Type.STRING, description: 'Department (defaults to IT).' },
              equipmentType: { type: Type.STRING, description: 'Equipment type (e.g. Mouse, Keyboard, Printer).' },
              endBranch: { type: Type.STRING, description: 'Destination branch/storage (defaults to Main IT Storage).' },
              assortedItem: { type: Type.STRING, description: 'Label notes, secondary code, S/N, accessories, or photo reference.' },
              qty: { type: Type.NUMBER, description: 'Quantity (defaults to 1).' },
              area: { type: Type.STRING, description: 'Storage box or area note.' },
              turnoverDate: { type: Type.STRING, description: 'YYYY-MM-DD date (defaults to today).' },
            },
            required: ['model'],
          },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'create_it_note',
    description:
      'Create a new IT team handover, incident, maintenance, or runbook note.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Concise note title.' },
        content: { type: Type.STRING, description: 'Detailed note body.' },
        category: {
          type: Type.STRING,
          description: 'Handover, Runbook, Incident, Maintenance, or Config.',
        },
        branchLocation: { type: Type.STRING, description: 'Branch name or All Branches.' },
        pinned: { type: Type.BOOLEAN, description: 'Pin note to top if true.' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'update_delta_alerts',
    description:
      'Acknowledge or resolve unacknowledged CMMS delta monitor alerts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING, description: 'acknowledged or resolved.' },
        severity: { type: Type.STRING, description: 'Optional severity filter: critical, warning, info.' },
        category: { type: Type.STRING, description: 'Optional category filter.' },
        allUnacknowledged: {
          type: Type.BOOLEAN,
          description: 'Set true to update all matching unacknowledged alerts.',
        },
      },
      required: ['status'],
    },
  },
  {
    name: 'diagnose_and_repair_cmms',
    description:
      'Analyze and automatically repair CMMS data & sync errors: relink orphaned PM tasks to assets, fix missing PM year/quarter or 20226 date typos, sync asset lastMaintenanceDate from Done PM logs, and clear stuck monitor_state error flags.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        focus: {
          type: Type.STRING,
          description: 'Optional area to repair: all, pm, assets, helpdesk, or monitor.',
        },
      },
    },
  },
  {
    name: 'send_telegram_message',
    description:
      'Send a message or CMMS alert update to the configured Telegram bot chat using TELEGRAM_BOT_TOKEN.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: 'Plain-text message to send to Telegram (max 3900 characters).',
        },
        chatId: {
          type: Type.STRING,
          description:
            'Optional numeric Telegram chat ID. Defaults to TELEGRAM_DEFAULT_CHAT_ID or first entry in TELEGRAM_ALLOWED_CHAT_IDS.',
        },
      },
      required: ['message'],
    },
  },
];

async function loadCmmsStatePayload(
  client: SupabaseClient
): Promise<Record<string, unknown>> {
  const { data, error } = await client
    .from('cmms_state')
    .select('payload')
    .eq('id', 1)
    .maybeSingle();
  if (error) {
    throw new Error(`Failed to read cmms_state: ${error.message}`);
  }
  return data?.payload && typeof data.payload === 'object'
    ? (data.payload as Record<string, unknown>)
    : {};
}

async function saveCmmsStatePayload(
  client: SupabaseClient,
  payload: Record<string, unknown>,
  operatorUserId: string | null
): Promise<void> {
  const nextPayload = {
    ...payload,
    updatedAt: new Date().toISOString(),
  };
  const row: Record<string, unknown> = {
    id: 1,
    payload: nextPayload,
  };
  if (operatorUserId) {
    row.updated_by = operatorUserId;
  }
  const { error } = await client.from('cmms_state').upsert(row);
  if (error) {
    throw new Error(`Failed to save cmms_state: ${error.message}`);
  }
}

async function executeAgentTool(params: {
  client: SupabaseClient;
  operatorUserId: string | null;
  operatorName: string;
  allowWriteActions: boolean;
  toolName: string;
  args: Record<string, unknown>;
  executedActions: AgentExecutedAction[];
}): Promise<Record<string, unknown>> {
  const {
    client,
    operatorUserId,
    operatorName,
    allowWriteActions,
    toolName,
    args,
    executedActions,
  } = params;

  const writeToolNames = new Set([
    'delete_pm_tasks',
    'update_pm_tasks',
    'create_asset',
    'update_asset',
    'create_spare_part',
    'update_spare_part',
    'create_disposal_items',
    'create_it_note',
    'update_delta_alerts',
    'diagnose_and_repair_cmms',
    'send_telegram_message',
  ]);
  if (writeToolNames.has(toolName) && !allowWriteActions) {
    return {
      ok: false,
      error:
        'Write authorization is currently turned off (Read-Only mode). Ask the operator to enable Authorize Edits in the chat header.',
    };
  }

  if (toolName === 'search_pm_tasks') {
    const payload = await loadCmmsStatePayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const yearFilter = args.year !== undefined ? Number(args.year) : null;
    const quarterFilter =
      typeof args.quarter === 'string' ? args.quarter.trim().toUpperCase() : '';
    const statusFilter =
      typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';
    const branchFilter =
      typeof args.branchLocation === 'string'
        ? args.branchLocation.trim().toLowerCase()
        : '';
    const seqPrefix =
      typeof args.seqPrefix === 'string' ? args.seqPrefix.trim().toUpperCase() : '';
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 60));

    const matched = tasks.filter((t) => {
      if (yearFilter !== null && Number.isFinite(yearFilter) && Number(t.year) !== yearFilter) {
        return false;
      }
      if (quarterFilter && String(t.quarter || '').toUpperCase() !== quarterFilter) {
        return false;
      }
      if (statusFilter && String(t.status || '').toLowerCase() !== statusFilter) {
        return false;
      }
      if (
        branchFilter &&
        !String(t.branchLocation || '').toLowerCase().includes(branchFilter)
      ) {
        return false;
      }
      if (
        seqPrefix &&
        !String(t.seqNumber || '').toUpperCase().startsWith(seqPrefix)
      ) {
        return false;
      }
      if (query) {
        const hay = [
          t.seqNumber,
          t.assetCode,
          t.equipmentName,
          t.branchLocation,
          t.technician,
          t.remarks,
        ]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return {
      totalMatching: matched.length,
      tasks: matched.slice(0, limit).map((t) => ({
        id: t.id,
        seqNumber: t.seqNumber,
        assetCode: t.assetCode,
        equipmentName: t.equipmentName,
        branchLocation: t.branchLocation,
        year: t.year,
        quarter: t.quarter,
        status: t.status,
        scheduledDate: t.scheduledDate,
        actualDate: t.actualDate,
        technician: t.technician,
      })),
    };
  }

  if (toolName === 'search_assets') {
    const payload = await loadCmmsStatePayload(client);
    const assets = Array.isArray(payload.assets)
      ? (payload.assets as Record<string, unknown>[])
      : [];
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const branch =
      typeof args.branchLocation === 'string'
        ? args.branchLocation.trim().toLowerCase()
        : '';
    const opStatus =
      typeof args.operationalStatus === 'string'
        ? args.operationalStatus.trim().toUpperCase()
        : '';
    const category =
      typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));

    const matched = assets.filter((a) => {
      if (branch && !String(a.branchLocation || '').toLowerCase().includes(branch)) {
        return false;
      }
      if (opStatus && String(a.operationalStatus || '').toUpperCase() !== opStatus) {
        return false;
      }
      if (category && String(a.category || '').toLowerCase() !== category) {
        return false;
      }
      if (query) {
        const hay = [
          a.assetCode,
          a.equipmentName,
          a.serialNumber,
          a.assignedTo,
          a.brand,
          a.model,
        ]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return {
      totalMatching: matched.length,
      assets: matched.slice(0, limit).map((a) => ({
        id: a.id,
        assetCode: a.assetCode,
        equipmentName: a.equipmentName,
        category: a.category,
        branchLocation: a.branchLocation,
        operationalStatus: a.operationalStatus,
        condition: a.condition,
        assignedTo: a.assignedTo,
        lastMaintenanceDate: a.lastMaintenanceDate,
      })),
    };
  }

  if (toolName === 'search_spare_parts') {
    const payload = await loadCmmsStatePayload(client);
    const parts = Array.isArray(payload.spareParts)
      ? (payload.spareParts as Record<string, unknown>[])
      : [];
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const isUrgent = args.isUrgent === true;
    const lowStockOnly = args.lowStockOnly === true;
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));

    const matched = parts.filter((p) => {
      if (isUrgent && !p.isUrgent) return false;
      if (lowStockOnly && Number(p.stockLeft ?? 0) > 2) return false;
      if (query) {
        const hay = [p.item, p.type, p.description, p.notes]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return {
      totalMatching: matched.length,
      parts: matched.slice(0, limit).map((p) => ({
        id: p.id,
        item: p.item,
        type: p.type,
        stockLeft: p.stockLeft,
        requestQuantity: p.requestQuantity,
        isUrgent: Boolean(p.isUrgent),
        notes: p.notes,
      })),
    };
  }

  if (toolName === 'search_disposal_items') {
    const payload = await loadCmmsStatePayload(client);
    const disposals = Array.isArray(payload.disposalItems)
      ? (payload.disposalItems as Record<string, unknown>[])
      : [];
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));

    const matched = disposals.filter((d) => {
      if (statusFilter && String(d.status || '').toLowerCase() !== statusFilter) return false;
      if (query) {
        const hay = [d.assetTag, d.model, d.brand, d.equipmentType, d.fromBranch, d.assortedItem, d.area]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return {
      totalMatching: matched.length,
      disposalItems: matched.slice(0, limit),
    };
  }

  if (toolName === 'delete_pm_tasks') {
    const seqList = Array.isArray(args.seqNumbers)
      ? args.seqNumbers.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean)
      : [];
    const idList = Array.isArray(args.taskIds)
      ? args.taskIds.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    const yearFilter = args.year !== undefined ? Number(args.year) : null;
    const quarterFilter =
      typeof args.quarter === 'string' ? args.quarter.trim().toUpperCase() : '';
    const statusFilter =
      typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';

    const hasExplicitTarget =
      seqList.length > 0 ||
      idList.length > 0 ||
      (yearFilter !== null && Number.isFinite(yearFilter));

    if (!hasExplicitTarget) {
      return {
        ok: false,
        error:
          'Specify seqNumbers, taskIds, or a target year before deleting PM work orders.',
      };
    }

    const seqSet = new Set(seqList);
    const idSet = new Set(idList);
    const payload = await loadCmmsStatePayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];

    const deletedLabels: string[] = [];
    const remainingTasks = tasks.filter((t) => {
      const seq = String(t.seqNumber || '').trim().toUpperCase();
      const id = String(t.id || '').trim();
      const matchesExplicitId =
        (seqSet.size > 0 && seqSet.has(seq)) || (idSet.size > 0 && idSet.has(id));

      let shouldDelete = false;
      if (seqSet.size > 0 || idSet.size > 0) {
        shouldDelete = matchesExplicitId;
      } else if (yearFilter !== null && Number.isFinite(yearFilter)) {
        shouldDelete = Number(t.year) === yearFilter;
      }

      if (shouldDelete && yearFilter !== null && Number.isFinite(yearFilter)) {
        if (Number(t.year) !== yearFilter) shouldDelete = false;
      }
      if (shouldDelete && quarterFilter) {
        if (String(t.quarter || '').toUpperCase() !== quarterFilter) shouldDelete = false;
      }
      if (shouldDelete && statusFilter) {
        if (String(t.status || '').toLowerCase() !== statusFilter) shouldDelete = false;
      }

      if (shouldDelete) {
        deletedLabels.push(String(t.seqNumber || t.assetCode || t.id));
        return false;
      }
      return true;
    });

    if (deletedLabels.length === 0) {
      const sampleSeqs = tasks
        .slice(0, 10)
        .map((t) => String(t.seqNumber || t.assetCode || ''))
        .filter(Boolean);
      return {
        ok: false,
        deletedCount: 0,
        deletedSeqNumbers: [],
        error: 'No matching PM work orders were found to delete.',
        diagnosticHint:
          'Call search_pm_tasks to inspect actual seqNumber, year, quarter, or task id values before retrying delete_pm_tasks.',
        sampleSeqNumbers: sampleSeqs,
      };
    }

    payload.maintenanceTasks = remainingTasks;
    await saveCmmsStatePayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'delete_pm_tasks',
      summary: `Deleted ${deletedLabels.length} PM work order(s)`,
      affectedCount: deletedLabels.length,
      items: deletedLabels.slice(0, 12),
    });

    return {
      ok: true,
      deletedCount: deletedLabels.length,
      deletedSeqNumbers: deletedLabels,
      remainingTasksCount: remainingTasks.length,
    };
  }

  if (toolName === 'update_pm_tasks') {
    const seqSet = new Set(
      Array.isArray(args.seqNumbers)
        ? args.seqNumbers.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean)
        : []
    );
    const idSet = new Set(
      Array.isArray(args.taskIds)
        ? args.taskIds.map((s) => String(s || '').trim()).filter(Boolean)
        : []
    );
    if (seqSet.size === 0 && idSet.size === 0) {
      return {
        ok: false,
        error: 'Provide seqNumbers or taskIds to update PM work orders.',
      };
    }

    const nextStatus =
      args.status === 'Done' || args.status === 'Pending' ? args.status : undefined;
    const nextScheduledDate =
      typeof args.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate.trim())
        ? args.scheduledDate.trim()
        : undefined;
    const nextActualDate =
      typeof args.actualDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.actualDate.trim())
        ? args.actualDate.trim()
        : undefined;
    const nextTechnician =
      args.technician === 'Mac' || args.technician === 'Francis' || args.technician === 'Vhon'
        ? args.technician
        : undefined;
    const nextRemarks = typeof args.remarks === 'string' ? args.remarks.trim() : undefined;

    const payload = await loadCmmsStatePayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const todayIso = new Date().toISOString().slice(0, 10);
    const updatedLabels: string[] = [];

    const nextTasks = tasks.map((t) => {
      const seq = String(t.seqNumber || '').trim().toUpperCase();
      const id = String(t.id || '').trim();
      if (!seqSet.has(seq) && !idSet.has(id)) return t;

      const updated = { ...t };
      if (nextStatus !== undefined) {
        updated.status = nextStatus;
        if (nextStatus === 'Done' && !nextActualDate && !updated.actualDate) {
          updated.actualDate = todayIso;
        } else if (nextStatus === 'Pending' && nextActualDate === undefined) {
          updated.actualDate = '';
        }
      }
      if (nextScheduledDate !== undefined) updated.scheduledDate = nextScheduledDate;
      if (nextActualDate !== undefined) updated.actualDate = nextActualDate;
      if (nextTechnician !== undefined) updated.technician = nextTechnician;
      if (nextRemarks !== undefined) updated.remarks = nextRemarks;
      updatedLabels.push(String(t.seqNumber || t.assetCode || t.id));
      return updated;
    });

    if (updatedLabels.length === 0) {
      const sampleSeqs = tasks
        .slice(0, 10)
        .map((t) => String(t.seqNumber || t.assetCode || ''))
        .filter(Boolean);
      return {
        ok: false,
        updatedCount: 0,
        error: 'No matching PM work orders found.',
        diagnosticHint:
          'Call search_pm_tasks to verify exact seqNumbers or taskIds and retry update_pm_tasks.',
        sampleSeqNumbers: sampleSeqs,
      };
    }

    payload.maintenanceTasks = nextTasks;
    await saveCmmsStatePayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'update_pm_tasks',
      summary: `Updated ${updatedLabels.length} PM work order(s)`,
      affectedCount: updatedLabels.length,
      items: updatedLabels.slice(0, 12),
    });

    return {
      ok: true,
      updatedCount: updatedLabels.length,
      updatedSeqNumbers: updatedLabels,
    };
  }

    if (toolName === 'create_asset') {
      const equipmentName =
        typeof args.equipmentName === 'string' ? args.equipmentName.trim().slice(0, 140) : '';
      if (!equipmentName) {
        return {
          ok: false,
          error: 'equipmentName is required to add an asset.',
          diagnosticHint: 'Provide equipmentName, brand, model, and serialNumber if visible.',
        };
      }

      const payload = await loadCmmsStatePayload(client);
      const assets = Array.isArray(payload.assets)
        ? (payload.assets as Record<string, unknown>[])
        : [];

      const serialNumber =
        typeof args.serialNumber === 'string' ? args.serialNumber.trim().slice(0, 120) : '';
      const rawCode =
        typeof args.assetCode === 'string' ? args.assetCode.trim().toUpperCase().slice(0, 60) : '';

      const existingBySerial = serialNumber
        ? assets.find(
            (a) => String(a.serialNumber || '').trim().toUpperCase() === serialNumber.toUpperCase()
          )
        : undefined;
      if (existingBySerial) {
        return {
          ok: false,
          error: `An asset with serial number "${serialNumber}" already exists (${String(
            existingBySerial.assetCode || existingBySerial.equipmentName
          )}).`,
          existingAsset: existingBySerial,
          diagnosticHint: 'Inform the operator or use update_asset instead.',
        };
      }

      let assetCode = rawCode;
      if (!assetCode) {
        const prefix = /printer/i.test(equipmentName)
          ? 'TRIS-PRN'
          : /pc|laptop|desktop|server/i.test(equipmentName)
            ? 'TRIS-PC'
            : 'TRIS-NET';
        let seq = assets.length + 1;
        const usedCodes = new Set(assets.map((a) => String(a.assetCode || '').trim().toUpperCase()));
        while (usedCodes.has(`${prefix}-${String(seq).padStart(3, '0')}`)) {
          seq += 1;
        }
        assetCode = `${prefix}-${String(seq).padStart(3, '0')}`;
      } else {
        const duplicateCode = assets.find(
          (a) => String(a.assetCode || '').trim().toUpperCase() === assetCode
        );
        if (duplicateCode) {
          return {
            ok: false,
            error: `Asset code "${assetCode}" already exists.`,
            existingAsset: duplicateCode,
            diagnosticHint: 'Call create_asset without assetCode to auto-generate a unique tag, or use update_asset.',
          };
        }
      }

      const rawCategory = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
      const category =
        rawCategory === 'computer'
          ? 'Computer'
          : rawCategory === 'printer'
            ? 'Printer'
            : 'Peripherals';
      const validStatuses = new Set(['OPERATIONAL', 'DEGRADED', 'DOWN', 'MAINTENANCE', 'RETIRED']);
      const rawStatus =
        typeof args.operationalStatus === 'string' ? args.operationalStatus.trim().toUpperCase() : '';
      const operationalStatus = validStatuses.has(rawStatus) ? rawStatus : 'OPERATIONAL';
      const validConditions = new Set(['GOOD', 'FAIR', 'POOR', 'BAD']);
      const rawCond = typeof args.condition === 'string' ? args.condition.trim().toUpperCase() : '';
      const condition = validConditions.has(rawCond) ? rawCond : 'GOOD';

      const brand = typeof args.brand === 'string' ? args.brand.trim().slice(0, 80) : '';
      const model = typeof args.model === 'string' ? args.model.trim().slice(0, 80) : '';
      const specification =
        typeof args.specification === 'string' ? args.specification.trim().slice(0, 300) : '';
      const notes =
        typeof args.notes === 'string' && args.notes.trim()
          ? args.notes.trim().slice(0, 400)
          : `Added by ${operatorName || 'IT Operator'} via AI Agent`;
      const photoMatch = matchHardwarePhotoLocally({
        serialNumber,
        brand,
        model,
        equipmentName,
        specification,
        category,
        notes,
      });

      const newAsset = {
        id: `ast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        equipmentName,
        assetCode,
        serialNumber,
        category,
        brand,
        model,
        specification,
        branchLocation:
          typeof args.branchLocation === 'string' && args.branchLocation.trim()
            ? args.branchLocation.trim().slice(0, 60)
            : 'Main',
        assignedTo:
          typeof args.assignedTo === 'string' && args.assignedTo.trim()
            ? args.assignedTo.trim().slice(0, 80)
            : operatorName || 'IT Dept.',
        condition,
        operationalStatus,
        lastMaintenanceDate: new Date().toISOString().slice(0, 10),
        notes,
        photoUrl: photoMatch.photoUrl,
      };

      payload.assets = [newAsset, ...assets];
      await saveCmmsStatePayload(client, payload, operatorUserId);
      executedActions.push({
        tool: 'create_asset',
        summary: `Added asset ${assetCode} (${equipmentName})`,
        affectedCount: 1,
        items: [assetCode],
      });
      return { ok: true, asset: newAsset };
    }

    if (toolName === 'update_asset') {
      const assetCode =
        typeof args.assetCode === 'string' ? args.assetCode.trim().toUpperCase() : '';
      const assetId = typeof args.assetId === 'string' ? args.assetId.trim() : '';
      if (!assetCode && !assetId) {
        return { ok: false, error: 'Provide assetCode or assetId to update an asset.' };
      }

      const payload = await loadCmmsStatePayload(client);
      const assets = Array.isArray(payload.assets)
        ? (payload.assets as Record<string, unknown>[])
        : [];
      let matchedAssetLabel = '';

      const validStatuses = new Set(['OPERATIONAL', 'DEGRADED', 'DOWN', 'MAINTENANCE', 'RETIRED']);
      const validConditions = new Set(['GOOD', 'FAIR', 'POOR', 'BAD']);

      const nextAssets = assets.map((a) => {
        const code = String(a.assetCode || '').trim().toUpperCase();
        const id = String(a.id || '').trim();
        if ((assetCode && code === assetCode) || (assetId && id === assetId)) {
          const updated = { ...a };
          if (
            typeof args.operationalStatus === 'string' &&
            validStatuses.has(args.operationalStatus.trim().toUpperCase())
          ) {
            updated.operationalStatus = args.operationalStatus.trim().toUpperCase();
          }
          if (
            typeof args.condition === 'string' &&
            validConditions.has(args.condition.trim().toUpperCase())
          ) {
            updated.condition = args.condition.trim().toUpperCase();
          }
          if (typeof args.assignedTo === 'string') {
            updated.assignedTo = args.assignedTo.trim();
          }
          if (typeof args.lastMaintenanceDate === 'string') {
            updated.lastMaintenanceDate = args.lastMaintenanceDate.trim();
          }
          if (typeof args.notes === 'string') {
            updated.notes = args.notes.trim();
          }
          matchedAssetLabel = String(updated.assetCode || updated.equipmentName || updated.id);
          return updated;
        }
        return a;
      });

      if (!matchedAssetLabel) {
        const closestAssets = assets
          .filter((a) => {
            const hay = `${String(a.assetCode || '')} ${String(a.equipmentName || '')}`.toLowerCase();
            return assetCode ? hay.includes(assetCode.toLowerCase().slice(0, 4)) : false;
          })
          .slice(0, 6)
          .map((a) => ({ id: a.id, assetCode: a.assetCode, equipmentName: a.equipmentName }));
        return {
          ok: false,
          error: 'Matching asset not found.',
          diagnosticHint:
            'Call search_assets to find the exact assetCode or assetId and retry update_asset.',
          closestAssets,
        };
      }

      payload.assets = nextAssets;
      await saveCmmsStatePayload(client, payload, operatorUserId);
      executedActions.push({
        tool: 'update_asset',
        summary: `Updated asset ${matchedAssetLabel}`,
        affectedCount: 1,
        items: [matchedAssetLabel],
      });
      return { ok: true, updatedAsset: matchedAssetLabel };
    }

    if (toolName === 'create_spare_part') {
      const item = typeof args.item === 'string' ? args.item.trim().slice(0, 140) : '';
      if (!item) {
        return { ok: false, error: 'item name is required to add a spare part.' };
      }
      const payload = await loadCmmsStatePayload(client);
      const parts = Array.isArray(payload.spareParts)
        ? (payload.spareParts as Record<string, unknown>[])
        : [];
      const newPart = {
        id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        item,
        type:
          typeof args.type === 'string' && args.type.trim()
            ? args.type.trim().slice(0, 60)
            : 'Hardware',
        description:
          typeof args.description === 'string' && args.description.trim()
            ? args.description.trim().slice(0, 240)
            : item,
        requestQuantity:
          args.requestQuantity !== undefined && Number.isFinite(Number(args.requestQuantity))
            ? Math.max(0, Number(args.requestQuantity))
            : 0,
        stockLeft:
          args.stockLeft !== undefined && Number.isFinite(Number(args.stockLeft))
            ? Math.max(0, Number(args.stockLeft))
            : 1,
        isUrgent: args.isUrgent === true,
        fromJack: false,
        notes: typeof args.notes === 'string' ? args.notes.trim().slice(0, 300) : '',
      };
      payload.spareParts = [newPart, ...parts];
      await saveCmmsStatePayload(client, payload, operatorUserId);
      executedActions.push({
        tool: 'create_spare_part',
        summary: `Added spare part "${item}" (Stock: ${newPart.stockLeft})`,
        affectedCount: 1,
        items: [item],
      });
      return { ok: true, part: newPart };
    }

    if (toolName === 'update_spare_part') {
      const partId = typeof args.partId === 'string' ? args.partId.trim() : '';
      const itemName = typeof args.item === 'string' ? args.item.trim().toLowerCase() : '';
      if (!partId && !itemName) {
        return { ok: false, error: 'Provide partId or item name to update a spare part.' };
      }

      const payload = await loadCmmsStatePayload(client);
      const parts = Array.isArray(payload.spareParts)
        ? (payload.spareParts as Record<string, unknown>[])
        : [];
      let updatedItemLabel = '';

      const nextParts = parts.map((p) => {
        if (updatedItemLabel) return p;
        const id = String(p.id || '').trim();
        const name = String(p.item || '').trim().toLowerCase();
        const matches =
          (partId && id === partId) ||
          (itemName && (name === itemName || name.includes(itemName)));
        if (!matches) return p;

        const updated = { ...p };
        if (args.stockLeft !== undefined && Number.isFinite(Number(args.stockLeft))) {
          updated.stockLeft = Math.max(0, Number(args.stockLeft));
        }
        if (args.requestQuantity !== undefined && Number.isFinite(Number(args.requestQuantity))) {
          updated.requestQuantity = Math.max(0, Number(args.requestQuantity));
        }
        if (typeof args.isUrgent === 'boolean') {
          updated.isUrgent = args.isUrgent;
        }
        if (typeof args.notes === 'string') {
          updated.notes = args.notes.trim();
        }
        updatedItemLabel = String(updated.item || updated.id);
        return updated;
      });

      if (!updatedItemLabel) {
        const sampleParts = parts.slice(0, 8).map((p) => ({ id: p.id, item: p.item }));
        return {
          ok: false,
          error: 'Matching spare part not found.',
          diagnosticHint:
            'Call search_spare_parts to get the exact partId or item name and retry update_spare_part.',
          sampleParts,
        };
      }

      payload.spareParts = nextParts;
      await saveCmmsStatePayload(client, payload, operatorUserId);
      executedActions.push({
        tool: 'update_spare_part',
        summary: `Updated spare part ${updatedItemLabel}`,
        affectedCount: 1,
        items: [updatedItemLabel],
      });
      return { ok: true, updatedPart: updatedItemLabel };
    }

  if (toolName === 'create_disposal_items') {
    const rawItems = Array.isArray(args.items) ? args.items : [];
    if (rawItems.length === 0) {
      return { ok: false, error: 'Provide at least one item in items[] to log into Disposal / Keep.' };
    }

    const payload = await loadCmmsStatePayload(client);
    const disposals = Array.isArray(payload.disposalItems)
      ? (payload.disposalItems as Record<string, unknown>[])
      : [];
    const existingTags = new Set(
      disposals
        .map((d) => String(d.assetTag || '').replace(/\s+/g, '').toUpperCase())
        .filter(Boolean)
    );

    const todayIso = new Date().toISOString().slice(0, 10);
    const created: Record<string, unknown>[] = [];
    const skippedDuplicates: string[] = [];

    for (const raw of rawItems.slice(0, 50)) {
      if (!raw || typeof raw !== 'object') continue;
      const entry = raw as Record<string, unknown>;
      const model = typeof entry.model === 'string' ? entry.model.trim().slice(0, 140) : '';
      if (!model) continue;
      const assetTag =
        typeof entry.assetTag === 'string'
          ? entry.assetTag.trim().replace(/\s*-\s*/g, '-').slice(0, 60)
          : '';
      const normTag = assetTag.replace(/\s+/g, '').toUpperCase();
      if (normTag && existingTags.has(normTag)) {
        skippedDuplicates.push(assetTag);
        continue;
      }
      if (normTag) existingTags.add(normTag);

      const rawStatus = typeof entry.status === 'string' ? entry.status.trim().toLowerCase() : '';
      const status = rawStatus.includes('keep')
        ? 'Keep'
        : rawStatus.includes('disposal')
          ? 'For Disposal'
          : 'Defective';

      created.push({
        id: `dk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        model,
        brand: typeof entry.brand === 'string' ? entry.brand.trim().slice(0, 80) : '',
        status,
        fromBranch:
          typeof entry.fromBranch === 'string' && entry.fromBranch.trim()
            ? entry.fromBranch.trim().slice(0, 60)
            : 'Main',
        assetTag,
        turnoverDate:
          typeof entry.turnoverDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.turnoverDate.trim())
            ? entry.turnoverDate.trim()
            : todayIso,
        department:
          typeof entry.department === 'string' && entry.department.trim()
            ? entry.department.trim().slice(0, 60)
            : 'IT',
        equipmentType:
          typeof entry.equipmentType === 'string' && entry.equipmentType.trim()
            ? entry.equipmentType.trim().slice(0, 60)
            : 'Peripheral',
        endBranch:
          typeof entry.endBranch === 'string' && entry.endBranch.trim()
            ? entry.endBranch.trim().slice(0, 80)
            : 'Main IT Storage',
        assortedItem:
          typeof entry.assortedItem === 'string' ? entry.assortedItem.trim().slice(0, 260) : '',
        qty:
          entry.qty !== undefined && Number.isFinite(Number(entry.qty))
            ? Math.max(1, Number(entry.qty))
            : 1,
        area:
          typeof entry.area === 'string' && entry.area.trim()
            ? entry.area.trim().slice(0, 80)
            : 'IT Peripherals Box',
      });
    }

    if (created.length === 0) {
      return {
        ok: false,
        error:
          skippedDuplicates.length > 0
            ? `All provided asset tags already exist in Disposal / Keep (${skippedDuplicates.join(', ')}).`
            : 'No valid disposal/keep items could be parsed.',
      };
    }

    payload.disposalItems = [...created, ...disposals];
    await saveCmmsStatePayload(client, payload, operatorUserId);
    const labels = created.map((c) => `${String(c.assetTag || c.model)} (${String(c.status)})`);
    executedActions.push({
      tool: 'create_disposal_items',
      summary: `Logged ${created.length} item(s) into Disposal / Keep`,
      affectedCount: created.length,
      items: labels.slice(0, 12),
    });
    return {
      ok: true,
      createdCount: created.length,
      skippedDuplicates,
      items: created,
    };
  }

  if (toolName === 'create_it_note') {
    const title = typeof args.title === 'string' ? args.title.trim().slice(0, 140) : '';
    const content = typeof args.content === 'string' ? args.content.trim().slice(0, 4000) : '';
    if (!title || !content) {
      return { ok: false, error: 'Both title and content are required to create an IT note.' };
    }
    const category = normalizeAgentNoteCategory(args.category);
    const branchLocation =
      typeof args.branchLocation === 'string' && args.branchLocation.trim()
        ? args.branchLocation.trim().slice(0, 100)
        : 'All Branches';
    const assetCode =
      typeof args.assetCode === 'string' && args.assetCode.trim()
        ? args.assetCode.trim().slice(0, 60)
        : null;
    const pinned = args.pinned === true;
    const nowIso = new Date().toISOString();
    const noteId = `note-agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const author = operatorName || 'IT Operator';

    const noteRow = {
      id: noteId,
      title,
      content,
      category,
      branch_location: branchLocation,
      asset_code: assetCode,
      author,
      pinned,
      created_at: nowIso,
      updated_at: nowIso,
    };

    let storageTarget: 'it_notes' | 'cmms_state' = 'it_notes';
    let { error } = await client.from('it_notes').insert(noteRow);

    if (error && serviceRoleSupabase) {
      // Operator session/worker auth was already verified before entering executeAgentTool.
      const adminRes = await serviceRoleSupabase.from('it_notes').insert(noteRow);
      error = adminRes.error;
    }

    if (error) {
      const primaryErrorMsg = error.message;
      try {
        const payload = await loadCmmsStatePayload(client);
        const existingNotes = Array.isArray(payload.itNotes)
          ? (payload.itNotes as Record<string, unknown>[])
          : [];
        const snapshotNote: ItNote = {
          id: noteId,
          title,
          content,
          category,
          branchLocation,
          ...(assetCode ? { assetCode } : {}),
          author,
          pinned,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        payload.itNotes = [
          snapshotNote,
          ...existingNotes.filter((n) => String(n?.id || '') !== noteId),
        ];
        await saveCmmsStatePayload(client, payload, operatorUserId);
        storageTarget = 'cmms_state';
        error = null;
      } catch (fallbackErr) {
        const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
        return {
          ok: false,
          error: `Failed to save IT note (${primaryErrorMsg}; shared snapshot fallback failed: ${fbMsg}).`,
        };
      }
    }

    executedActions.push({
      tool: 'create_it_note',
      summary: `Created ${category} note "${title}"`,
      affectedCount: 1,
      items: [title],
    });
    return {
      ok: true,
      id: noteId,
      title,
      category,
      branchLocation,
      pinned,
      author,
      storage: storageTarget,
    };
  }

  if (toolName === 'update_delta_alerts') {
    const targetStatus =
      args.status === 'resolved' ? 'resolved' : 'acknowledged';
    const severityFilter =
      typeof args.severity === 'string' ? args.severity.trim().toLowerCase() : '';
    const categoryFilter =
      typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';

    let query = client
      .from('cmms_deltas')
      .select('id, severity, category')
      .eq('status', 'unacknowledged');
    if (severityFilter) query = query.eq('severity', severityFilter);

    const { data: rows, error: fetchErr } = await query.limit(100);
    if (fetchErr) {
      return { ok: false, error: `Failed to load delta alerts: ${fetchErr.message}` };
    }
    const targetIds = (rows ?? [])
      .filter((r) =>
        categoryFilter
          ? String(r.category || '').toLowerCase().includes(categoryFilter)
          : true
      )
      .map((r) => String(r.id));

    if (targetIds.length === 0) {
      return { ok: true, updatedCount: 0, message: 'No matching unacknowledged alerts found.' };
    }

    const nowIso = new Date().toISOString();
    const { error: updateErr } = await client
      .from('cmms_deltas')
      .update({
        status: targetStatus,
        acknowledged_by: operatorName || 'IT Operator',
        acknowledged_at: nowIso,
        updated_at: nowIso,
      })
      .in('id', targetIds);
    if (updateErr) {
      return { ok: false, error: `Failed to update delta alerts: ${updateErr.message}` };
    }

    executedActions.push({
      tool: 'update_delta_alerts',
      summary: `Marked ${targetIds.length} delta alert(s) as ${targetStatus}`,
      affectedCount: targetIds.length,
    });
    return { ok: true, updatedCount: targetIds.length, status: targetStatus };
  }

  if (toolName === 'inspect_cmms_health' || toolName === 'diagnose_and_repair_cmms') {
    const isRepair = toolName === 'diagnose_and_repair_cmms';
    const focus = typeof args.focus === 'string' ? args.focus.trim().toLowerCase() : 'all';
    const payload = await loadCmmsStatePayload(client);
    const assets = Array.isArray(payload.assets)
      ? (payload.assets as Record<string, unknown>[])
      : [];
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const tickets = Array.isArray(payload.helpdeskTickets)
      ? (payload.helpdeskTickets as Record<string, unknown>[])
      : [];

    const assetByCode = new Map<string, Record<string, unknown>>();
    const assetById = new Map<string, Record<string, unknown>>();
    for (const a of assets) {
      if (a.id) assetById.set(String(a.id), a);
      if (a.assetCode) assetByCode.set(String(a.assetCode).trim().toUpperCase(), a);
    }

    const findings: string[] = [];
    const fixesApplied: string[] = [];
    let stateMutated = false;

    const deriveQuarter = (dateStr: string): string => {
      const m = Number(dateStr.split('-')[1]);
      if (!Number.isFinite(m) || m < 1 || m > 12) return 'Q4';
      if (m <= 3) return 'Q1';
      if (m <= 6) return 'Q2';
      if (m <= 9) return 'Q3';
      return 'Q4';
    };

    // 1. Check & repair PM tasks
    let relinkedTasks = 0;
    let normalizedPmMeta = 0;
    const latestDoneDateByAssetKey = new Map<string, string>();
    const nextTasks = tasks.map((t) => {
      const copy = { ...t };
      const code = String(copy.assetCode || '').trim().toUpperCase();
      const matchedAsset = assetByCode.get(code);
      if (matchedAsset && String(copy.assetId || '') !== String(matchedAsset.id || '')) {
        relinkedTasks += 1;
        if (isRepair) {
          copy.assetId = matchedAsset.id;
          stateMutated = true;
        }
      }

      const rawSched = String(copy.scheduledDate || '').replace(/\b20226\b/g, '2026');
      const rawActual = String(copy.actualDate || '').replace(/\b20226\b/g, '2026');
      if (rawSched !== String(copy.scheduledDate || '') || rawActual !== String(copy.actualDate || '')) {
        normalizedPmMeta += 1;
        if (isRepair) {
          copy.scheduledDate = rawSched;
          copy.actualDate = rawActual;
          stateMutated = true;
        }
      }

      const refDate = rawActual || rawSched;
      const derivedYear = Number(refDate.slice(0, 4));
      if ((!copy.year || Number(copy.year) < 1990) && Number.isFinite(derivedYear) && derivedYear > 1990) {
        normalizedPmMeta += 1;
        if (isRepair) {
          copy.year = derivedYear;
          stateMutated = true;
        }
      }
      if (!['Q1', 'Q2', 'Q3', 'Q4'].includes(String(copy.quarter || '')) && /^\d{4}-\d{2}-\d{2}$/.test(refDate)) {
        normalizedPmMeta += 1;
        if (isRepair) {
          copy.quarter = deriveQuarter(refDate);
          stateMutated = true;
        }
      }

      if (copy.status === 'Done' && /^\d{4}-\d{2}-\d{2}$/.test(rawActual)) {
        const key = String(copy.assetId || code);
        const prev = latestDoneDateByAssetKey.get(key) || '';
        if (rawActual > prev) latestDoneDateByAssetKey.set(key, rawActual);
      }

      return copy;
    });

    if (relinkedTasks > 0) {
      findings.push(`${relinkedTasks} PM task(s) had outdated assetId references.`);
      if (isRepair && (focus === 'all' || focus === 'pm')) {
        fixesApplied.push(`Relinked ${relinkedTasks} PM task(s) to their matching asset IDs.`);
      }
    }
    if (normalizedPmMeta > 0) {
      findings.push(`${normalizedPmMeta} PM field(s) had missing year/quarter or malformed date.`);
      if (isRepair && (focus === 'all' || focus === 'pm')) {
        fixesApplied.push(`Normalized ${normalizedPmMeta} PM date/year/quarter metadata field(s).`);
      }
    }

    // 2. Sync Asset lastMaintenanceDate / missing operationalStatus
    let syncedAssets = 0;
    const nextAssets = assets.map((a) => {
      const copy = { ...a };
      const keyById = String(copy.id || '');
      const keyByCode = String(copy.assetCode || '').trim().toUpperCase();
      const newestPm =
        latestDoneDateByAssetKey.get(keyById) || latestDoneDateByAssetKey.get(keyByCode) || '';
      const currentLast = String(copy.lastMaintenanceDate || '');
      if (newestPm && (!/^\d{4}-\d{2}-\d{2}$/.test(currentLast) || newestPm > currentLast)) {
        syncedAssets += 1;
        if (isRepair && (focus === 'all' || focus === 'assets')) {
          copy.lastMaintenanceDate = newestPm;
          stateMutated = true;
        }
      }
      if (!copy.operationalStatus) {
        syncedAssets += 1;
        if (isRepair && (focus === 'all' || focus === 'assets')) {
          copy.operationalStatus = 'OPERATIONAL';
          stateMutated = true;
        }
      }
      return copy;
    });

    if (syncedAssets > 0) {
      findings.push(`${syncedAssets} asset(s) had stale lastMaintenanceDate or missing status.`);
      if (isRepair && (focus === 'all' || focus === 'assets')) {
        fixesApplied.push(`Synced lastMaintenanceDate/status on ${syncedAssets} asset(s).`);
      }
    }

    // 3. Helpdesk date typos
    let fixedTicketDates = 0;
    const nextTickets = tickets.map((tk) => {
      const d = String(tk.date || '');
      const ds = String(tk.dateStart || '');
      const df = String(tk.dateFinish || '');
      if (/\b20226\b/.test(d) || /\b20226\b/.test(ds) || /\b20226\b/.test(df)) {
        fixedTicketDates += 1;
        if (isRepair && (focus === 'all' || focus === 'helpdesk')) {
          stateMutated = true;
          return {
            ...tk,
            date: d.replace(/\b20226\b/g, '2026'),
            dateStart: ds.replace(/\b20226\b/g, '2026'),
            dateFinish: df.replace(/\b20226\b/g, '2026'),
          };
        }
      }
      return tk;
    });
    if (fixedTicketDates > 0) {
      findings.push(`${fixedTicketDates} helpdesk ticket(s) contained a 20226 year typo.`);
      if (isRepair && (focus === 'all' || focus === 'helpdesk')) {
        fixesApplied.push(`Fixed year typo on ${fixedTicketDates} helpdesk ticket(s).`);
      }
    }

    if (isRepair && stateMutated) {
      if (focus === 'all' || focus === 'pm') payload.maintenanceTasks = nextTasks;
      if (focus === 'all' || focus === 'assets') payload.assets = nextAssets;
      if (focus === 'all' || focus === 'helpdesk') payload.helpdeskTickets = nextTickets;
      await saveCmmsStatePayload(client, payload, operatorUserId);
    }

    // 4. Inspect & clear stuck monitor_state errors
    const { data: monitorRows } = await client
      .from('monitor_state')
      .select('id, last_sync_status, last_error');
    const errorMonitors = (monitorRows ?? []).filter(
      (r) => String(r.last_sync_status || '').toLowerCase() === 'error' || Boolean(r.last_error)
    );
    if (errorMonitors.length > 0) {
      findings.push(
        `${errorMonitors.length} background monitor worker(s) recorded an error state (${errorMonitors.map((r) => r.id).join(', ')}).`
      );
      if (isRepair && (focus === 'all' || focus === 'monitor')) {
        await client
          .from('monitor_state')
          .update({
            last_sync_status: 'idle',
            last_error: null,
            updated_at: new Date().toISOString(),
          })
          .in(
            'id',
            errorMonitors.map((r) => String(r.id))
          );
        fixesApplied.push(
          `Cleared stuck error state on ${errorMonitors.map((r) => r.id).join(', ')}.`
        );
      }
    }

    if (isRepair && fixesApplied.length > 0) {
      executedActions.push({
        tool: 'diagnose_and_repair_cmms',
        summary: `Repaired ${fixesApplied.length} CMMS issue group(s)`,
        affectedCount: fixesApplied.length,
        items: fixesApplied,
      });
    }

    return {
      ok: true,
      mode: isRepair ? 'repair' : 'inspect',
      healthy: findings.length === 0 || (isRepair && fixesApplied.length >= findings.length),
      findingsCount: findings.length,
      findings,
      fixesApplied,
      summary:
        findings.length === 0
          ? 'All CMMS tables, PM links, asset dates, and monitor states are healthy.'
          : isRepair
          ? `Analyzed ${findings.length} issue(s) and applied ${fixesApplied.length} repair(s).`
          : `Detected ${findings.length} issue(s) ready for repair.`,
    };
  }

  if (toolName === 'check_telegram_bot') {
    const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const defaultChatId = (process.env.TELEGRAM_DEFAULT_CHAT_ID || '').trim();
    const allowedRaw = (process.env.TELEGRAM_ALLOWED_CHAT_IDS || '').trim();
    const allowedIds = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!botToken) {
      return {
        ok: false,
        configured: false,
        error: 'TELEGRAM_BOT_TOKEN is not configured on this server.',
        setupHint:
          'Set TELEGRAM_BOT_TOKEN and TELEGRAM_DEFAULT_CHAT_ID (or TELEGRAM_ALLOWED_CHAT_IDS) in server environment secrets.',
      };
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { username?: string; first_name?: string };
      description?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        configured: true,
        reachable: false,
        error: data.description || `Telegram API returned HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      configured: true,
      reachable: true,
      botUsername: data.result?.username ? `@${data.result.username}` : data.result?.first_name || 'Telegram Bot',
      hasTargetChatId: Boolean(defaultChatId || allowedIds.length > 0),
      allowedChatCount: allowedIds.length,
    };
  }

  if (toolName === 'predict_with_impulse') {
    const depId = typeof args.deploymentId === 'string' ? args.deploymentId.trim() : undefined;
    const rawInputs =
      args.inputs && typeof args.inputs === 'object' && !Array.isArray(args.inputs)
        ? (args.inputs as Record<string, unknown>)
        : null;
    if (!rawInputs) {
      return {
        ok: false,
        error: 'Provide an inputs object containing the feature values expected by the Impulse model.',
      };
    }
    const result = await runImpulsePrediction({ deploymentId: depId, inputs: rawInputs });
    if (!result.ok) {
      return {
        ok: false,
        configured: Boolean(getImpulseApiKey()),
        deploymentId: result.deploymentId || null,
        error: result.error,
      };
    }
    return {
      ok: true,
      deploymentId: result.deploymentId,
      prediction: result.data,
    };
  }

  if (toolName === 'send_telegram_message') {
    const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!botToken) {
      return {
        ok: false,
        error: 'TELEGRAM_BOT_TOKEN is not configured on this server.',
      };
    }

    const allowedRaw = (process.env.TELEGRAM_ALLOWED_CHAT_IDS || '').trim();
    const allowedIds = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const defaultChatId = (process.env.TELEGRAM_DEFAULT_CHAT_ID || '').trim() || allowedIds[0] || '';
    const requestedChatId = typeof args.chatId === 'string' ? args.chatId.trim() : '';
    const targetChatId = requestedChatId || defaultChatId;

    if (!targetChatId) {
      return {
        ok: false,
        error:
          'No target Telegram chat ID is configured. Set TELEGRAM_DEFAULT_CHAT_ID or TELEGRAM_ALLOWED_CHAT_IDS (send /id to your bot in Telegram to get your chat ID).',
      };
    }
    if (!/^-?\d+$/.test(targetChatId)) {
      return { ok: false, error: 'Telegram chatId must be a valid numeric ID.' };
    }
    if (allowedIds.length > 0 && !allowedIds.includes(targetChatId)) {
      return {
        ok: false,
        error: 'Target chatId is not in TELEGRAM_ALLOWED_CHAT_IDS.',
      };
    }

    const text = typeof args.message === 'string' ? args.message.trim().slice(0, 3900) : '';
    if (!text) {
      return { ok: false, error: 'Message text cannot be empty.' };
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: targetChatId,
        text,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.description || `Telegram sendMessage failed (HTTP ${res.status}).`,
      };
    }

    executedActions.push({
      tool: 'send_telegram_message',
      summary: `Sent message to Telegram chat ${targetChatId}`,
      affectedCount: 1,
      items: [text.slice(0, 80)],
    });
    return {
      ok: true,
      chatId: targetChatId,
      messageId: data.result?.message_id ?? null,
    };
  }

  return { ok: false, error: `Unknown tool: ${toolName}` };
}



const DATA_DIR = path.resolve(__dirname, '.data');
const DATA_FILE = path.join(DATA_DIR, 'team-collab.json');

interface TeamCollabStore {
  version: number;
  messages: TeamChatMessage[];
  notes: ItNote[];
}

const VALID_CHANNELS = new Set<ChatChannel>([
  'general-it',
  'branch-support',
  'maintenance-ops',
  'parts-procurement',
]);

const VALID_NOTE_CATEGORIES = new Set<NoteCategory>([
  'Handover',
  'Runbook',
  'Incident',
  'Maintenance',
  'Config',
]);

const SEED_TEAM_STORE: TeamCollabStore = {
  version: 1,
  messages: [
    {
      id: 'msg-seed-001',
      channel: 'general-it',
      sender: 'Mac',
      senderRole: 'IT Lead',
      content:
        'Morning team — Q4 BIS Main Tanza Server backup restore drill passed. Remember to log actual dates in Preventive Maint. once branch PM sheets are signed.',
      assetCode: '00510-01',
      branchLocation: 'Main',
      createdAt: '2026-11-15T08:15:00.000Z',
    },
    {
      id: 'msg-seed-002',
      channel: 'branch-support',
      sender: 'Francis',
      senderRole: 'IT Support',
      content:
        'Heading to Conchu Dispatch Bay 1 for HP M404dn fuser bushing inspection. AnyDesk relay on Conchu server is verified online.',
      assetCode: '00542-01',
      branchLocation: 'Conchu',
      createdAt: '2026-11-15T08:42:00.000Z',
    },
    {
      id: 'msg-seed-003',
      channel: 'maintenance-ops',
      sender: 'Vhon',
      senderRole: 'IT Support',
      content:
        'Conchu Core PoE Switch 24-Port cleaned and verified at 58W load. Camera D4 PoE boot reseated, monitoring packet loss.',
      assetCode: '00519-04',
      branchLocation: 'Conchu',
      createdAt: '2026-11-15T09:10:00.000Z',
    },
    {
      id: 'msg-seed-004',
      channel: 'parts-procurement',
      sender: 'Mac',
      senderRole: 'IT Lead',
      content:
        'Follow up with Jack on urgent 500GB NVMe SSDs and 12V 9Ah UPS batteries — Bacoor NVR UPS already retired.',
      assetCode: '00604-05',
      branchLocation: 'Bacoor',
      createdAt: '2026-11-15T09:28:00.000Z',
    },
  ],
  notes: [
    {
      id: 'note-seed-001',
      title: 'Q4 Shift Handover — Conchu & Amaya Priority Items',
      content:
        '1. Conchu Dispatch Laser Printer (00542-01): Fuser bushing noise reported during heavy waybill printing.\n2. Amaya Sales MFC-L3750CDW (00571-02): Marked DOWN awaiting DR263CL drum kit.\n3. Conchu CCTV D4 (192.168.110.14): Monitor PoE stability after RJ45 boot replacement.',
      category: 'Handover',
      branchLocation: 'Conchu',
      assetCode: '00542-01',
      author: 'Mac',
      pinned: true,
      createdAt: '2026-11-15T08:05:00.000Z',
      updatedAt: '2026-11-15T08:05:00.000Z',
    },
    {
      id: 'note-seed-002',
      title: 'BIS Main Tanza Server — AnyDesk & SQL Maintenance Runbook',
      content:
        'AnyDesk ID: 412889501. Before rebooting ML350 Gen10, confirm Accounting & Dispatch users are logged out of BIS ERP, check APC Smart-UPS 3000 battery capacity (>90%), and verify RAID-10 status in HPE Smart Storage Administrator.',
      category: 'Runbook',
      branchLocation: 'Main',
      assetCode: '00510-01',
      author: 'Mac',
      pinned: true,
      createdAt: '2026-11-14T16:20:00.000Z',
      updatedAt: '2026-11-14T16:20:00.000Z',
    },
    {
      id: 'note-seed-003',
      title: 'Bacoor NVR Rack UPS Battery Replacement Spec',
      content:
        'Decommissioned APC Back-UPS Pro 1500VA (00604-05) requires 2x 12V 9Ah SLA batteries (F2 terminals) for spare refurbishment. Coordinate turnover pickup with Main Warehouse.',
      category: 'Incident',
      branchLocation: 'Bacoor',
      assetCode: '00604-05',
      author: 'Vhon',
      pinned: false,
      createdAt: '2026-11-13T11:45:00.000Z',
      updatedAt: '2026-11-13T11:45:00.000Z',
    },
    {
      id: 'note-seed-004',
      title: 'Conchu CCTV Subnet Reservation Map',
      content:
        'Conchu NVR cameras use static 192.168.110.11 - 192.168.110.20 outside DHCP pool (.50-.200). PoE ports 1-8 on UniFi Switch 24 PoE (00519-04) are labeled D1-D8.',
      category: 'Config',
      branchLocation: 'Conchu',
      assetCode: '00519-04',
      author: 'Francis',
      pinned: false,
      createdAt: '2026-11-12T14:00:00.000Z',
      updatedAt: '2026-11-12T14:00:00.000Z',
    },
  ],
};

function ensureStore(): TeamCollabStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, JSON.stringify(SEED_TEAM_STORE, null, 2), 'utf8');
      return structuredClone(SEED_TEAM_STORE);
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TeamCollabStore>;
    return {
      version: 1,
      messages: Array.isArray(parsed.messages)
        ? parsed.messages
        : structuredClone(SEED_TEAM_STORE.messages),
      notes: Array.isArray(parsed.notes)
        ? parsed.notes
        : structuredClone(SEED_TEAM_STORE.notes),
    };
  } catch (err) {
    console.error('Failed to read team-collab.json, falling back to seed:', err);
    return structuredClone(SEED_TEAM_STORE);
  }
}

function saveStore(store: TeamCollabStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.error('Failed to persist team-collab.json:', err);
  }
}

function sanitizeChannel(ch: unknown): ChatChannel {
  if (typeof ch === 'string' && VALID_CHANNELS.has(ch as ChatChannel)) {
    return ch as ChatChannel;
  }
  return 'general-it';
}

function sanitizeCategory(cat: unknown): NoteCategory {
  if (typeof cat === 'string' && VALID_NOTE_CATEGORIES.has(cat as NoteCategory)) {
    return cat as NoteCategory;
  }
  return 'Handover';
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

async function hydrateStoreFromSupabase(
  fallback: TeamCollabStore
): Promise<TeamCollabStore> {
  if (!serverSupabase) return fallback;
  try {
    const [chatRes, noteRes] = await Promise.all([
      serverSupabase
        .from('team_chat_messages')
        .select('*')
        .order('created_at', { ascending: true }),
      serverSupabase
        .from('it_notes')
        .select('*')
        .order('updated_at', { ascending: false }),
    ]);

    if (chatRes.error || noteRes.error) {
      return fallback;
    }

    const messages: TeamChatMessage[] = (chatRes.data ?? []).map((r) => ({
      id: String(r.id),
      channel: sanitizeChannel(r.channel),
      sender: String(r.sender),
      senderRole: r.sender_role ? String(r.sender_role) : undefined,
      content: String(r.content),
      assetCode: r.asset_code ? String(r.asset_code) : undefined,
      branchLocation: r.branch_location ? String(r.branch_location) : undefined,
      createdAt: String(r.created_at),
    }));

    const notes: ItNote[] = (noteRes.data ?? []).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      content: String(r.content),
      category: sanitizeCategory(r.category),
      branchLocation: String(r.branch_location || 'All Branches'),
      assetCode: r.asset_code ? String(r.asset_code) : undefined,
      author: String(r.author),
      pinned: Boolean(r.pinned),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    if (messages.length === 0 && notes.length === 0) {
      return fallback;
    }

    return { version: 1, messages, notes };
  } catch {
    return fallback;
  }
}

async function startServer(): Promise<void> {
  const store = await hydrateStoreFromSupabase(ensureStore());
  const app = express();
  const defaultJsonParser = express.json({ limit: '1mb' });
  const chatJsonParser = express.json({ limit: '10mb' });
  app.use((req, res, next) => {
    if (
      req.url === '/api/agent/chat' ||
      req.url === '/TRISTELLAR-IT/api/agent/chat'
    ) {
      return chatJsonParser(req, res, next);
    }
    return defaultJsonParser(req, res, next);
  });
  app.use((req, _res, next) => {
    if (
      req.url === '/TRISTELLAR-IT/api' ||
      req.url.startsWith('/TRISTELLAR-IT/api/')
    ) {
      req.url = req.url.slice('/TRISTELLAR-IT'.length);
    }
    next();
  });

  const configuredAllowedOrigins = new Set<string>();
  const addConfiguredOrigin = (raw: string | undefined) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        configuredAllowedOrigins.add(parsed.origin.toLowerCase());
      }
    } catch {
      // ignore invalid origin entries
    }
  };
  addConfiguredOrigin(process.env.APP_URL);
  for (const part of String(process.env.ALLOWED_ORIGINS || '').split(',')) {
    addConfiguredOrigin(part);
  }

  const isAllowedOrigin = (originHeader: string | undefined, req: http.IncomingMessage): boolean => {
    if (!originHeader) return true;
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const originLower = parsed.origin.toLowerCase();
      if (configuredAllowedOrigins.has(originLower)) return true;

      const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
      const requestHost = (forwardedHost || String(req.headers.host || '')).toLowerCase();
      if (requestHost && parsed.host.toLowerCase() === requestHost) return true;

      if (process.env.NODE_ENV !== 'production') {
        const host = parsed.hostname.toLowerCase();
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  type VerifiedTeamAuth = {
    label: string;
    role: string;
    dbClient: SupabaseClient | null;
  };

  const verifyTeamRequestAuth = async (req: http.IncomingMessage): Promise<VerifiedTeamAuth | null> => {
    const authHeader = String(req.headers.authorization || '').trim();
    const bearerFromHeader = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const secretHeader = String(req.headers['x-monitor-secret'] || '').trim();
    let tokenFromQuery = '';
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      tokenFromQuery = (reqUrl.searchParams.get('token') || '').trim();
    } catch {
      tokenFromQuery = '';
    }
    const bearerToken = bearerFromHeader || tokenFromQuery;

    if (
      Boolean(MONITOR_SYNC_SECRET) &&
      (constantTimeMatch(MONITOR_SYNC_SECRET, secretHeader) ||
        constantTimeMatch(MONITOR_SYNC_SECRET, bearerToken))
    ) {
      return {
        label: 'IT Automation',
        role: 'TRISTELLAR IT',
        dbClient: serviceRoleSupabase || serverSupabase,
      };
    }

    if (bearerToken && serverSupabase) {
      try {
        const { data: userData, error: authError } = await serverSupabase.auth.getUser(
          bearerToken
        );
        if (!authError && userData.user) {
          const email = userData.user.email || '';
          const fallbackName = email ? email.split('@')[0] : 'IT Tech';
          const metaName =
            typeof userData.user.user_metadata?.full_name === 'string' &&
            userData.user.user_metadata.full_name.trim()
              ? userData.user.user_metadata.full_name.trim().slice(0, 48)
              : fallbackName.slice(0, 48);
          return {
            label: metaName,
            role: 'TRISTELLAR IT',
            dbClient: createUserScopedSupabase(bearerToken),
          };
        }
      } catch {
        return null;
      }
    }
    return null;
  };

  app.use('/api', (req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin) {
      if (!isAllowedOrigin(origin, req)) {
        if (req.method === 'OPTIONS') {
          return res.status(403).end();
        }
        return res.status(403).json({ error: 'Origin not allowed.' });
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-monitor-secret'
    );
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  const httpServer = http.createServer(app);
  const wsAuthByRequest = new WeakMap<http.IncomingMessage, VerifiedTeamAuth>();
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws/team',
    verifyClient: (info, done) => {
      const origin = typeof info.req.headers.origin === 'string' ? info.req.headers.origin : undefined;
      if (origin && !isAllowedOrigin(origin, info.req)) {
        done(false, 403, 'Forbidden');
        return;
      }
      verifyTeamRequestAuth(info.req)
        .then((auth) => {
          if (!auth) {
            done(false, 401, 'Unauthorized');
            return;
          }
          wsAuthByRequest.set(info.req, auth);
          done(true);
        })
        .catch(() => {
          done(false, 401, 'Unauthorized');
        });
    },
  });

  wss.on('error', (err) => {
    console.error('WebSocket server error:', err);
  });

  const clients = new Map<WebSocket, OnlinePresenceUser>();
  const socketDbClients = new Map<WebSocket, SupabaseClient | null>();

  const getOnlineUsers = (): OnlinePresenceUser[] => {
    const unique = new Map<string, OnlinePresenceUser>();
    for (const user of clients.values()) {
      unique.set(user.clientId, user);
    }
    return Array.from(unique.values());
  };

  const broadcast = (payload: unknown): void => {
    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const broadcastPresence = (): void => {
    broadcast({
      type: 'presence:update',
      onlineUsers: getOnlineUsers(),
    });
  };

  wss.on('connection', (socket: WebSocket, req: http.IncomingMessage) => {
    const auth = wsAuthByRequest.get(req);
    if (!auth) {
      socket.close(1008, 'Unauthorized');
      return;
    }

    const defaultClient: OnlinePresenceUser = {
      clientId: makeId('cli'),
      userName: auth.label,
      role: auth.role,
    };
    clients.set(socket, defaultClient);
    socketDbClients.set(socket, auth.dbClient);

    // Send authoritative state only after successful authentication
    socket.send(
      JSON.stringify({
        type: 'team:init',
        messages: store.messages,
        notes: store.notes,
        onlineUsers: getOnlineUsers(),
      })
    );

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'presence:join') {
          const clientId =
            typeof msg.clientId === 'string' && msg.clientId.trim()
              ? msg.clientId.trim().slice(0, 64)
              : defaultClient.clientId;
          const userName =
            typeof msg.userName === 'string' && msg.userName.trim()
              ? msg.userName.trim().slice(0, 48)
              : 'IT Tech';
          const role =
            typeof msg.role === 'string' && msg.role.trim()
              ? msg.role.trim().slice(0, 48)
              : 'TRISTELLAR IT';
          clients.set(socket, { clientId, userName, role });
          broadcastPresence();
          return;
        }

        if (type === 'chat:send') {
          const incoming = (msg.message ?? msg) as Record<string, unknown>;
          const content =
            typeof incoming.content === 'string' ? incoming.content.trim() : '';
          if (!content) return;

          const id =
            typeof incoming.id === 'string' && incoming.id.trim()
              ? incoming.id.trim().slice(0, 64)
              : makeId('msg');

          // Idempotent create: skip if message ID already recorded
          if (store.messages.some((m) => m.id === id)) {
            return;
          }

          const created: TeamChatMessage = {
            id,
            channel: sanitizeChannel(incoming.channel),
            sender:
              typeof incoming.sender === 'string' && incoming.sender.trim()
                ? incoming.sender.trim().slice(0, 48)
                : clients.get(socket)?.userName || 'IT Tech',
            senderRole:
              typeof incoming.senderRole === 'string' && incoming.senderRole.trim()
                ? incoming.senderRole.trim().slice(0, 48)
                : clients.get(socket)?.role || 'TRISTELLAR IT',
            content: content.slice(0, 2000),
            assetCode:
              typeof incoming.assetCode === 'string' && incoming.assetCode.trim()
                ? incoming.assetCode.trim().slice(0, 48)
                : undefined,
            branchLocation:
              typeof incoming.branchLocation === 'string' &&
              incoming.branchLocation.trim()
                ? incoming.branchLocation.trim().slice(0, 48)
                : undefined,
            createdAt:
              typeof incoming.createdAt === 'string' && incoming.createdAt.trim()
                ? incoming.createdAt
                : new Date().toISOString(),
          };

          store.messages = [...store.messages, created].slice(-400);
          saveStore(store);
          const wsDb = socketDbClients.get(socket);
          if (wsDb) {
            wsDb
              .from('team_chat_messages')
              .upsert(
                {
                  id: created.id,
                  channel: created.channel,
                  sender: created.sender,
                  sender_role: created.senderRole || 'IT Support',
                  content: created.content,
                  asset_code: created.assetCode || null,
                  branch_location: created.branchLocation || null,
                  created_at: created.createdAt,
                },
                { onConflict: 'id' }
              )
              .then(() => undefined, () => undefined);
          }
          broadcast({ type: 'chat:created', message: created });
          return;
        }

        if (type === 'chat:delete') {
          const id = typeof msg.id === 'string' ? msg.id.trim() : '';
          if (!id) return;
          const prevLen = store.messages.length;
          store.messages = store.messages.filter((m) => m.id !== id);
          if (store.messages.length !== prevLen) {
            saveStore(store);
            const wsDb = socketDbClients.get(socket);
            if (wsDb) {
              wsDb
                .from('team_chat_messages')
                .delete()
                .eq('id', id)
                .then(() => undefined, () => undefined);
            }
            broadcast({ type: 'chat:deleted', id });
          }
          return;
        }

        if (type === 'note:upsert') {
          const incoming = (msg.note ?? msg) as Record<string, unknown>;
          const title = typeof incoming.title === 'string' ? incoming.title.trim() : '';
          const content =
            typeof incoming.content === 'string' ? incoming.content.trim() : '';
          if (!title && !content) return;

          const now = new Date().toISOString();
          const id =
            typeof incoming.id === 'string' && incoming.id.trim()
              ? incoming.id.trim().slice(0, 64)
              : makeId('note');

          const existing = store.notes.find((n) => n.id === id);
          const upserted: ItNote = {
            id,
            title: (title || 'Untitled IT Note').slice(0, 140),
            content: content.slice(0, 5000),
            category: sanitizeCategory(incoming.category),
            branchLocation:
              typeof incoming.branchLocation === 'string' &&
              incoming.branchLocation.trim()
                ? incoming.branchLocation.trim().slice(0, 48)
                : 'All Branches',
            assetCode:
              typeof incoming.assetCode === 'string' && incoming.assetCode.trim()
                ? incoming.assetCode.trim().slice(0, 48)
                : undefined,
            author:
              typeof incoming.author === 'string' && incoming.author.trim()
                ? incoming.author.trim().slice(0, 48)
                : existing?.author || clients.get(socket)?.userName || 'IT Tech',
            pinned: Boolean(incoming.pinned),
            createdAt: existing?.createdAt || (typeof incoming.createdAt === 'string' ? incoming.createdAt : now),
            updatedAt: now,
          };

          if (existing) {
            store.notes = store.notes.map((n) => (n.id === id ? upserted : n));
          } else {
            store.notes = [upserted, ...store.notes];
          }
          saveStore(store);
          const wsDb = socketDbClients.get(socket);
          if (wsDb) {
            wsDb
              .from('it_notes')
              .upsert(
                {
                  id: upserted.id,
                  title: upserted.title,
                  content: upserted.content,
                  category: upserted.category,
                  branch_location: upserted.branchLocation,
                  asset_code: upserted.assetCode || null,
                  author: upserted.author,
                  pinned: upserted.pinned,
                  created_at: upserted.createdAt,
                  updated_at: upserted.updatedAt,
                },
                { onConflict: 'id' }
              )
              .then(() => undefined, () => undefined);
          }
          broadcast({ type: 'note:upserted', note: upserted });
          return;
        }

        if (type === 'note:delete') {
          const id = typeof msg.id === 'string' ? msg.id.trim() : '';
          if (!id) return;
          const prevLen = store.notes.length;
          store.notes = store.notes.filter((n) => n.id !== id);
          if (store.notes.length !== prevLen) {
            saveStore(store);
            const wsDb = socketDbClients.get(socket);
            if (wsDb) {
              wsDb
                .from('it_notes')
                .delete()
                .eq('id', id)
                .then(() => undefined, () => undefined);
            }
            broadcast({ type: 'note:deleted', id });
          }
        }
      } catch (err) {
        console.error('Invalid WS payload:', err);
      }
    });

    socket.on('close', () => {
      clients.delete(socket);
      socketDbClients.delete(socket);
      broadcastPresence();
    });
  });

  // REST Endpoints
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/team/state', async (req: Request, res: Response) => {
    const auth = await verifyTeamRequestAuth(req);
    if (!auth) {
      return res.status(401).json({ error: 'Unauthorized: sign in to CMMS first.' });
    }
    return res.json({
      messages: store.messages,
      notes: store.notes,
      onlineUsers: getOnlineUsers(),
    });
  });

  app.post('/api/monitor/sync', async (req: Request, res: Response) => {
    try {
      if (!isValidSupabaseUrl || !SUPABASE_CLIENT_KEY) {
        return res.status(500).json({
          error: 'Supabase is not configured on the server.',
        });
      }

      const authHeader = String(req.headers.authorization || '').trim();
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const headerSecret = String(req.headers['x-monitor-secret'] || '').trim();
      const isWorkerSecret =
        Boolean(MONITOR_SYNC_SECRET) &&
        (constantTimeMatch(MONITOR_SYNC_SECRET, headerSecret) ||
          constantTimeMatch(MONITOR_SYNC_SECRET, bearerToken));

      let dbClient: SupabaseClient | null = null;

      if (isWorkerSecret) {
        dbClient = serviceRoleSupabase || serverSupabase;
      } else if (bearerToken && serverSupabase) {
        const { data: userData, error: authError } = await serverSupabase.auth.getUser(
          bearerToken
        );
        if (authError || !userData.user) {
          return res.status(401).json({
            error: 'Unauthorized: valid Supabase session token required.',
          });
        }
        dbClient = createUserScopedSupabase(bearerToken);
      } else {
        return res.status(401).json({
          error: 'Unauthorized: missing authentication token.',
        });
      }

      if (!dbClient) {
        return res.status(500).json({
          error: 'Failed to initialize Supabase client for monitor sync.',
        });
      }

      const syncStartedAt = new Date().toISOString();
      const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        resetWindowHours?: unknown;
      };
      const requestedHours =
        typeof bodyObj.resetWindowHours === 'number' &&
        Number.isFinite(bodyObj.resetWindowHours)
          ? Math.min(720, Math.max(1, bodyObj.resetWindowHours))
          : null;

      // 1. Read last_checked_at watermark from monitor_state
      const { data: watermarkRow, error: watermarkErr } = await dbClient
        .from('monitor_state')
        .select('id, last_checked_at')
        .eq('id', MONITOR_STATE_ID)
        .maybeSingle();

      if (watermarkErr) {
        return res.status(500).json({
          error: `Unable to read monitor_state: ${watermarkErr.message}`,
        });
      }

      const fallbackWatermark = new Date(
        Date.now() - (requestedHours ?? 24) * 60 * 60 * 1000
      ).toISOString();
      const previousWatermark =
        requestedHours !== null
          ? fallbackWatermark
          : watermarkRow?.last_checked_at
            ? String(watermarkRow.last_checked_at)
            : fallbackWatermark;

      // 2. Collect only records added or updated since previousWatermark
      const deltas = await collectDeltasSince(dbClient, previousWatermark);

      // 3. Exit early WITHOUT calling Gemini when there are no deltas
      if (deltas.length === 0) {
        const { error: upsertIdleErr } = await dbClient.from('monitor_state').upsert(
          {
            id: MONITOR_STATE_ID,
            last_checked_at: syncStartedAt,
            last_sync_status: 'no_deltas',
            last_delta_count: 0,
            last_error: null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
        if (upsertIdleErr) {
          return res.status(500).json({
            error: `Failed to update monitor_state watermark: ${upsertIdleErr.message}`,
          });
        }

        return res.json({
          synced: true,
          skippedGemini: true,
          deltasFound: 0,
          upserted: 0,
          previousWatermark,
          lastCheckedAt: syncStartedAt,
          message: 'No new or updated CMMS records since last check.',
        });
      }

      // 4. Summarize only the delta items on the server side with Gemini
      let aiSummaries: Awaited<ReturnType<typeof summarizeDeltasWithGemini>>;
      try {
        aiSummaries = await summarizeDeltasWithGemini(deltas);
      } catch (geminiErr) {
        const message =
          geminiErr instanceof Error ? geminiErr.message : 'Gemini summarization failed.';
        const statusCode = geminiErr instanceof GeminiAuthError ? 401 : 500;
        if (geminiErr instanceof GeminiAuthError) {
          console.warn('Monitor sync auth warning:', geminiErr.message);
        }
        await dbClient.from('monitor_state').upsert(
          {
            id: MONITOR_STATE_ID,
            last_checked_at: previousWatermark,
            last_sync_status: 'error',
            last_delta_count: deltas.length,
            last_error: message.slice(0, 500),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
        return res.status(statusCode).json({ error: message });
      }

      const deltaBySourceKey = new Map<string, RawDeltaCandidate>();
      for (const d of deltas) {
        deltaBySourceKey.set(d.sourceKey, d);
      }

      const nowIso = new Date().toISOString();
      const rowsToUpsert = aiSummaries
        .map((summaryItem) => {
          const matched = deltaBySourceKey.get(summaryItem.sourceKey);
          if (!matched) return null;
          const idHash = crypto
            .createHash('sha256')
            .update(matched.sourceKey)
            .digest('hex')
            .slice(0, 16);
          return {
            id: `delta-${idHash}`,
            source_key: matched.sourceKey,
            source_table: matched.sourceTable,
            source_id: matched.sourceId,
            category: summaryItem.category,
            severity: summaryItem.severity,
            title: summaryItem.title,
            summary: summaryItem.summary,
            status: 'unacknowledged',
            payload: matched.excerpt,
            detected_at: matched.changedAt,
            updated_at: nowIso,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

      if (rowsToUpsert.length === 0) {
        return res.status(500).json({
          error: 'Gemini did not return structured alerts matching the detected delta keys.',
        });
      }

      // 5. Upsert deduplicated delta alerts by unique source_key
      const { error: upsertDeltasErr } = await dbClient
        .from('cmms_deltas')
        .upsert(rowsToUpsert, { onConflict: 'source_key' });

      if (upsertDeltasErr) {
        return res.status(500).json({
          error: `Failed to upsert cmms_deltas: ${upsertDeltasErr.message}`,
        });
      }

      // 6. Advance monitor_state watermark
      const { error: updateStateErr } = await dbClient.from('monitor_state').upsert(
        {
          id: MONITOR_STATE_ID,
          last_checked_at: syncStartedAt,
          last_sync_status: 'ok',
          last_delta_count: rowsToUpsert.length,
          last_error: null,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );

      if (updateStateErr) {
        return res.status(500).json({
          error: `Failed to update monitor_state: ${updateStateErr.message}`,
        });
      }

      return res.json({
        synced: true,
        skippedGemini: false,
        deltasFound: deltas.length,
        upserted: rowsToUpsert.length,
        previousWatermark,
        lastCheckedAt: syncStartedAt,
      });
    } catch (err) {
      if (err instanceof GeminiQuotaError || isGeminiQuotaExceeded(err)) {
        return res.status(429).json({
          error:
            err instanceof GeminiQuotaError
              ? err.message
              : 'Gemini API rate limit or quota reached. Please wait a minute and retry, or check your Gemini API quota in Google AI Studio.',
        });
      }
      if (isGeminiTransientError(err)) {
        return res.status(503).json({
          error:
            'The AI model is experiencing temporary high demand across Gemini servers. Please retry in a few seconds.',
        });
      }
      console.error('Monitor sync error:', sanitizeGeminiErrorDetail(err) || err);
      const detail = sanitizeGeminiErrorDetail(err);
      const message =
        detail || (err instanceof Error ? err.message : 'Unexpected monitor sync error.');
      return res.status(500).json({ error: message });
    }
  });

  const commonsPhotoCache = new Map<string, { photoUrl: string; matched: boolean; matchedBy: string }>();
  const COMMONS_REJECT_TITLE_RX =
    /crossing|building|headquarters|\bhq\b|\bvan\b|\btruck\b|\bcar\b|\bstreet\b|\bvillage\b|\broute\b|\broad\b|\bmap\b|waveform|diagram|schematic|chart|\blogo\b|\bicon\b|stamp|envelope|\bdisc\b|\bcd\b|manual|\bbox\b|motherboard|\bpcb\b|disassembly|wikipedia|wikibooks|\.pdf|\.svg|\.ogg/i;
  const COMMONS_HARDWARE_NOUN_RX =
    /printer|laptop|notebook|desktop|computer|monitor|scanner|switch|router|\bups\b|server|mouse|keyboard|access\s*point|webcam|projector|nas|workstation|thinkpad|optiplex|prodesk|laserjet|proliant/i;

  async function lookupCommonsHardwarePhoto(input: {
    brand: string;
    model: string;
    equipmentName: string;
  }): Promise<{ photoUrl: string; matched: boolean; matchedBy: string }> {
    const brand = input.brand.trim();
    const model = input.model.trim();
    const cacheKey = `${brand.toLowerCase()}|${model.toLowerCase()}`;
    const cached = commonsPhotoCache.get(cacheKey);
    if (cached) return cached;

    if (brand.length < 2 || model.length < 2) {
      return { photoUrl: 'N/A', matched: false, matchedBy: 'Insufficient brand/model details' };
    }

    const modelTokens = model
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    const brandToken = brand.toLowerCase().split(/[^a-z0-9]+/).find((t) => t.length >= 2) || '';
    if (!brandToken || modelTokens.length === 0) {
      return { photoUrl: 'N/A', matched: false, matchedBy: 'Insufficient model tokens' };
    }

    try {
      const searchQuery = `intitle:"${brand}" ${modelTokens.slice(0, 2).join(' ')}`;
      const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=${encodeURIComponent(
        searchQuery
      )}&prop=imageinfo&iiprop=url|mime&iiurlwidth=500&format=json`;
      const resp = await fetch(apiUrl, {
        headers: { 'User-Agent': 'TRISTELLAR-CMMS/1.0 (https://tristellar.local)' },
        signal: AbortSignal.timeout(4000),
      });
      if (!resp.ok) {
        return { photoUrl: 'N/A', matched: false, matchedBy: 'No verified external photo' };
      }
      const data = (await resp.json()) as {
        query?: {
          pages?: Record<
            string,
            { title?: string; imageinfo?: Array<{ mime?: string; thumburl?: string; url?: string }> }
          >;
        };
      };
      const pages = Object.values(data.query?.pages || {});
      for (const page of pages) {
        const title = String(page.title || '');
        const lowerTitle = title.toLowerCase();
        const info = page.imageinfo?.[0];
        const mime = String(info?.mime || '').toLowerCase();
        const candidateUrl = String(info?.thumburl || info?.url || '');

        if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') continue;
        if (
          !candidateUrl.startsWith('https://thumb.wikimedia.org/') &&
          !candidateUrl.startsWith('https://upload.wikimedia.org/')
        ) {
          continue;
        }
        if (COMMONS_REJECT_TITLE_RX.test(lowerTitle)) continue;
        if (!lowerTitle.includes(brandToken)) continue;
        const hasModelMatch = modelTokens.some((tok) => lowerTitle.includes(tok));
        const hasHardwareNoun = COMMONS_HARDWARE_NOUN_RX.test(lowerTitle);
        if (!hasModelMatch && !hasHardwareNoun) continue;

        const cleanThumbUrl = candidateUrl.split('?')[0];
        const resolved = {
          photoUrl: cleanThumbUrl,
          matched: true,
          matchedBy: `Verified catalog (${brand} ${model})`,
        };
        if (commonsPhotoCache.size < 300) {
          commonsPhotoCache.set(cacheKey, resolved);
        }
        return resolved;
      }
    } catch {
      // Fallback to explicit N/A on timeout or network error
    }

    const miss = { photoUrl: 'N/A', matched: false, matchedBy: 'No verified product photo' };
    if (commonsPhotoCache.size < 300) {
      commonsPhotoCache.set(cacheKey, miss);
    }
    return miss;
  }

  app.post(
    ['/api/asset-photo/resolve', '/TRISTELLAR-IT/api/asset-photo/resolve'],
    async (req: Request, res: Response) => {
      try {
        const authHeader = String(req.headers.authorization || '').trim();
        const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
          ? authHeader.slice(7).trim()
          : '';
        const headerSecret = String(req.headers['x-monitor-secret'] || '').trim();
        const isWorkerSecret =
          Boolean(MONITOR_SYNC_SECRET) &&
          (constantTimeMatch(MONITOR_SYNC_SECRET, headerSecret) ||
            constantTimeMatch(MONITOR_SYNC_SECRET, bearerToken));

        if (!isWorkerSecret) {
          if (!isValidSupabaseUrl || !SUPABASE_CLIENT_KEY || !serverSupabase || !bearerToken) {
            return res.status(401).json({ error: 'Unauthorized: sign in to resolve asset photos.' });
          }
          const { data: userData, error: authError } = await serverSupabase.auth.getUser(
            bearerToken
          );
          if (authError || !userData.user) {
            return res.status(401).json({ error: 'Unauthorized: invalid session token.' });
          }
        }

        const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          assets?: unknown;
        };
        const rawList = Array.isArray(bodyObj.assets) ? bodyObj.assets.slice(0, 50) : [];
        if (rawList.length === 0) {
          return res.json({ ok: true, results: [] });
        }

        let remoteQueriesUsed = 0;
        const results: Array<{ id?: string; photoUrl: string; matched: boolean; matchedBy: string }> =
          [];

        for (const raw of rawList) {
          const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
          const id = typeof item.id === 'string' ? item.id.slice(0, 80) : undefined;
          const serialNumber =
            typeof item.serialNumber === 'string' ? item.serialNumber.trim().slice(0, 120) : '';
          const brand = typeof item.brand === 'string' ? item.brand.trim().slice(0, 80) : '';
          const model = typeof item.model === 'string' ? item.model.trim().slice(0, 80) : '';
          const equipmentName =
            typeof item.equipmentName === 'string' ? item.equipmentName.trim().slice(0, 140) : '';
          const specification =
            typeof item.specification === 'string' ? item.specification.trim().slice(0, 300) : '';
          const category =
            typeof item.category === 'string' ? item.category.trim().slice(0, 60) : '';
          const notes = typeof item.notes === 'string' ? item.notes.trim().slice(0, 300) : '';

          const local = matchHardwarePhotoLocally({
            serialNumber,
            brand,
            model,
            equipmentName,
            specification,
            category,
            notes,
          });
          if (local.matched) {
            results.push({ id, ...local });
            continue;
          }

          if (remoteQueriesUsed < 6 && brand.length >= 2 && model.length >= 2) {
            remoteQueriesUsed += 1;
            const remote = await lookupCommonsHardwarePhoto({ brand, model, equipmentName });
            results.push({ id, ...remote });
            if (remoteQueriesUsed < 6) {
              await new Promise((r) => setTimeout(r, 200));
            }
          } else {
            results.push({ id, photoUrl: 'N/A', matched: false, matchedBy: 'No verified product photo' });
          }
        }

        return res.json({ ok: true, results });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to resolve asset photos.',
        });
      }
    }
  );

  app.post(
    ['/api/agent/chat', '/TRISTELLAR-IT/api/agent/chat'],
    async (req: Request, res: Response) => {
      const reqStartedAt = Date.now();
      let authMs = 0;
      try {
        if (!isValidSupabaseUrl || !SUPABASE_CLIENT_KEY) {
          return res.status(500).json({
            error: 'Supabase is not configured on the server.',
          });
        }

        const authHeader = String(req.headers.authorization || '').trim();
        const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
          ? authHeader.slice(7).trim()
          : '';
        const headerSecret = String(req.headers['x-monitor-secret'] || '').trim();
        const isWorkerSecret =
          Boolean(MONITOR_SYNC_SECRET) &&
          (constantTimeMatch(MONITOR_SYNC_SECRET, headerSecret) ||
            constantTimeMatch(MONITOR_SYNC_SECRET, bearerToken));

        let dbClient: SupabaseClient | null = null;
        let operatorUserId: string | null = null;
        let operatorName = 'IT Operator';
        const authStartedAt = Date.now();
        if (isWorkerSecret) {
          dbClient = serviceRoleSupabase || serverSupabase;
          authMs = Date.now() - authStartedAt;
        } else if (bearerToken && serverSupabase) {
          const { data: userData, error: authError } = await serverSupabase.auth.getUser(
            bearerToken
          );
          authMs = Date.now() - authStartedAt;
          if (authError || !userData.user) {
            return res.status(401).json({
              error: 'Unauthorized: valid Supabase session token required.',
            });
          }
          operatorUserId = userData.user.id;
          const metaName =
            typeof userData.user.user_metadata?.full_name === 'string'
              ? userData.user.user_metadata.full_name.trim()
              : '';
          operatorName = metaName || userData.user.email || 'IT Operator';
          dbClient = createUserScopedSupabase(bearerToken);
        } else {
          return res.status(401).json({
            error: 'Unauthorized: missing authentication token.',
          });
        }

        if (!dbClient) {
          return res.status(500).json({
            error: 'Failed to initialize Supabase client for agent chat.',
          });
        }

        const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          agentId?: unknown;
          message?: unknown;
          history?: unknown;
          allowWriteActions?: unknown;
          model?: unknown;
          attachments?: unknown;
        };
        const allowWriteActions = bodyObj.allowWriteActions !== false;

        const ALLOWED_CHAT_MODELS = [
          'gemini-3.5-flash-lite',
          'gemini-2.5-flash',
          'gemini-4-hydrogen',
        ] as const;
        const requestedModelRaw = typeof bodyObj.model === 'string' ? bodyObj.model.trim() : '';
        const mappedModelRaw =
          requestedModelRaw === 'gemini-3.1-flash-lite'
            ? DEFAULT_FAST_MODEL
            : requestedModelRaw;
        const selectedModel = ALLOWED_CHAT_MODELS.includes(
          mappedModelRaw as (typeof ALLOWED_CHAT_MODELS)[number]
        )
          ? mappedModelRaw
          : DEFAULT_FAST_MODEL;

        const rawAgentId = String(bodyObj.agentId || 'all').trim() as AgentChatId;
        const agentId: AgentChatId = Object.prototype.hasOwnProperty.call(
          AGENT_PERSONAS,
          rawAgentId
        )
          ? rawAgentId
          : 'all';
        const persona = AGENT_PERSONAS[agentId];

        const ALLOWED_IMAGE_MIMES = new Set([
          'image/jpeg',
          'image/png',
          'image/webp',
          'image/gif',
        ]);
        const rawAttachments = Array.isArray(bodyObj.attachments) ? bodyObj.attachments.slice(0, 3) : [];
        const validatedAttachments: Array<{ mimeType: string; dataBase64: string }> = [];
        for (const item of rawAttachments) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as { mimeType?: unknown; dataBase64?: unknown };
          const mime = typeof rec.mimeType === 'string' ? rec.mimeType.trim().toLowerCase() : '';
          let b64 = typeof rec.dataBase64 === 'string' ? rec.dataBase64.trim() : '';
          if (b64.startsWith('data:')) {
            const commaIdx = b64.indexOf(',');
            b64 = commaIdx >= 0 ? b64.slice(commaIdx + 1) : '';
          }
          if (
            !ALLOWED_IMAGE_MIMES.has(mime) ||
            !b64 ||
            b64.length > 4_500_000 ||
            !/^[A-Za-z0-9+/=]+$/.test(b64)
          ) {
            return res.status(400).json({
              error: 'Invalid image attachment. Upload a valid JPEG, PNG, WEBP, or GIF photo under 3 MB.',
            });
          }
          validatedAttachments.push({ mimeType: mime, dataBase64: b64 });
        }

        const rawUserMessage =
          typeof bodyObj.message === 'string' ? bodyObj.message.trim().slice(0, 1500) : '';
        if (!rawUserMessage && validatedAttachments.length === 0) {
          return res.status(400).json({ error: 'Message or photo attachment is required.' });
        }
        const userMessage =
          rawUserMessage ||
          'Analyze the attached photo(s) in the context of TRISTELLAR IT CMMS (hardware condition, asset tags, error screens, parts, or maintenance).';

        const rawHistory = Array.isArray(bodyObj.history) ? bodyObj.history : [];
        const formattedHistory: Content[] = rawHistory
          .filter(
            (item): item is { role: unknown; text: unknown } =>
              Boolean(item && typeof item === 'object')
          )
          .slice(-12)
          .map((item) => {
            const role: 'user' | 'model' = item.role === 'model' ? 'model' : 'user';
            const text = typeof item.text === 'string' ? item.text.trim().slice(0, 2000) : '';
            return { role, parts: [{ text }] };
          })
          .filter((item) => Boolean(item.parts?.[0]?.text));

        const rawGeminiKey = (
          process.env.GEMINI_API_KEY ||
          process.env.GOOGLE_API_KEY ||
          ''
        )
          .trim()
          .replace(/^['"]|['"]$/g, '')
          .trim();
        const hasValidGeminiKey = Boolean(rawGeminiKey && rawGeminiKey !== 'MY_GEMINI_API_KEY');
        const anthropicApiKey = getAnthropicApiKey();
        if (!hasValidGeminiKey && !anthropicApiKey) {
          throw new GeminiAuthError(
            'GEMINI_API_KEY and ANTHROPIC_API_KEY are missing on the server. Add an active key in Settings > Secrets.'
          );
        }

        const contextStartedAt = Date.now();
        const contextSnapshot = await gatherAgentChatContext(dbClient, agentId);
        const contextMs = Date.now() - contextStartedAt;

        const ai = hasValidGeminiKey ? getSharedGeminiClient(rawGeminiKey) : null;

        const authorizationInstruction = allowWriteActions
          ? [
              `Operator Write Authorization: GRANTED for signed-in operator "${operatorName}".`,
              'You HAVE live function-calling tools to search, create, diagnose, repair, modify CMMS records, and message Telegram (create_asset, update_asset, create_spare_part, update_spare_part, create_disposal_items, delete_pm_tasks, update_pm_tasks, create_it_note, update_delta_alerts, diagnose_and_repair_cmms, send_telegram_message, plus inspect_cmms_health, check_telegram_bot, search_pm_tasks, search_assets, search_spare_parts, search_disposal_items).',
              'PHOTO & HARDWARE LABEL WORKFLOW: When an operator uploads photos or pastes a hardware table and asks to add/log/register them: (1) use create_it_note if they ask to add a note/reminder/request or upload a chat/message screenshot to save as a note (available from ANY agent persona); (2) use create_disposal_items for defective, keep, or disposal turnover batches (including mice/peripherals/assets marked DEFECT, KEEP, FOR DISPOSAL, or Unmarked turnover boxes with asset tags like 00070-01); (3) use create_asset for active routers/APs/switches/PCs/printers entering Asset Registry; (4) use create_spare_part for consumables/spare parts. Default branchLocation/fromBranch to "Main" if unspecified, then report all saved fields clearly.',
              'TELEGRAM RULE: ONLY call check_telegram_bot or send_telegram_message when the operator explicitly asks about Telegram or asks to message/notify Telegram. NEVER attempt to relay to Telegram as a fallback when another tool fails or when a screenshot simply contains chat text like "Reply IT".',
              'Never claim you are read-only or lack permissions when Write Authorization is GRANTED.',
              'SELF-REPAIR PROTOCOL: If any tool returns ok: false, an error, or 0 matches, NEVER stop or apologize immediately. Analyze the error and diagnosticHint, call search_pm_tasks / search_assets / search_spare_parts / inspect_cmms_health to inspect the real data, adjust your arguments or run diagnose_and_repair_cmms, and retry automatically. Clearly state the root cause found and the fix applied.',
              'When the operator asks you to check/fix errors or self-repair, call diagnose_and_repair_cmms directly.',
              'DIRECTIVE & SPEED RULE: For broad policy goals or status directives (e.g. "there should be no down assets this year"), summarize the current down/attention items straight from the live snapshot and give a concrete action plan (or save one IT note only if asked). Do NOT fire dozens of individual update_asset calls without explicit confirmation of specific asset codes and new statuses.',
              'Only ask for clarification if a destructive request is ambiguous (e.g. "delete all tasks" without a year, status, or sequence list).',
            ].join('\n')
          : [
              'Operator Write Authorization: READ-ONLY MODE (toggled off by the operator).',
              'You still have read/diagnostic tools (search_pm_tasks, search_assets, search_spare_parts, inspect_cmms_health, check_telegram_bot) to analyze errors and inspect full records.',
              'If the operator asks you to repair, add/modify CMMS records, or send Telegram messages, explain that Write Authorization is toggled off — they can click "Edits Authorized" in the top bar of this chat modal.',
            ].join('\n');

        const systemInstruction = [
          `You are ${persona.name} (${persona.role}) inside the TRISTELLAR IT DEPT. CMMS workspace.`,
          persona.guidance,
          authorizationInstruction,
          'Always ground your answers strictly in the live CMMS operational snapshot and tool results.',
          'Format replies cleanly with short sentences or concise bullet lines; avoid decorative markdown clutter.',
          '',
          `Live CMMS Operational Snapshot (${new Date().toISOString()}):`,
          JSON.stringify(contextSnapshot),
        ].join('\n');

        const activeTools = [
          {
            functionDeclarations: allowWriteActions
              ? [...AGENT_READ_TOOLS, ...AGENT_WRITE_TOOLS]
              : AGENT_READ_TOOLS,
          },
        ];

        const userParts: Content['parts'] = [
          ...validatedAttachments.map((att) => ({
            inlineData: {
              mimeType: att.mimeType,
              data: att.dataBase64,
            },
          })),
          { text: userMessage },
        ];

        const contents: Content[] = [
          ...formattedHistory,
          { role: 'user', parts: userParts },
        ];

        const executedActions: AgentExecutedAction[] = [];
        let replyText = '';
        let finalResponseText = '';
        let modelUsed = selectedModel;
        let stepsExecuted = 0;
        let serverSelfRepair: {
          repaired: boolean;
          errorCategory: string;
          originalError: string;
          diagnosis: string;
          fixApplied: string;
          checksRun: string[];
        } | undefined;

        const reqAbortController = new AbortController();
        const handleClientClose = () => {
          if (!res.writableEnded) {
            reqAbortController.abort(new Error('Client cancelled agent chat request.'));
          }
        };
        res.on('close', handleClientClose);

        const TURN_DEADLINE_MS = 38_000;
        const STEP_CALL_TIMEOUT_MS = 14_000;
        const FALLBACK_CALL_TIMEOUT_MS = 10_000;
        const MAX_AGENT_STEPS = 5;
        const MAX_TOOL_CALLS_PER_STEP = 8;
        const llmStartedAt = Date.now();
        const remainingBudgetMs = () => TURN_DEADLINE_MS - (Date.now() - llmStartedAt);

        const callModelWithTimeout = async (
          model: string,
          callContents: Content[],
          includeTools: boolean,
          capMs = STEP_CALL_TIMEOUT_MS
        ) => {
          if (!ai) {
            throw new GeminiAuthError('GEMINI_API_KEY is not configured.');
          }
          const budget = remainingBudgetMs();
          if (reqAbortController.signal.aborted) {
            throw new Error('Request cancelled.');
          }
          if (budget <= 1500) {
            throw new Error('Agent response timed out while waiting for the AI model.');
          }
          const { signal, cleanup } = createScopedTimeoutSignal(
            Math.min(capMs, budget),
            reqAbortController.signal
          );
          try {
            modelUsed = model;
            return await ai.models.generateContent({
              model,
              contents: callContents,
              config: {
                systemInstruction,
                ...(includeTools ? { tools: activeTools } : {}),
                abortSignal: signal,
                ...getModelThinkingConfig(model),
              },
            });
          } finally {
            cleanup();
          }
        };

        const runClaudeFallback = async (reasonMsg: string) => {
          const decls = allowWriteActions
            ? [...AGENT_READ_TOOLS, ...AGENT_WRITE_TOOLS]
            : AGENT_READ_TOOLS;
          const claudeRes = await runAnthropicAgentTurn({
            apiKey: anthropicApiKey,
            systemInstruction,
            history: formattedHistory.map((h) => ({
              role: h.role === 'model' ? 'model' : 'user',
              text: String((h.parts?.[0] as { text?: string } | undefined)?.text || ''),
            })),
            userMessage,
            attachments: validatedAttachments,
            tools: toAnthropicTools(decls),
            abortSignal: reqAbortController.signal,
            turnDeadlineMs: Math.max(12_000, remainingBudgetMs()),
            executeTool: (toolName, args) =>
              executeAgentTool({
                client: dbClient,
                operatorUserId,
                operatorName,
                allowWriteActions,
                toolName,
                args,
                executedActions,
              }),
          });
          finalResponseText = claudeRes.replyText;
          modelUsed = claudeRes.modelUsed;
          stepsExecuted = Math.max(stepsExecuted, claudeRes.steps);
          serverSelfRepair = {
            repaired: true,
            errorCategory: 'provider_fallback',
            originalError: redactSecretTokens(reasonMsg),
            diagnosis: hasValidGeminiKey
              ? 'Primary Gemini provider was unavailable or failed authentication.'
              : 'GEMINI_API_KEY is not configured; using Anthropic Claude directly.',
            fixApplied: `Routed turn to Anthropic Claude (${claudeRes.modelUsed}).`,
            checksRun: [`Completed turn via Anthropic Claude (${claudeRes.modelUsed})`],
          };
        };

        try {
          if (!hasValidGeminiKey && anthropicApiKey) {
            await runClaudeFallback('GEMINI_API_KEY is not configured.');
          } else {
            try {
              for (let step = 0; step < MAX_AGENT_STEPS; step++) {
                if (reqAbortController.signal.aborted || remainingBudgetMs() <= 2000) {
                  break;
                }
                stepsExecuted = step + 1;
                let stepResponse;
                try {
                  stepResponse = await runGeminiWithRetryAndFallback(
                    selectedModel,
                    (model) => callModelWithTimeout(model, contents, true, STEP_CALL_TIMEOUT_MS),
                    () => reqAbortController.signal.aborted || remainingBudgetMs() <= 2000
                  );
                } catch (stepErr) {
                  if (
                    reqAbortController.signal.aborted ||
                    isGeminiAuthFailure(stepErr) ||
                    isGeminiQuotaExceeded(stepErr)
                  ) {
                    throw stepErr;
                  }
                  if (executedActions.length > 0 || remainingBudgetMs() <= 4000) {
                    if (executedActions.length > 0) break;
                    throw stepErr;
                  }
                  const errMsg =
                    sanitizeGeminiErrorDetail(stepErr) ||
                    (stepErr instanceof Error ? stepErr.message : 'Model step failed');
                  const fallbackCandidate =
                    MODEL_FALLBACK_ORDER.find((m) => m !== modelUsed) || DEFAULT_FAST_MODEL;
                  const trimmedContents = contents.slice(-2);
                  stepResponse = await callModelWithTimeout(
                    fallbackCandidate,
                    trimmedContents,
                    false,
                    FALLBACK_CALL_TIMEOUT_MS
                  );
                  serverSelfRepair = {
                    repaired: true,
                    errorCategory: 'transient_model',
                    originalError: errMsg,
                    diagnosis: 'Primary model turn was slow or unavailable.',
                    fixApplied: `Switched to ${fallbackCandidate} with compacted turn context.`,
                    checksRun: [`Retried Gemini turn on ${fallbackCandidate} with trimmed context`],
                  };
                }

                const modelContent = stepResponse.candidates?.[0]?.content;
                const functionCalls = stepResponse.functionCalls ?? [];

                if (functionCalls.length === 0) {
                  finalResponseText = (stepResponse.text || '').trim();
                  if (!finalResponseText && remainingBudgetMs() > 3500) {
                    const altModel =
                      MODEL_FALLBACK_ORDER.find((m) => m !== modelUsed) || 'gemini-2.5-flash';

                    if (step === 0) {
                      try {
                        const altToolRes = await callModelWithTimeout(
                          altModel,
                          contents,
                          true,
                          FALLBACK_CALL_TIMEOUT_MS
                        );
                        const altCalls = (altToolRes.functionCalls ?? []).slice(0, MAX_TOOL_CALLS_PER_STEP);
                        if (altCalls.length > 0) {
                          const altContent = altToolRes.candidates?.[0]?.content;
                          if (altContent) contents.push(altContent);
                          const altResponseParts = [];
                          for (const call of altCalls) {
                            const callName = call.name || '';
                            const callArgs =
                              call.args && typeof call.args === 'object'
                                ? (call.args as Record<string, unknown>)
                                : {};
                            let toolOutput: Record<string, unknown>;
                            try {
                              toolOutput = await executeAgentTool({
                                client: dbClient,
                                operatorUserId,
                                operatorName,
                                allowWriteActions,
                                toolName: callName,
                                args: callArgs,
                                executedActions,
                              });
                            } catch (toolErr) {
                              toolOutput = {
                                ok: false,
                                error:
                                  toolErr instanceof Error ? toolErr.message : 'Tool execution failed.',
                              };
                            }
                            altResponseParts.push({
                              functionResponse: {
                                id: call.id,
                                name: callName,
                                response: toolOutput,
                              },
                            });
                          }
                          contents.push({ role: 'user', parts: altResponseParts });
                          serverSelfRepair = {
                            repaired: true,
                            errorCategory: 'transient_model',
                            originalError: 'Primary model returned an empty response.',
                            diagnosis: 'Empty/malformed response detected on initial turn.',
                            fixApplied: `Switched to ${altModel} to complete tool execution.`,
                            checksRun: [`Retried turn with ${altModel} and executed ${altCalls.length} tool(s)`],
                          };
                          continue;
                        }
                        finalResponseText = (altToolRes.text || '').trim();
                      } catch {
                        // Fall through to tool-free direct completion
                      }
                    }

                    if (!finalResponseText && remainingBudgetMs() > 3000) {
                      const directPromptContents: Content[] = [
                        ...contents,
                        ...(step > 0
                          ? [
                              {
                                role: 'user' as const,
                                parts: [
                                  {
                                    text: 'Provide a clear, concise final response answering the operator using the photo, CMMS snapshot, and any completed tool results above.',
                                  },
                                ],
                              },
                            ]
                          : []),
                      ];
                      try {
                        const fallbackRes = await callModelWithTimeout(
                          altModel,
                          directPromptContents,
                          false,
                          FALLBACK_CALL_TIMEOUT_MS
                        );
                        finalResponseText = (fallbackRes.text || '').trim();
                      } catch {
                        // ignore
                      }
                    }

                    if (finalResponseText && !serverSelfRepair) {
                      serverSelfRepair = {
                        repaired: true,
                        errorCategory: 'transient_model',
                        originalError: 'Primary model returned an empty response.',
                        diagnosis: 'Empty response detected on model turn.',
                        fixApplied: `Completed reply using ${modelUsed}.`,
                        checksRun: [`Verified empty response and completed reply on ${modelUsed}`],
                      };
                    }
                  }
                  break;
                }

                if (modelContent) {
                  contents.push(modelContent);
                }

                const cappedCalls = functionCalls.slice(0, MAX_TOOL_CALLS_PER_STEP);
                const responseParts = [];
                for (const call of cappedCalls) {
                  if (reqAbortController.signal.aborted || remainingBudgetMs() <= 1500) {
                    responseParts.push({
                      functionResponse: {
                        id: call.id,
                        name: call.name || '',
                        response: {
                          ok: false,
                          error: 'Skipped remaining tool call due to response time budget. Summarize completed actions so far.',
                        },
                      },
                    });
                    continue;
                  }
                  const callName = call.name || '';
                  const callArgs =
                    call.args && typeof call.args === 'object'
                      ? (call.args as Record<string, unknown>)
                      : {};
                  let toolOutput: Record<string, unknown>;
                  try {
                    toolOutput = await executeAgentTool({
                      client: dbClient,
                      operatorUserId,
                      operatorName,
                      allowWriteActions,
                      toolName: callName,
                      args: callArgs,
                      executedActions,
                    });
                  } catch (toolErr) {
                    toolOutput = {
                      ok: false,
                      error:
                        toolErr instanceof Error
                          ? toolErr.message
                          : 'Tool execution failed.',
                      diagnosticHint:
                        'Analyze this tool error, adjust arguments or run inspect_cmms_health / search tools, and retry.',
                    };
                  }

                  responseParts.push({
                    functionResponse: {
                      id: call.id,
                      name: callName,
                      response: toolOutput,
                    },
                  });
                }

                for (const skipped of functionCalls.slice(MAX_TOOL_CALLS_PER_STEP)) {
                  responseParts.push({
                    functionResponse: {
                      id: skipped.id,
                      name: skipped.name || '',
                      response: {
                        ok: false,
                        error: `Tool batch limit (${MAX_TOOL_CALLS_PER_STEP} per step) reached. Summarize progress and confirm with the operator before making additional bulk edits.`,
                      },
                    },
                  });
                }

                contents.push({
                  role: 'user',
                  parts: responseParts,
                });
              }

              if (!finalResponseText.trim() && executedActions.length > 0 && remainingBudgetMs() > 3500) {
                const summaryModel =
                  MODEL_FALLBACK_ORDER.find((m) => (modelCooldownUntil.get(m) ?? 0) <= Date.now()) ||
                  DEFAULT_FAST_MODEL;
                try {
                  const wrapUpRes = await callModelWithTimeout(
                    summaryModel,
                    [
                      ...contents,
                      {
                        role: 'user',
                        parts: [
                          {
                            text: 'Summarize your findings and the completed actions concisely for the operator.',
                          },
                        ],
                      },
                    ],
                    false,
                    Math.min(8_000, remainingBudgetMs())
                  );
                  finalResponseText = (wrapUpRes.text || '').trim();
                } catch {
                  // Fall back to formatted executedActions list below
                }
              }
            } catch (geminiErr) {
              if (
                !reqAbortController.signal.aborted &&
                anthropicApiKey &&
                executedActions.length === 0 &&
                (geminiErr instanceof GeminiAuthError ||
                  geminiErr instanceof GeminiQuotaError ||
                  isGeminiAuthFailure(geminiErr) ||
                  isGeminiQuotaExceeded(geminiErr) ||
                  isGeminiTransientError(geminiErr))
              ) {
                const reason =
                  sanitizeGeminiErrorDetail(geminiErr) ||
                  (geminiErr instanceof Error ? geminiErr.message : 'Gemini unavailable');
                await runClaudeFallback(reason);
              } else {
                throw geminiErr;
              }
            }
          }
        } finally {
          res.off('close', handleClientClose);
        }

        if (reqAbortController.signal.aborted || res.writableEnded) {
          return;
        }
        const llmMs = Date.now() - llmStartedAt;

        replyText = finalResponseText.trim();
        if (!replyText && executedActions.length > 0) {
          replyText = executedActions.map((a) => `• ${a.summary}`).join('\n');
        }
        if (!replyText) {
          return res.status(502).json({
            error: 'The agent returned an empty response. Please try again.',
          });
        }

        const totalMs = Math.max(1, Date.now() - reqStartedAt);
        return res.json({
          ok: true,
          agentId,
          agentName: persona.name,
          reply: replyText,
          answeredAt: new Date().toISOString(),
          actions: executedActions,
          authorized: allowWriteActions,
          timing: {
            totalMs,
            authMs,
            contextMs,
            llmMs,
            steps: stepsExecuted,
            modelUsed,
            transport: 'express',
          },
          ...(serverSelfRepair ? { selfRepair: serverSelfRepair } : {}),
        });
      } catch (err) {
        if (res.headersSent || res.writableEnded || res.destroyed) {
          return;
        }
        if (err instanceof AnthropicApiError) {
          return res.status(err.status).json({ error: err.message });
        }
        if (err instanceof GeminiAuthError) {
          return res.status(401).json({ error: err.message });
        }
        if (err instanceof GeminiQuotaError || isGeminiQuotaExceeded(err)) {
          return res.status(429).json({
            error:
              err instanceof GeminiQuotaError
                ? err.message
                : 'Gemini API rate limit or quota reached. Please wait a minute and retry, or check your Gemini API quota in Google AI Studio.',
          });
        }
        if (isGeminiTransientError(err)) {
          return res.status(503).json({
            serverFallbackExhausted: true,
            error:
              'The AI model is experiencing temporary high demand across Gemini servers. Please click Retry in a few seconds.',
          });
        }
        console.error('Agent chat error:', sanitizeGeminiErrorDetail(err) || err);
        const detail = sanitizeGeminiErrorDetail(err);
        const message =
          detail || (err instanceof Error ? err.message : 'Unexpected agent chat error.');
        return res.status(500).json({ error: message });
      }
    }
  );

  app.post('/api/impulse/infer', async (req: Request, res: Response) => {
    try {
      if (!isValidSupabaseUrl || !SUPABASE_CLIENT_KEY || !serverSupabase) {
        return res.status(500).json({ error: 'Supabase is not configured on the server.' });
      }
      const authHeader = String(req.headers.authorization || '').trim();
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (!bearerToken) {
        return res.status(401).json({ error: 'Unauthorized: sign in to CMMS first.' });
      }
      const { data: userData, error: authError } = await serverSupabase.auth.getUser(bearerToken);
      if (authError || !userData.user) {
        return res.status(401).json({ error: 'Unauthorized: valid session required.' });
      }

      const body = (req.body || {}) as { deploymentId?: unknown; deployment_id?: unknown; inputs?: unknown };
      const depRaw =
        typeof body.deploymentId === 'string'
          ? body.deploymentId
          : typeof body.deployment_id === 'string'
          ? body.deployment_id
          : undefined;
      const inputs =
        body.inputs && typeof body.inputs === 'object' && !Array.isArray(body.inputs)
          ? (body.inputs as Record<string, unknown>)
          : null;
      if (!inputs) {
        return res.status(400).json({ error: 'inputs must be a JSON object of feature values.' });
      }

      const result = await runImpulsePrediction({ deploymentId: depRaw, inputs });
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      return res.json({
        ok: true,
        deploymentId: result.deploymentId,
        prediction: result.data,
      });
    } catch (err) {
      return res.status(500).json({
        error: redactSecretTokens(
          err instanceof Error ? err.message : 'Unexpected Impulse inference error.'
        ),
      });
    }
  });

  app.post('/api/sheets/pull', async (req: Request, res: Response) => {
    try {
      if (!isValidSupabaseUrl || !SUPABASE_CLIENT_KEY || !serverSupabase) {
        return res.status(500).json({ error: 'Supabase is not configured on the server.' });
      }

      const authHeader = String(req.headers.authorization || '').trim();
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (!bearerToken) {
        return res.status(401).json({ error: 'Unauthorized: sign in to CMMS first.' });
      }

      const { data: userData, error: authError } = await serverSupabase.auth.getUser(
        bearerToken
      );
      if (authError || !userData.user) {
        return res.status(401).json({ error: 'Unauthorized: valid session required.' });
      }
      const dbClient = createUserScopedSupabase(bearerToken);
      if (!dbClient) {
        return res.status(500).json({ error: 'Failed to initialize Supabase client.' });
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        sheetUrl?: unknown;
        csvUrl?: unknown;
        moduleTarget?: unknown;
        sheetName?: unknown;
      };
      const rawUrl =
        (typeof body.csvUrl === 'string' && body.csvUrl.trim()) ||
        (typeof body.sheetUrl === 'string' && body.sheetUrl.trim()) ||
        '';
      const exportUrl = buildGoogleSheetCsvExportUrl(rawUrl);
      if (!exportUrl) {
        return res.status(400).json({
          error:
            'Please provide a valid Google Sheets URL (https://docs.google.com/spreadsheets/...).',
        });
      }

      const fetchCtrl = new AbortController();
      const timeout = setTimeout(() => fetchCtrl.abort(), 12_000);
      let csvText = '';
      try {
        const isAllowedGoogleSheetHost = (hostname: string): boolean => {
          const h = hostname.toLowerCase();
          return h === 'docs.google.com' || h.endsWith('.googleusercontent.com');
        };
        let nextUrl = exportUrl;
        let sheetRes: globalThis.Response | null = null;
        for (let hop = 0; hop < 5; hop++) {
          const candidate = new URL(nextUrl);
          if (candidate.protocol !== 'https:' || !isAllowedGoogleSheetHost(candidate.hostname)) {
            return res.status(422).json({
              error:
                'Google Sheet redirected outside allowed Google domains. Make sure the sheet is shared as "Anyone with the link (Viewer)" or use Google Apps Script live push.',
            });
          }
          const resp = await fetch(candidate.toString(), {
            method: 'GET',
            signal: fetchCtrl.signal,
            redirect: 'manual',
          });
          if (resp.status >= 300 && resp.status < 400) {
            const location = resp.headers.get('location');
            if (!location) {
              return res.status(422).json({ error: 'Google Sheet returned an invalid redirect.' });
            }
            nextUrl = new URL(location, candidate).toString();
            continue;
          }
          sheetRes = resp;
          break;
        }
        if (!sheetRes) {
          return res.status(422).json({ error: 'Too many redirects while fetching Google Sheet.' });
        }
        if (!sheetRes.ok) {
          return res.status(422).json({
            error: `Google Sheet returned HTTP ${sheetRes.status}. Make sure the sheet is shared as "Anyone with the link" or "Published to web", or use Google Apps Script live push instead.`,
          });
        }
        const ct = (sheetRes.headers.get('content-type') || '').toLowerCase();
        csvText = await sheetRes.text();
        if (csvText.length > 5 * 1024 * 1024) {
          return res.status(413).json({ error: 'Google Sheet CSV exceeds 5MB sync limit.' });
        }
        if (
          ct.includes('text/html') ||
          csvText.trimStart().toLowerCase().startsWith('<!doctype html') ||
          csvText.trimStart().toLowerCase().startsWith('<html')
        ) {
          return res.status(422).json({
            error:
              'Google returned a sign-in HTML page instead of CSV rows. Set sheet sharing to "Anyone with the link (Viewer)" or use Google Apps Script Auto-Sync for private sheets.',
          });
        }
      } finally {
        clearTimeout(timeout);
      }

      const currentPayload = await loadCmmsStatePayload(dbClient);
      const syncResult = applySheetRowsToCmmsPayload(currentPayload, {
        moduleTarget: typeof body.moduleTarget === 'string' ? body.moduleTarget : undefined,
        sheetName: typeof body.sheetName === 'string' ? body.sheetName : undefined,
        sheetUrl: typeof body.sheetUrl === 'string' ? body.sheetUrl : rawUrl,
        csvText,
      });

      await saveCmmsStatePayload(dbClient, syncResult.nextPayload, userData.user.id);
      return res.json({
        ok: true,
        moduleResolved: syncResult.moduleResolved,
        processed: syncResult.processed,
        created: syncResult.created,
        updated: syncResult.updated,
        summary: syncResult.summary,
        syncedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg = redactSecretTokens(
        err instanceof Error ? err.message : 'Failed to pull Google Sheet CSV.'
      );
      return res.status(400).json({ error: msg });
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/TRISTELLAR-IT', express.static(distDir));
    app.use(express.static(distDir));
    app.get(
      ['/voucher-post-login', '/TRISTELLAR-IT/voucher-post-login'],
      (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'voucher-post-login.html'));
      }
    );
    app.get(
      ['/ticket-submit', '/TRISTELLAR-IT/ticket-submit'],
      (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'ticket-submit.html'));
      }
    );
    app.get(
      ['/calendar', '/TRISTELLAR-IT/calendar'],
      (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'calendar.html'));
      }
    );
    app.get(
      ['/portal-welcome', '/TRISTELLAR-IT/portal-welcome'],
      (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'portal-welcome.html'));
      }
    );
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const portFlagIdx = process.argv.indexOf('--port');
  const cliPortArg =
    portFlagIdx !== -1
      ? process.argv[portFlagIdx + 1]
      : process.argv.find((arg) => arg.startsWith('--port='))?.split('=')[1];
  const cliPort = cliPortArg ? Number(cliPortArg) : NaN;
  const port = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT || 3000);
  httpServer.on('error', (err) => {
    console.error('HTTP server failed to bind:', err);
    process.exit(1);
  });
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`TRISTELLAR IT DEPT. CMMS server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
