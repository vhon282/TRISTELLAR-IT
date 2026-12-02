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
  Type,
} from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AgentChatId,
  AgentExecutedAction,
  ChatChannel,
  DeltaSeverity,
  ImprovementProposal,
  ItNote,
  NoteCategory,
  OnlinePresenceUser,
  ResearchPriority,
  ResearchSource,
  TeamChatMessage,
} from './src/types/cmms.ts';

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
const RESEARCH_STATE_ID = 'research_agent';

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
  return (
    status === 401 ||
    status === 403 ||
    msg.includes('API key not valid') ||
    msg.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('PERMISSION_DENIED')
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
    msg.includes('etimedout')
  );
}

const MODEL_COOLDOWN_MS = 3 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

function isGeminiCapacityError(err: unknown): boolean {
  return isGeminiTransientError(err) || isGeminiQuotaExceeded(err);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runGeminiWithRetryAndFallback<T>(
  primaryModel: string,
  invoke: (model: string) => Promise<T>
): Promise<T> {
  const now = Date.now();
  const fallbackModel = 'gemini-3.1-flash-lite';
  const primaryInCooldown =
    primaryModel !== fallbackModel &&
    (modelCooldownUntil.get(primaryModel) ?? 0) > now;

  const attempts: Array<{ model: string; delayBeforeMs: number }> = primaryInCooldown
    ? [
        { model: fallbackModel, delayBeforeMs: 0 },
        { model: fallbackModel, delayBeforeMs: 600 },
        { model: primaryModel, delayBeforeMs: 400 },
      ]
    : primaryModel !== fallbackModel
      ? [
          { model: primaryModel, delayBeforeMs: 0 },
          { model: fallbackModel, delayBeforeMs: 300 },
          { model: fallbackModel, delayBeforeMs: 700 },
        ]
      : [
          { model: primaryModel, delayBeforeMs: 0 },
          { model: primaryModel, delayBeforeMs: 700 },
        ];

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, delayBeforeMs } = attempts[i];
    if (delayBeforeMs > 0) {
      await sleepMs(delayBeforeMs);
    }
    try {
      const result = await invoke(model);
      if (model === primaryModel && primaryInCooldown) {
        modelCooldownUntil.delete(primaryModel);
      }
      return result;
    } catch (err) {
      if (isGeminiAuthFailure(err)) {
        const detail = sanitizeGeminiErrorDetail(err);
        throw new GeminiAuthError(
          `Gemini API authentication failed (check GEMINI_API_KEY and Generative Language API status in Settings > Secrets).${detail ? ` Upstream: ${detail}` : ''}`
        );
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

async function generateGeminiContentWithGuardrails(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const apiKey = getValidatedGeminiApiKey();
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const primaryModel = typeof params.model === 'string' ? params.model : 'gemini-4-hydrogen';
  return runGeminiWithRetryAndFallback(primaryModel, (model) =>
    ai.models.generateContent({ ...params, model })
  );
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
    model: 'gemini-4-hydrogen',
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

async function gatherProjectResearchContext(client: SupabaseClient): Promise<{
  operationalSummary: Record<string, unknown>;
  existingTitles: string[];
}> {
  const [stateRes, deltasRes, existingRes] = await Promise.all([
    client.from('cmms_state').select('payload, updated_at').eq('id', 1).maybeSingle(),
    client
      .from('cmms_deltas')
      .select('category, severity, title, status')
      .order('detected_at', { ascending: false })
      .limit(12),
    client
      .from('improvement_research')
      .select('title, status')
      .order('created_at', { ascending: false })
      .limit(20),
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
  const tickets = Array.isArray(payload.helpdeskTickets)
    ? (payload.helpdeskTickets as Record<string, unknown>[])
    : [];
  const vouchers = Array.isArray(payload.wifiVouchers)
    ? (payload.wifiVouchers as Record<string, unknown>[])
    : [];

  const categoryCounts = new Map<string, number>();
  for (const t of tickets) {
    const cat = String(t.category || 'Uncategorized').trim() || 'Uncategorized';
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
  }
  const topHelpdeskCategories = Array.from(categoryCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([category, count]) => ({ category, count }));

  const downAssets = assets.filter((a) => {
    const s = String(a.operationalStatus || '');
    return s === 'DOWN' || s === 'DEGRADED' || s === 'MAINTENANCE';
  }).length;
  const pendingPm = tasks.filter((t) => String(t.status || '') === 'Pending').length;
  const urgentParts = parts.filter(
    (p) => Boolean(p.isUrgent) || Number(p.stockLeft ?? 0) === 0
  ).length;

  const existingTitles = Array.isArray(existingRes.data)
    ? existingRes.data.map((r) => String(r.title || '').trim()).filter(Boolean)
    : [];

  return {
    operationalSummary: {
      project: 'TRISTELLAR IT DEPT. CMMS (React + TypeScript + Vite + Express + Supabase + Ruijie Wi-Fi Portal)',
      branches: ['Conchu Warehouse', 'Tanza Main', 'Bacoor', 'Amaya', 'Jack Building', 'Bulacan'],
      totalAssets: assets.length,
      assetsNeedingAttention: downAssets,
      totalPmTasks: tasks.length,
      pendingPmTasks: pendingPm,
      urgentOrZeroStockParts: urgentParts,
      totalHelpdeskTickets: tickets.length,
      topHelpdeskCategories,
      totalWifiVouchers: vouchers.length,
      recentDeltas: Array.isArray(deltasRes.data) ? deltasRes.data : [],
    },
    existingTitles,
  };
}

async function runProjectImprovementResearch(
  client: SupabaseClient,
  options: { focusArea: string; customTopic?: string }
): Promise<{ proposals: ImprovementProposal[]; researchedAt: string }> {
  // Fail fast if GEMINI_API_KEY is missing before hitting Supabase state
  getValidatedGeminiApiKey();

  const { operationalSummary, existingTitles } = await gatherProjectResearchContext(client);
  const researchedAt = new Date().toISOString();

  await client.from('monitor_state').upsert(
    {
      id: RESEARCH_STATE_ID,
      last_checked_at: researchedAt,
      last_sync_status: 'researching',
      last_delta_count: 0,
      last_error: null,
      updated_at: researchedAt,
    },
    { onConflict: 'id' }
  );

  try {
    const researchPrompt = [
      `Focus Area: ${options.focusArea}`,
      options.customTopic ? `Specific Question / Topic: ${options.customTopic}` : '',
      `Live Project Operational Snapshot:\n${JSON.stringify(operationalSummary, null, 2)}`,
      existingTitles.length > 0
        ? `Already Researched Topics (DO NOT repeat these—propose fresh angles):\n- ${existingTitles.join('\n- ')}`
        : '',
      'Use Google Search to research proven IT CMMS, helpdesk ticket deflection, kiosk/printer/network reliability, Ruijie captive portal security, preventive maintenance automation, and full-stack React + Express + Supabase engineering improvements.',
      'Produce 2 to 3 specific, practical, high-ROI improvement proposals tailored to TRISTELLAR IT DEPT. CMMS.',
    ]
      .filter(Boolean)
      .join('\n\n');

    // Step 1: Grounded research with Google Search
    const groundedRes = await generateGeminiContentWithGuardrails({
      model: 'gemini-4-hydrogen',
      contents: researchPrompt,
      config: {
        systemInstruction:
          'You are a Principal IT Systems & Full-Stack CMMS Improvement Researcher. Research practical, real-world ways to reduce helpdesk downtime, harden Ruijie Wi-Fi/network operations, streamline preventive maintenance, and modernize this React + Express + Supabase CMMS.',
        tools: [{ googleSearch: {} }],
      },
    });

    const groundedText = (groundedRes.text || '').trim();
    if (!groundedText) {
      throw new Error('Gemini research returned empty findings.');
    }

    const rawChunks =
      groundedRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const extractedSources: ResearchSource[] = [];
    const seenUris = new Set<string>();
    for (const chunk of rawChunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      const uri = typeof web?.uri === 'string' ? web.uri.trim() : '';
      const title = typeof web?.title === 'string' ? web.title.trim() : '';
      if (!uri || !/^https?:\/\//i.test(uri) || seenUris.has(uri)) continue;
      seenUris.add(uri);
      extractedSources.push({
        title: title || uri,
        uri,
      });
      if (extractedSources.length >= 6) break;
    }

    // Step 2: Structure the grounded findings into actionable CMMS improvement proposals
    const structuredRes = await generateGeminiContentWithGuardrails({
      model: 'gemini-4-hydrogen',
      contents: [
        `Grounded Research Findings:\n${groundedText}`,
        `Operational Snapshot Reference:\n${JSON.stringify(operationalSummary)}`,
      ].join('\n\n'),
      config: {
        systemInstruction:
          'Convert the grounded research findings into 2 to 3 structured, concrete improvement proposals for TRISTELLAR IT DEPT. CMMS. Avoid generic advice; include exact measurable problems observed and concrete implementation steps.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
              title: { type: Type.STRING },
              problemObserved: { type: Type.STRING },
              recommendation: { type: Type.STRING },
              expectedImpact: { type: Type.STRING },
              implementationSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'category',
              'priority',
              'title',
              'problemObserved',
              'recommendation',
              'expectedImpact',
              'implementationSteps',
            ],
          },
        },
      },
    });

    const structuredRaw = (structuredRes.text || '').trim();
    if (!structuredRaw) {
      throw new Error('Gemini failed to format structured research proposals.');
    }

    const parsed = JSON.parse(structuredRaw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('Gemini returned no structured improvement proposals.');
    }

    const nowIso = new Date().toISOString();
    const rowsToInsert = parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 3)
      .map((item, idx) => {
        const prioRaw = String(item.priority || 'medium').toLowerCase();
        const priority: ResearchPriority =
          prioRaw === 'high' || prioRaw === 'low' ? prioRaw : 'medium';
        const steps = Array.isArray(item.implementationSteps)
          ? item.implementationSteps
              .map((s) => String(s || '').trim())
              .filter(Boolean)
              .slice(0, 6)
          : [];
        const id = `res-${Date.now().toString(36)}-${idx}-${crypto
          .randomBytes(3)
          .toString('hex')}`;

        return {
          id,
          focus_area: options.focusArea,
          category: String(item.category || 'Operations').trim().slice(0, 60) || 'Operations',
          priority,
          title: String(item.title || 'CMMS Improvement Proposal').trim().slice(0, 140),
          problem_observed: String(item.problemObserved || '').trim().slice(0, 600),
          recommendation: String(item.recommendation || '').trim().slice(0, 800),
          expected_impact: String(item.expectedImpact || '').trim().slice(0, 400),
          implementation_steps: steps,
          sources: extractedSources,
          status: 'new',
          created_at: nowIso,
          updated_at: nowIso,
        };
      })
      .filter((r) => Boolean(r.title && r.recommendation));

    if (rowsToInsert.length === 0) {
      throw new Error('No valid improvement proposals could be parsed.');
    }

    const { error: insertErr } = await client
      .from('improvement_research')
      .insert(rowsToInsert);

    if (insertErr) {
      if (isMissingRelationError(insertErr)) {
        throw new Error(
          'Table "public.improvement_research" does not exist in Supabase yet. Run supabase/migrations/20261128010000_create_improvement_research.sql in the Supabase SQL Editor.'
        );
      }
      throw new Error(`Failed saving research proposals: ${insertErr.message}`);
    }

    await client.from('monitor_state').upsert(
      {
        id: RESEARCH_STATE_ID,
        last_checked_at: nowIso,
        last_sync_status: 'ok',
        last_delta_count: rowsToInsert.length,
        last_error: null,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );

    const proposals: ImprovementProposal[] = rowsToInsert.map((r) => ({
      id: r.id,
      focusArea: r.focus_area,
      category: r.category,
      priority: r.priority as ResearchPriority,
      title: r.title,
      problemObserved: r.problem_observed,
      recommendation: r.recommendation,
      expectedImpact: r.expected_impact,
      implementationSteps: r.implementation_steps,
      sources: r.sources,
      status: 'new',
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    return { proposals, researchedAt: nowIso };
  } catch (err) {
    const cleanErrMsg =
      err instanceof GeminiAuthError || err instanceof GeminiQuotaError
        ? err.message
        : sanitizeGeminiErrorDetail(err) ||
          (err instanceof Error ? err.message : 'Research agent run failed.');
    await client.from('monitor_state').upsert(
      {
        id: RESEARCH_STATE_ID,
        last_checked_at: researchedAt,
        last_sync_status:
          err instanceof GeminiQuotaError || isGeminiQuotaExceeded(err)
            ? 'paused_quota'
            : 'error',
        last_delta_count: 0,
        last_error: cleanErrMsg.slice(0, 500),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    throw err;
  }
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
  'research-agent': {
    name: 'Improvement Research Agent',
    role: 'Continuous CMMS Optimization & Reliability Researcher',
    guidance:
      'Focus on diagnosing recurring bottlenecks across CMMS metrics, reviewing existing improvement proposals, and suggesting actionable engineering or operational upgrades.',
  },
};

async function gatherAgentChatContext(
  client: SupabaseClient,
  agentId: AgentChatId
): Promise<Record<string, unknown>> {
  const [stateRes, deltasRes, researchRes, ticketsRes, vouchersRes] = await Promise.all([
    client.from('cmms_state').select('payload, updated_at').eq('id', 1).maybeSingle(),
    client
      .from('cmms_deltas')
      .select('source_table, category, severity, title, summary, status, detected_at')
      .order('detected_at', { ascending: false })
      .limit(20),
    client
      .from('improvement_research')
      .select('focus_area, priority, title, problem_observed, recommendation, status')
      .order('created_at', { ascending: false })
      .limit(10),
    client
      .from('helpdesk_tickets')
      .select('ticket_no, date, branch_location, description, category, status, attended_by')
      .order('updated_at', { ascending: false })
      .limit(15),
    client
      .from('wifi_voucher_submissions')
      .select('employee_name, device_type, branch_location, voucher_code, created_at')
      .order('created_at', { ascending: false })
      .limit(12),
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
    baseContext.disposalItems = disposalItems.slice(0, 15).map((d) => ({
      equipment: d.equipment,
      branch: d.branch,
      recommendation: d.recommendation,
      remarks: d.remarks,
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

  if (agentId === 'all' || agentId === 'comms-handover') {
    const [notesRes, chatRes] = await Promise.all([
      client
        .from('it_notes')
        .select('title, category, branch_location, author, pinned, updated_at')
        .order('updated_at', { ascending: false })
        .limit(12),
      client
        .from('team_chat_messages')
        .select('channel, sender, content, branch_location, created_at')
        .order('created_at', { ascending: false })
        .limit(12),
    ]);
    baseContext.teamHandoverNotes = Array.isArray(notesRes.data) ? notesRes.data : [];
    baseContext.recentTeamMessages = Array.isArray(chatRes.data) ? chatRes.data : [];
    baseContext.sampleAnydesk = anydeskEntries.slice(0, 10);
    baseContext.sampleCctv = cctvEntries.slice(0, 10);
    baseContext.sampleRadio = radioEntries.slice(0, 10);
  }

  if (agentId === 'all' || agentId === 'research-agent') {
    baseContext.improvementProposals = Array.isArray(researchRes.data) ? researchRes.data : [];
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
    'update_asset',
    'update_spare_part',
    'create_it_note',
    'update_delta_alerts',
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
      return {
        ok: true,
        deletedCount: 0,
        deletedSeqNumbers: [],
        message: 'No matching PM work orders were found to delete.',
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
      return {
        ok: true,
        updatedCount: 0,
        message: 'No matching PM work orders found.',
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
      return { ok: false, error: 'Matching asset not found.' };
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
      return { ok: false, error: 'Matching spare part not found.' };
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

  if (toolName === 'create_it_note') {
    const title = typeof args.title === 'string' ? args.title.trim().slice(0, 140) : '';
    const content = typeof args.content === 'string' ? args.content.trim().slice(0, 4000) : '';
    if (!title || !content) {
      return { ok: false, error: 'Both title and content are required to create an IT note.' };
    }
    const category = VALID_NOTE_CATEGORIES.has(args.category as NoteCategory)
      ? (args.category as NoteCategory)
      : 'Handover';
    const branchLocation =
      typeof args.branchLocation === 'string' && args.branchLocation.trim()
        ? args.branchLocation.trim()
        : 'All Branches';
    const pinned = args.pinned === true;
    const nowIso = new Date().toISOString();
    const noteId = `note-agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const { error } = await client.from('it_notes').insert({
      id: noteId,
      title,
      content,
      category,
      branch_location: branchLocation,
      asset_code: null,
      author: operatorName || 'IT Operator',
      pinned,
      created_at: nowIso,
      updated_at: nowIso,
    });
    if (error) {
      return { ok: false, error: `Failed to save IT note: ${error.message}` };
    }

    executedActions.push({
      tool: 'create_it_note',
      summary: `Created ${category} note "${title}"`,
      affectedCount: 1,
      items: [title],
    });
    return { ok: true, id: noteId, title, category, branchLocation };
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
  app.use(express.json({ limit: '1mb' }));
  app.use((req, _res, next) => {
    if (
      req.url === '/TRISTELLAR-IT/api' ||
      req.url.startsWith('/TRISTELLAR-IT/api/')
    ) {
      req.url = req.url.slice('/TRISTELLAR-IT'.length);
    }
    next();
  });

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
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
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/team' });

  const clients = new Map<WebSocket, OnlinePresenceUser>();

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

  wss.on('connection', (socket: WebSocket) => {
    const defaultClient: OnlinePresenceUser = {
      clientId: makeId('cli'),
      userName: 'IT Tech',
      role: 'TRISTELLAR IT',
    };
    clients.set(socket, defaultClient);

    // Send authoritative state immediately upon WebSocket connect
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
          if (serverSupabase) {
            serverSupabase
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
            if (serverSupabase) {
              serverSupabase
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
          if (serverSupabase) {
            serverSupabase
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
            if (serverSupabase) {
              serverSupabase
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
      broadcastPresence();
    });
  });

  // REST Endpoints
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      onlineCount: getOnlineUsers().length,
      messagesCount: store.messages.length,
      notesCount: store.notes.length,
    });
  });

  app.get('/api/team/state', (_req: Request, res: Response) => {
    res.json({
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

  app.post('/api/research/run', async (req: Request, res: Response) => {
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
          error: 'Failed to initialize Supabase client for research agent.',
        });
      }

      const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        focusArea?: unknown;
        customTopic?: unknown;
      };
      const focusArea =
        typeof bodyObj.focusArea === 'string' && bodyObj.focusArea.trim()
          ? bodyObj.focusArea.trim().slice(0, 80)
          : 'All Areas';
      const customTopic =
        typeof bodyObj.customTopic === 'string' && bodyObj.customTopic.trim()
          ? bodyObj.customTopic.trim().slice(0, 280)
          : undefined;

      const result = await runProjectImprovementResearch(dbClient, {
        focusArea,
        customTopic,
      });

      return res.json({
        ok: true,
        generated: result.proposals.length,
        proposals: result.proposals,
        researchedAt: result.researchedAt,
        focusArea,
      });
    } catch (err) {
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
          error:
            'The AI model is experiencing temporary high demand across Gemini servers. Please retry in a few seconds.',
        });
      }
      console.error('Research agent error:', sanitizeGeminiErrorDetail(err) || err);
      const detail = sanitizeGeminiErrorDetail(err);
      const message =
        detail || (err instanceof Error ? err.message : 'Unexpected research agent error.');
      return res.status(500).json({ error: message });
    }
  });

  app.post(
    ['/api/agent/chat', '/TRISTELLAR-IT/api/agent/chat'],
    async (req: Request, res: Response) => {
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
        };
        const allowWriteActions = bodyObj.allowWriteActions !== false;

        const rawAgentId = String(bodyObj.agentId || 'all').trim() as AgentChatId;
        const agentId: AgentChatId = Object.prototype.hasOwnProperty.call(
          AGENT_PERSONAS,
          rawAgentId
        )
          ? rawAgentId
          : 'all';
        const persona = AGENT_PERSONAS[agentId];

        const userMessage =
          typeof bodyObj.message === 'string' ? bodyObj.message.trim().slice(0, 1500) : '';
        if (!userMessage) {
          return res.status(400).json({ error: 'Message cannot be empty.' });
        }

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

        const apiKey = getValidatedGeminiApiKey();
        const contextSnapshot = await gatherAgentChatContext(dbClient, agentId);

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const authorizationInstruction = allowWriteActions
          ? [
              `Operator Write Authorization: GRANTED for signed-in operator "${operatorName}".`,
              'You HAVE live function-calling tools to search and modify CMMS records (delete_pm_tasks, update_pm_tasks, update_asset, update_spare_part, create_it_note, update_delta_alerts, plus search_pm_tasks, search_assets, search_spare_parts).',
              'Never claim you are read-only or lack permissions when Write Authorization is GRANTED.',
              'If the operator asks to find records not visible in the truncated snapshot (e.g. 2030 tasks or specific codes), always call search_pm_tasks / search_assets / search_spare_parts first.',
              'When the operator explicitly asks to delete, update, reschedule, or mark specific records (such as work orders 20304TH-01 through 20304TH-05), call the matching write tool directly, verify the tool response, and summarize the exact changes made.',
              'Only ask for clarification if a destructive request is ambiguous (e.g. "delete all tasks" without a year, status, or sequence list).',
            ].join('\n')
          : [
              'Operator Write Authorization: READ-ONLY MODE (toggled off by the operator).',
              'You still have read/search tools (search_pm_tasks, search_assets, search_spare_parts) to inspect full records beyond the snapshot.',
              'If the operator asks you to modify, create, or delete CMMS records, explain clearly that Write Authorization is currently toggled off and they can click the "Read-Only" -> "Authorize Edits" button in the top bar of this chat modal to grant live edit access.',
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

        const contents: Content[] = [
          ...formattedHistory,
          { role: 'user', parts: [{ text: userMessage }] },
        ];

        const executedActions: AgentExecutedAction[] = [];
        let replyText = '';
        let finalResponseText = '';

        for (let step = 0; step < 5; step++) {
          const stepResponse = await runGeminiWithRetryAndFallback(
            'gemini-4-hydrogen',
            (model) =>
              ai.models.generateContent({
                model,
                contents,
                config: {
                  systemInstruction,
                  tools: activeTools,
                },
              })
          );

          const modelContent = stepResponse.candidates?.[0]?.content;
          const functionCalls = stepResponse.functionCalls ?? [];

          if (functionCalls.length === 0) {
            finalResponseText = (stepResponse.text || '').trim();
            break;
          }

          if (modelContent) {
            contents.push(modelContent);
          }

          const responseParts = [];
          for (const call of functionCalls) {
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

          contents.push({
            role: 'user',
            parts: responseParts,
          });
        }

        replyText = finalResponseText.trim();
        if (!replyText && executedActions.length > 0) {
          replyText = executedActions.map((a) => `• ${a.summary}`).join('\n');
        }
        if (!replyText) {
          return res.status(502).json({
            error: 'The agent returned an empty response. Please try again.',
          });
        }

        return res.json({
          ok: true,
          agentId,
          agentName: persona.name,
          reply: replyText,
          answeredAt: new Date().toISOString(),
          actions: executedActions,
          authorized: allowWriteActions,
        });
      } catch (err) {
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

  // Autonomous background research loop when service-role + Gemini key are configured
  let backgroundResearchBusy = false;
  let backgroundResearchHalted = false;
  let backgroundCooldownUntil = 0;
  const BACKGROUND_FOCUS_ROTATION = [
    'Helpdesk & SLA Reduction',
    'Fleet & Preventive Maintenance',
    'Ruijie Wi-Fi & Network Reliability',
    'CMMS Architecture & Automation',
  ];
  let rotationIndex = 0;

  if (
    serviceRoleSupabase &&
    (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim() &&
    (process.env.GEMINI_API_KEY || '').trim() !== 'MY_GEMINI_API_KEY'
  ) {
    const researchTimer = setInterval(() => {
      if (
        backgroundResearchBusy ||
        backgroundResearchHalted ||
        Date.now() < backgroundCooldownUntil
      ) {
        return;
      }
      backgroundResearchBusy = true;
      const focusArea =
        BACKGROUND_FOCUS_ROTATION[rotationIndex % BACKGROUND_FOCUS_ROTATION.length];
      rotationIndex += 1;
      void runProjectImprovementResearch(serviceRoleSupabase, { focusArea })
        .catch((err) => {
          if (err instanceof GeminiAuthError || isGeminiAuthFailure(err)) {
            backgroundResearchHalted = true;
            clearInterval(researchTimer);
            console.info('Background improvement research paused: invalid or missing Gemini API key.');
            return;
          }
          if (err instanceof GeminiQuotaError || isGeminiQuotaExceeded(err)) {
            backgroundCooldownUntil = Date.now() + 2 * 60 * 60 * 1000;
            console.info(
              'Background improvement research paused for 2h due to Gemini API quota/rate limit.'
            );
            return;
          }
          if (isGeminiTransientError(err)) {
            backgroundCooldownUntil = Date.now() + 30 * 60 * 1000;
            console.info(
              'Background improvement research deferred due to temporary Gemini server demand.'
            );
            return;
          }
          console.warn(
            'Background improvement research cycle skipped:',
            sanitizeGeminiErrorDetail(err) || (err instanceof Error ? err.message : String(err))
          );
        })
        .finally(() => {
          backgroundResearchBusy = false;
        });
    }, 30 * 60 * 1000);
  }

  app.all('/api/*', (_req: Request, res: Response) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/TRISTELLAR-IT', express.static(distDir));
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`TRISTELLAR IT DEPT. CMMS server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
