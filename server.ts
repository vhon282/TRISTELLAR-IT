import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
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

  try {
    return await ai.models.generateContent(params);
  } catch (err) {
    if (isGeminiAuthFailure(err)) {
      const detail = sanitizeGeminiErrorDetail(err);
      throw new GeminiAuthError(
        `Gemini API authentication failed (check GEMINI_API_KEY and Generative Language API status in Settings > Secrets).${detail ? ` Upstream: ${detail}` : ''}`
      );
    }
    throw err;
  }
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
    const errMsg = err instanceof Error ? err.message : 'Research agent run failed.';
    await client.from('monitor_state').upsert(
      {
        id: RESEARCH_STATE_ID,
        last_checked_at: researchedAt,
        last_sync_status: 'error',
        last_delta_count: 0,
        last_error: errMsg.slice(0, 500),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    throw err;
  }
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
      console.error('Monitor sync error:', err);
      const message = err instanceof Error ? err.message : 'Unexpected monitor sync error.';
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
        console.warn('Research agent auth warning:', err.message);
        return res.status(401).json({ error: err.message });
      }
      console.error('Research agent error:', err);
      const message =
        err instanceof Error ? err.message : 'Unexpected research agent error.';
      return res.status(500).json({ error: message });
    }
  });

  // Autonomous background research loop when service-role + Gemini key are configured
  let backgroundResearchBusy = false;
  let backgroundResearchHalted = false;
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
      if (backgroundResearchBusy || backgroundResearchHalted) return;
      backgroundResearchBusy = true;
      const focusArea =
        BACKGROUND_FOCUS_ROTATION[rotationIndex % BACKGROUND_FOCUS_ROTATION.length];
      rotationIndex += 1;
      void runProjectImprovementResearch(serviceRoleSupabase, { focusArea })
        .catch((err) => {
          if (err instanceof GeminiAuthError || isGeminiAuthFailure(err)) {
            backgroundResearchHalted = true;
            clearInterval(researchTimer);
            console.warn(
              'Background improvement research halted due to Gemini API authentication failure:',
              err instanceof Error ? err.message : err
            );
            return;
          }
          console.error('Background improvement research cycle failed:', err);
        })
        .finally(() => {
          backgroundResearchBusy = false;
        });
    }, 30 * 60 * 1000);
  }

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
