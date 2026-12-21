import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from 'npm:@google/genai@3';

let primaryModelCooldownUntil = 0;
const PRIMARY_MODEL_COOLDOWN_MS = 30 * 60 * 1000;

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

async function runImpulsePrediction(params: {
  deploymentId?: string;
  inputs: Record<string, unknown>;
}): Promise<{ ok: boolean; status: number; data?: unknown; error?: string; deploymentId?: string }> {
  const apiKey = (Deno.env.get('IMPULSE_API_KEY') || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 500,
      error:
        'IMPULSE_API_KEY is not configured in Supabase Edge Function Secrets (and optionally set IMPULSE_DEPLOYMENT_ID).',
    };
  }
  const deploymentId = (params.deploymentId || Deno.env.get('IMPULSE_DEPLOYMENT_ID') || '').trim();
  if (!deploymentId) {
    return {
      ok: false,
      status: 400,
      error:
        'No deployment_id provided. Pass deploymentId or set IMPULSE_DEPLOYMENT_ID in Supabase Edge Function Secrets.',
    };
  }
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(deploymentId)) {
    return { ok: false, status: 400, error: 'Invalid Impulse deployment_id format.' };
  }
  const serialized = JSON.stringify({ deployment_id: deploymentId, inputs: params.inputs });
  if (serialized.length > 32_768) {
    return { ok: false, status: 400, error: 'Inference payload is too large (max 32 KB).' };
  }
  try {
    const resp = await fetch(IMPULSE_INFER_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: serialized,
      signal: AbortSignal.timeout(12_000),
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
  }
}

function getAnthropicModelCandidates(): string[] {
  const configured = (Deno.env.get('ANTHROPIC_MODEL') || '').trim();
  const base = [configured, 'claude-opus-5-5', 'claude-sonnet-4-5'].filter(Boolean);
  return Array.from(new Set(base));
}

function convertGeminiSchemaToJsonSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }
  const src = schema as Record<string, unknown>;
  const rawType = typeof src.type === 'string' ? src.type.toLowerCase() : '';
  const out: Record<string, unknown> = {};
  if (rawType) out.type = rawType;
  if (typeof src.description === 'string') out.description = src.description;
  if (Array.isArray(src.enum)) out.enum = src.enum;
  if (Array.isArray(src.required)) out.required = src.required;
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
  turnDeadlineMs?: number;
}): Promise<{ replyText: string; modelUsed: string; steps: number }> {
  const version =
    (Deno.env.get('ANTHROPIC_VERSION') || ANTHROPIC_DEFAULT_VERSION).trim() ||
    ANTHROPIC_DEFAULT_VERSION;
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
    if (budget <= 2000) break;
    steps = step + 1;

    let resData: AnthropicResponsePayload | null = null;
    let lastErr: AnthropicApiError | null = null;

    for (let mi = 0; mi < models.length; mi++) {
      const candidate = models[mi];
      const stepBudget = Math.min(18_000, Math.max(2500, deadlineMs - (Date.now() - startedAt)));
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
          signal: AbortSignal.timeout(stepBudget),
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
              `Anthropic API authentication failed (check ANTHROPIC_API_KEY in Supabase Edge Function Secrets). Upstream: ${upstreamMsg}`,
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
          const isModelNotFound =
            resp.status === 404 || lower.includes('not_found') || lower.includes('model');
          const isTransient =
            resp.status === 500 || resp.status === 502 || resp.status === 503 || resp.status === 529;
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

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

type AgentChatId =
  | 'all'
  | 'assets-fleet'
  | 'preventive-maint'
  | 'helpdesk-triage'
  | 'parts-disposal'
  | 'wifi-portal'
  | 'comms-handover';

interface AgentExecutedAction {
  tool: string;
  summary: string;
  affectedCount: number;
  items?: string[];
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

const AGENT_READ_TOOLS: FunctionDeclaration[] = [
  {
    name: 'search_pm_tasks',
    description:
      'Search all Preventive Maintenance work orders in the live CMMS database by year, quarter, status, branchLocation, seqPrefix, or keyword.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        year: { type: Type.NUMBER, description: 'Filter by PM year (e.g. 2026, 2030).' },
        quarter: { type: Type.STRING, description: 'Filter by quarter: Q1, Q2, Q3, or Q4.' },
        status: { type: Type.STRING, description: 'Filter by status: Pending or Done.' },
        branchLocation: { type: Type.STRING, description: 'Filter by branch.' },
        seqPrefix: { type: Type.STRING, description: 'Filter by seqNumber prefix.' },
        query: { type: Type.STRING, description: 'Keyword matching seqNumber, assetCode, equipmentName, or technician.' },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 60).' },
      },
    },
  },
  {
    name: 'search_assets',
    description: 'Search hardware assets in the live CMMS registry.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Keyword matching assetCode, equipmentName, serialNumber, or assignedTo.' },
        branchLocation: { type: Type.STRING, description: 'Filter by branch.' },
        operationalStatus: { type: Type.STRING, description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED.' },
        category: { type: Type.STRING, description: 'Computer, Printer, or Peripherals.' },
        limit: { type: Type.NUMBER, description: 'Maximum rows to return (default 40).' },
      },
    },
  },
  {
    name: 'search_spare_parts',
    description: 'Search spare parts inventory by keyword, urgent flag, or low stock.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Keyword matching part item, type, or description.' },
        isUrgent: { type: Type.BOOLEAN, description: 'Only return urgent spare parts if true.' },
        lowStockOnly: { type: Type.BOOLEAN, description: 'Only return parts with stockLeft <= 2 if true.' },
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
          description: 'Optional Impulse deployment_id. Defaults to IMPULSE_DEPLOYMENT_ID in Edge Function Secrets.',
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
    description: 'Delete specific Preventive Maintenance work orders from the live CMMS database.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seqNumbers: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact PM work order sequence numbers to delete.' },
        taskIds: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact task IDs to delete.' },
        year: { type: Type.NUMBER, description: 'Optional year filter.' },
        quarter: { type: Type.STRING, description: 'Optional quarter filter (Q1..Q4).' },
        status: { type: Type.STRING, description: 'Optional status filter (Pending or Done).' },
      },
    },
  },
  {
    name: 'update_pm_tasks',
    description: 'Update status, scheduledDate, actualDate, technician, or remarks on specified PM work orders.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seqNumbers: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact PM sequence numbers.' },
        taskIds: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Exact task IDs.' },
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
        equipmentName: { type: Type.STRING, description: 'Descriptive hardware name.' },
        assetCode: { type: Type.STRING, description: 'Optional asset tag/code (auto-generated if omitted).' },
        serialNumber: { type: Type.STRING, description: 'Serial number (S/N) read from label or prompt.' },
        category: { type: Type.STRING, description: 'Computer, Printer, or Peripherals (use Peripherals for routers/APs/switches).' },
        brand: { type: Type.STRING, description: 'Manufacturer brand (e.g. Tenda, Ruijie, HP).' },
        model: { type: Type.STRING, description: 'Model number/name (e.g. W15E).' },
        specification: { type: Type.STRING, description: 'Specs, MAC address, port count, or rating.' },
        branchLocation: { type: Type.STRING, description: 'Branch name (defaults to Main).' },
        assignedTo: { type: Type.STRING, description: 'Custodian or department (defaults to IT Dept.).' },
        condition: { type: Type.STRING, description: 'GOOD, FAIR, POOR, or BAD (defaults to GOOD).' },
        operationalStatus: { type: Type.STRING, description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED.' },
        notes: { type: Type.STRING, description: 'Additional notes.' },
      },
      required: ['equipmentName'],
    },
  },
  {
    name: 'update_asset',
    description: 'Update operationalStatus, condition, assignedTo, lastMaintenanceDate, or notes for a specific CMMS asset.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        assetCode: { type: Type.STRING, description: 'Exact assetCode.' },
        assetId: { type: Type.STRING, description: 'Exact asset id.' },
        operationalStatus: { type: Type.STRING, description: 'OPERATIONAL, DEGRADED, DOWN, MAINTENANCE, or RETIRED.' },
        condition: { type: Type.STRING, description: 'GOOD, FAIR, POOR, or BAD.' },
        assignedTo: { type: Type.STRING, description: 'Assigned custodian name.' },
        lastMaintenanceDate: { type: Type.STRING, description: 'YYYY-MM-DD date.' },
        notes: { type: Type.STRING, description: 'Updated asset notes.' },
      },
    },
  },
  {
    name: 'create_spare_part',
    description: 'Add a new spare part or consumable item to the CMMS spare parts inventory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        item: { type: Type.STRING, description: 'Spare part name.' },
        type: { type: Type.STRING, description: 'Part category/type (e.g. Network, Power, Printer).' },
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
    description: 'Update stockLeft, requestQuantity, isUrgent, or notes for a spare part in CMMS.',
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
    description: 'Create a new IT team handover, incident, maintenance, or runbook note.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Concise note title.' },
        content: { type: Type.STRING, description: 'Detailed note body.' },
        category: { type: Type.STRING, description: 'Handover, Runbook, Incident, Maintenance, or Config.' },
        branchLocation: { type: Type.STRING, description: 'Branch name or All Branches.' },
        pinned: { type: Type.BOOLEAN, description: 'Pin note to top if true.' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'update_delta_alerts',
    description: 'Acknowledge or resolve unacknowledged CMMS delta monitor alerts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING, description: 'acknowledged or resolved.' },
        severity: { type: Type.STRING, description: 'Optional severity filter.' },
        category: { type: Type.STRING, description: 'Optional category filter.' },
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

async function loadCmmsPayload(
  client: ReturnType<typeof createClient>
): Promise<Record<string, unknown>> {
  const { data, error } = await client
    .from('cmms_state')
    .select('payload')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw new Error(`Failed to read cmms_state: ${error.message}`);
  return data?.payload && typeof data.payload === 'object'
    ? (data.payload as Record<string, unknown>)
    : {};
}

async function saveCmmsPayload(
  client: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
  operatorUserId: string
): Promise<void> {
  const { error } = await client.from('cmms_state').upsert({
    id: 1,
    payload: { ...payload, updatedAt: new Date().toISOString() },
    updated_by: operatorUserId,
  });
  if (error) throw new Error(`Failed to save cmms_state: ${error.message}`);
}

async function executeTool(params: {
  client: ReturnType<typeof createClient>;
  operatorUserId: string;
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

  const writeTools = new Set([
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
  if (writeTools.has(toolName) && !allowWriteActions) {
    return {
      ok: false,
      error: 'Write authorization is off (Read-Only mode). Enable Edits Authorized to modify CMMS records.',
    };
  }

  if (toolName === 'search_pm_tasks') {
    const payload = await loadCmmsPayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const yearFilter = args.year !== undefined ? Number(args.year) : null;
    const quarterFilter = typeof args.quarter === 'string' ? args.quarter.trim().toUpperCase() : '';
    const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';
    const branchFilter = typeof args.branchLocation === 'string' ? args.branchLocation.trim().toLowerCase() : '';
    const seqPrefix = typeof args.seqPrefix === 'string' ? args.seqPrefix.trim().toUpperCase() : '';
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 60));

    const matched = tasks.filter((t) => {
      if (yearFilter !== null && Number.isFinite(yearFilter) && Number(t.year) !== yearFilter) return false;
      if (quarterFilter && String(t.quarter || '').toUpperCase() !== quarterFilter) return false;
      if (statusFilter && String(t.status || '').toLowerCase() !== statusFilter) return false;
      if (branchFilter && !String(t.branchLocation || '').toLowerCase().includes(branchFilter)) return false;
      if (seqPrefix && !String(t.seqNumber || '').toUpperCase().startsWith(seqPrefix)) return false;
      if (query) {
        const hay = [t.seqNumber, t.assetCode, t.equipmentName, t.branchLocation, t.technician, t.remarks]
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
    const payload = await loadCmmsPayload(client);
    const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const branch = typeof args.branchLocation === 'string' ? args.branchLocation.trim().toLowerCase() : '';
    const opStatus = typeof args.operationalStatus === 'string' ? args.operationalStatus.trim().toUpperCase() : '';
    const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));

    const matched = assets.filter((a) => {
      if (branch && !String(a.branchLocation || '').toLowerCase().includes(branch)) return false;
      if (opStatus && String(a.operationalStatus || '').toUpperCase() !== opStatus) return false;
      if (category && String(a.category || '').toLowerCase() !== category) return false;
      if (query) {
        const hay = [a.assetCode, a.equipmentName, a.serialNumber, a.assignedTo, a.brand, a.model]
          .map((v) => String(v || '').toLowerCase())
          .join(' ');
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return { totalMatching: matched.length, assets: matched.slice(0, limit) };
  }

  if (toolName === 'search_spare_parts') {
    const payload = await loadCmmsPayload(client);
    const parts = Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [];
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

    return { totalMatching: matched.length, parts: matched.slice(0, limit) };
  }

  if (toolName === 'search_disposal_items') {
    const payload = await loadCmmsPayload(client);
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

    return { totalMatching: matched.length, disposalItems: matched.slice(0, limit) };
  }

  if (toolName === 'delete_pm_tasks') {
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
    const yearFilter = args.year !== undefined ? Number(args.year) : null;
    const quarterFilter = typeof args.quarter === 'string' ? args.quarter.trim().toUpperCase() : '';
    const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : '';

    if (seqSet.size === 0 && idSet.size === 0 && !(yearFilter !== null && Number.isFinite(yearFilter))) {
      return { ok: false, error: 'Specify seqNumbers, taskIds, or year before deleting PM work orders.' };
    }

    const payload = await loadCmmsPayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];

    const deletedLabels: string[] = [];
    const remaining = tasks.filter((t) => {
      const seq = String(t.seqNumber || '').trim().toUpperCase();
      const id = String(t.id || '').trim();
      let match =
        seqSet.size > 0 || idSet.size > 0
          ? seqSet.has(seq) || idSet.has(id)
          : yearFilter !== null && Number(t.year) === yearFilter;
      if (match && yearFilter !== null && Number.isFinite(yearFilter) && Number(t.year) !== yearFilter) match = false;
      if (match && quarterFilter && String(t.quarter || '').toUpperCase() !== quarterFilter) match = false;
      if (match && statusFilter && String(t.status || '').toLowerCase() !== statusFilter) match = false;

      if (match) {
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
        error: 'No matching PM work orders found to delete.',
        diagnosticHint:
          'Call search_pm_tasks to inspect actual seqNumber, year, quarter, or task id values before retrying delete_pm_tasks.',
        sampleSeqNumbers: sampleSeqs,
      };
    }

    payload.maintenanceTasks = remaining;
    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'delete_pm_tasks',
      summary: `Deleted ${deletedLabels.length} PM work order(s)`,
      affectedCount: deletedLabels.length,
      items: deletedLabels.slice(0, 12),
    });
    return { ok: true, deletedCount: deletedLabels.length, deletedSeqNumbers: deletedLabels };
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
      return { ok: false, error: 'Provide seqNumbers or taskIds to update PM work orders.' };
    }

    const payload = await loadCmmsPayload(client);
    const tasks = Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [];
    const todayIso = new Date().toISOString().slice(0, 10);
    const updatedLabels: string[] = [];

    payload.maintenanceTasks = tasks.map((t) => {
      const seq = String(t.seqNumber || '').trim().toUpperCase();
      const id = String(t.id || '').trim();
      if (!seqSet.has(seq) && !idSet.has(id)) return t;
      const next = { ...t };
      if (args.status === 'Done' || args.status === 'Pending') {
        next.status = args.status;
        if (args.status === 'Done' && !next.actualDate && typeof args.actualDate !== 'string') {
          next.actualDate = todayIso;
        }
        if (args.status === 'Pending') next.actualDate = '';
      }
      if (typeof args.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate.trim())) {
        next.scheduledDate = args.scheduledDate.trim();
      }
      if (typeof args.actualDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.actualDate.trim())) {
        next.actualDate = args.actualDate.trim();
      }
      if (args.technician === 'Mac' || args.technician === 'Francis' || args.technician === 'Vhon') {
        next.technician = args.technician;
      }
      if (typeof args.remarks === 'string') {
        next.remarks = args.remarks.trim();
      }
      updatedLabels.push(String(next.seqNumber || next.assetCode || next.id));
      return next;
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

    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'update_pm_tasks',
      summary: `Updated ${updatedLabels.length} PM work order(s)`,
      affectedCount: updatedLabels.length,
      items: updatedLabels.slice(0, 12),
    });
    return { ok: true, updatedCount: updatedLabels.length, updatedSeqNumbers: updatedLabels };
  }

  if (toolName === 'create_asset') {
    const equipmentName = typeof args.equipmentName === 'string' ? args.equipmentName.trim().slice(0, 140) : '';
    if (!equipmentName) {
      return { ok: false, error: 'equipmentName is required to add an asset.' };
    }

    const payload = await loadCmmsPayload(client);
    const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
    const serialNumber = typeof args.serialNumber === 'string' ? args.serialNumber.trim().slice(0, 120) : '';
    const rawCode = typeof args.assetCode === 'string' ? args.assetCode.trim().toUpperCase().slice(0, 60) : '';

    const existingBySerial = serialNumber
      ? assets.find((a) => String(a.serialNumber || '').trim().toUpperCase() === serialNumber.toUpperCase())
      : undefined;
    if (existingBySerial) {
      return {
        ok: false,
        error: `An asset with serial number "${serialNumber}" already exists (${String(existingBySerial.assetCode || existingBySerial.equipmentName)}).`,
        existingAsset: existingBySerial,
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
    } else if (assets.some((a) => String(a.assetCode || '').trim().toUpperCase() === assetCode)) {
      return { ok: false, error: `Asset code "${assetCode}" already exists.` };
    }

    const rawCategory = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const category =
      rawCategory === 'computer' ? 'Computer' : rawCategory === 'printer' ? 'Printer' : 'Peripherals';
    const validStatuses = new Set(['OPERATIONAL', 'DEGRADED', 'DOWN', 'MAINTENANCE', 'RETIRED']);
    const rawStatus = typeof args.operationalStatus === 'string' ? args.operationalStatus.trim().toUpperCase() : '';
    const operationalStatus = validStatuses.has(rawStatus) ? rawStatus : 'OPERATIONAL';
    const validConditions = new Set(['GOOD', 'FAIR', 'POOR', 'BAD']);
    const rawCond = typeof args.condition === 'string' ? args.condition.trim().toUpperCase() : '';
    const condition = validConditions.has(rawCond) ? rawCond : 'GOOD';

    const brandVal = typeof args.brand === 'string' ? args.brand.trim().slice(0, 80) : '';
    const modelVal = typeof args.model === 'string' ? args.model.trim().slice(0, 80) : '';
    const specVal = typeof args.specification === 'string' ? args.specification.trim().slice(0, 300) : '';
    const notesVal = typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim().slice(0, 400) : `Added by ${operatorName || 'IT Operator'} via AI Agent`;
    const matchHaystack = `${serialNumber} ${brandVal} ${modelVal} ${equipmentName} ${specVal}`.toLowerCase();
    const matchedPhotoUrl = /optiplex|dl-?70\d{2}/i.test(matchHaystack)
      ? '/assets/hardware/dell-optiplex.png'
      : /latitude/i.test(matchHaystack)
        ? '/assets/hardware/dell-latitude.jpg'
        : /thinkpad|x1\s*carbon|lnv-?x1/i.test(matchHaystack)
          ? '/assets/hardware/thinkpad-x1.jpg'
          : /prodesk|elitedesk|hp-?pd/i.test(matchHaystack)
            ? '/assets/hardware/hp-prodesk.jpg'
            : /proliant|ml350|dl3[68]0|hpe-?ml/i.test(matchHaystack)
              ? '/assets/hardware/hpe-proliant.jpg'
              : /laserjet|m40[246]|vnb\d/i.test(matchHaystack)
                ? '/assets/hardware/hp-laserjet.jpg'
                : /lq-?\d{3}|dot\s*matrix|eps-?lq/i.test(matchHaystack)
                  ? '/assets/hardware/epson-lq.jpg'
                  : /brother.*\b(mfc|printer)|mfc-?[lj]\d+/i.test(matchHaystack)
                    ? '/assets/hardware/brother-mfc.jpg'
                    : /barcode\s*scanner|ds2208|zbr-?ds/i.test(matchHaystack)
                      ? '/assets/hardware/barcode-scanner.jpg'
                      : /unifi\s*switch|usw-?\d+|ubnt-?usw/i.test(matchHaystack)
                        ? '/assets/hardware/unifi-switch.jpg'
                        : /unifi\s*(ap|access\s*point)|uap-/i.test(matchHaystack)
                          ? '/assets/hardware/unifi-ap.jpg'
                          : /back-?ups|smart-?ups|apc-?bx/i.test(matchHaystack)
                            ? '/assets/hardware/apc-ups.jpg'
                            : /tenda|w15e|d53ac8|2207747/i.test(matchHaystack)
                              ? '/assets/hardware/tenda-router.jpg'
                              : /tp-?link|ax1500/i.test(matchHaystack)
                                ? '/assets/hardware/tp-link-router.jpg'
                                : /mikrotik|rb951|routerboard/i.test(matchHaystack)
                                  ? '/assets/hardware/mikrotik-router.jpg'
                                  : 'N/A';

    const newAsset = {
      id: `ast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      equipmentName,
      assetCode,
      serialNumber,
      category,
      brand: brandVal,
      model: modelVal,
      specification: specVal,
      branchLocation: typeof args.branchLocation === 'string' && args.branchLocation.trim() ? args.branchLocation.trim().slice(0, 60) : 'Main',
      assignedTo: typeof args.assignedTo === 'string' && args.assignedTo.trim() ? args.assignedTo.trim().slice(0, 80) : operatorName || 'IT Dept.',
      condition,
      operationalStatus,
      lastMaintenanceDate: new Date().toISOString().slice(0, 10),
      notes: notesVal,
      photoUrl: matchedPhotoUrl,
    };

    payload.assets = [newAsset, ...assets];
    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'create_asset',
      summary: `Added asset ${assetCode} (${equipmentName})`,
      affectedCount: 1,
      items: [assetCode],
    });
    return { ok: true, asset: newAsset };
  }

  if (toolName === 'update_asset') {
    const code = typeof args.assetCode === 'string' ? args.assetCode.trim().toUpperCase() : '';
    const id = typeof args.assetId === 'string' ? args.assetId.trim() : '';
    if (!code && !id) return { ok: false, error: 'Provide assetCode or assetId.' };

    const payload = await loadCmmsPayload(client);
    const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
    const updatedItems: string[] = [];

    payload.assets = assets.map((a) => {
      const matches = (code && String(a.assetCode || '').trim().toUpperCase() === code) || (id && String(a.id || '').trim() === id);
      if (!matches) return a;
      const next = { ...a };
      if (typeof args.operationalStatus === 'string') next.operationalStatus = args.operationalStatus.trim().toUpperCase();
      if (typeof args.condition === 'string') next.condition = args.condition.trim().toUpperCase();
      if (typeof args.assignedTo === 'string') next.assignedTo = args.assignedTo.trim();
      if (typeof args.lastMaintenanceDate === 'string') next.lastMaintenanceDate = args.lastMaintenanceDate.trim();
      if (typeof args.notes === 'string') next.notes = args.notes.trim();
      updatedItems.push(`${String(next.assetCode || next.id)} (${String(next.operationalStatus || '')})`);
      return next;
    });

    if (updatedItems.length === 0) {
      const closestAssets = assets
        .filter((a) => {
          const hay = `${String(a.assetCode || '')} ${String(a.equipmentName || '')}`.toLowerCase();
          return code ? hay.includes(code.toLowerCase().slice(0, 4)) : false;
        })
        .slice(0, 6)
        .map((a) => ({ id: a.id, assetCode: a.assetCode, equipmentName: a.equipmentName }));
      return {
        ok: false,
        updatedCount: 0,
        error: 'Matching asset not found.',
        diagnosticHint:
          'Call search_assets to find the exact assetCode or assetId and retry update_asset.',
        closestAssets,
      };
    }
    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'update_asset',
      summary: `Updated asset ${updatedItems[0]}`,
      affectedCount: updatedItems.length,
      items: updatedItems,
    });
    return { ok: true, updatedCount: updatedItems.length, items: updatedItems };
  }

  if (toolName === 'create_spare_part') {
    const item = typeof args.item === 'string' ? args.item.trim().slice(0, 140) : '';
    if (!item) return { ok: false, error: 'item name is required to add a spare part.' };
    const payload = await loadCmmsPayload(client);
    const parts = Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [];
    const newPart = {
      id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      item,
      type: typeof args.type === 'string' && args.type.trim() ? args.type.trim().slice(0, 60) : 'Hardware',
      description: typeof args.description === 'string' && args.description.trim() ? args.description.trim().slice(0, 240) : item,
      requestQuantity: args.requestQuantity !== undefined && Number.isFinite(Number(args.requestQuantity)) ? Math.max(0, Number(args.requestQuantity)) : 0,
      stockLeft: args.stockLeft !== undefined && Number.isFinite(Number(args.stockLeft)) ? Math.max(0, Number(args.stockLeft)) : 1,
      isUrgent: args.isUrgent === true,
      fromJack: false,
      notes: typeof args.notes === 'string' ? args.notes.trim().slice(0, 300) : '',
    };
    payload.spareParts = [newPart, ...parts];
    await saveCmmsPayload(client, payload, operatorUserId);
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
    if (!partId && !itemName) return { ok: false, error: 'Provide partId or item name.' };

    const payload = await loadCmmsPayload(client);
    const parts = Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [];
    const updatedItems: string[] = [];

    payload.spareParts = parts.map((p) => {
      const matches = (partId && String(p.id || '') === partId) || (itemName && String(p.item || '').toLowerCase().includes(itemName));
      if (!matches) return p;
      const next = { ...p };
      if (args.stockLeft !== undefined && Number.isFinite(Number(args.stockLeft))) next.stockLeft = Math.max(0, Number(args.stockLeft));
      if (args.requestQuantity !== undefined && Number.isFinite(Number(args.requestQuantity))) next.requestQuantity = Math.max(0, Number(args.requestQuantity));
      if (typeof args.isUrgent === 'boolean') next.isUrgent = args.isUrgent;
      if (typeof args.notes === 'string') next.notes = args.notes.trim();
      updatedItems.push(String(next.item || next.id));
      return next;
    });

    if (updatedItems.length === 0) {
      const sampleParts = parts.slice(0, 8).map((p) => ({ id: p.id, item: p.item }));
      return {
        ok: false,
        updatedCount: 0,
        error: 'Matching spare part not found.',
        diagnosticHint:
          'Call search_spare_parts to get the exact partId or item name and retry update_spare_part.',
        sampleParts,
      };
    }
    await saveCmmsPayload(client, payload, operatorUserId);
    executedActions.push({
      tool: 'update_spare_part',
      summary: `Updated spare part ${updatedItems[0]}`,
      affectedCount: updatedItems.length,
      items: updatedItems,
    });
    return { ok: true, updatedCount: updatedItems.length, items: updatedItems };
  }

  if (toolName === 'create_disposal_items') {
    const rawItems = Array.isArray(args.items) ? args.items : [];
    if (rawItems.length === 0) {
      return { ok: false, error: 'Provide at least one item in items[] to log into Disposal / Keep.' };
    }

    const payload = await loadCmmsPayload(client);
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
    await saveCmmsPayload(client, payload, operatorUserId);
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
    if (!title || !content) return { ok: false, error: 'Both title and content are required.' };

    const nowIso = new Date().toISOString();
    const noteId = `note-agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const rawCat = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const category =
      rawCat === 'runbook'
        ? 'Runbook'
        : rawCat === 'incident'
        ? 'Incident'
        : rawCat === 'maintenance'
        ? 'Maintenance'
        : rawCat === 'config'
        ? 'Config'
        : 'Handover';
    const branchLocation =
      typeof args.branchLocation === 'string' && args.branchLocation.trim()
        ? args.branchLocation.trim().slice(0, 100)
        : 'All Branches';
    const assetCode =
      typeof args.assetCode === 'string' && args.assetCode.trim()
        ? args.assetCode.trim().slice(0, 60)
        : null;
    const pinned = args.pinned === true;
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

    if (error) {
      const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
      const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
      if (supabaseUrl && serviceRoleKey) {
        // Operator JWT was already verified via dbClient.auth.getUser() before entering executeTool.
        const adminClient = createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const adminRes = await adminClient.from('it_notes').insert(noteRow);
        error = adminRes.error;
      }
    }

    if (error) {
      const primaryErrorMsg = error.message;
      try {
        const payload = await loadCmmsPayload(client);
        const existingNotes = Array.isArray(payload.itNotes)
          ? (payload.itNotes as Record<string, unknown>[])
          : [];
        const snapshotNote = {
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
        await saveCmmsPayload(client, payload, operatorUserId);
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
    const targetStatus = args.status === 'resolved' ? 'resolved' : 'acknowledged';
    const severityFilter = typeof args.severity === 'string' ? args.severity.trim().toLowerCase() : '';
    const categoryFilter = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';

    let q = client.from('cmms_deltas').select('id, severity, category').eq('status', 'unacknowledged');
    if (severityFilter) q = q.eq('severity', severityFilter);
    const { data: rows, error: fetchErr } = await q.limit(100);
    if (fetchErr) return { ok: false, error: `Failed to load delta alerts: ${fetchErr.message}` };

    const targetIds = (rows ?? [])
      .filter((r) => (categoryFilter ? String(r.category || '').toLowerCase().includes(categoryFilter) : true))
      .map((r) => String(r.id));

    if (targetIds.length === 0) return { ok: true, updatedCount: 0, message: 'No matching unacknowledged alerts.' };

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
    if (updateErr) return { ok: false, error: `Failed to update delta alerts: ${updateErr.message}` };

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
    const payload = await loadCmmsPayload(client);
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
    for (const a of assets) {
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
      await saveCmmsPayload(client, payload, operatorUserId);
    }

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
    const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
    const defaultChatId = (Deno.env.get('TELEGRAM_DEFAULT_CHAT_ID') || '').trim();
    const allowedRaw = (Deno.env.get('TELEGRAM_ALLOWED_CHAT_IDS') || '').trim();
    const allowedIds = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!botToken) {
      return {
        ok: false,
        configured: false,
        error: 'TELEGRAM_BOT_TOKEN is not set in Supabase Edge Function Secrets.',
        setupHint:
          'Run `supabase secrets set TELEGRAM_BOT_TOKEN="<token>" TELEGRAM_DEFAULT_CHAT_ID="<chat_id>"` and redeploy.',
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
        configured: Boolean((Deno.env.get('IMPULSE_API_KEY') || '').trim()),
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
    const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
    if (!botToken) {
      return {
        ok: false,
        error: 'TELEGRAM_BOT_TOKEN is not configured in Supabase Edge Function Secrets.',
      };
    }

    const allowedRaw = (Deno.env.get('TELEGRAM_ALLOWED_CHAT_IDS') || '').trim();
    const allowedIds = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const defaultChatId = (Deno.env.get('TELEGRAM_DEFAULT_CHAT_ID') || '').trim() || allowedIds[0] || '';
    const requestedChatId = typeof args.chatId === 'string' ? args.chatId.trim() : '';
    const targetChatId = requestedChatId || defaultChatId;

    if (!targetChatId) {
      return {
        ok: false,
        error:
          'No target Telegram chat ID is configured. Set TELEGRAM_DEFAULT_CHAT_ID or TELEGRAM_ALLOWED_CHAT_IDS in Supabase Edge Function Secrets (send /id to your bot in Telegram to get your chat ID).',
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  const reqStartedAt = Date.now();
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY') || '')
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .trim();
    const anthropicApiKey = (Deno.env.get('ANTHROPIC_API_KEY') || '')
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .trim();

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: 'Supabase environment variables are missing in Edge Function.' }, 500);
    }
    if (!geminiApiKey && !anthropicApiKey) {
      return jsonResponse(
        {
          error:
            'GEMINI_API_KEY and ANTHROPIC_API_KEY are not configured in Supabase Edge Function Secrets.',
        },
        500
      );
    }

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.toLowerCase().startsWith('bearer ')) {
      return jsonResponse({ error: 'Unauthorized: missing Supabase session token.' }, 401);
    }

    const dbClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const authStartedAt = Date.now();
    const { data: userData, error: authErr } = await dbClient.auth.getUser();
    const authMs = Date.now() - authStartedAt;
    if (authErr || !userData.user) {
      return jsonResponse({ error: 'Unauthorized: invalid or expired Supabase session.' }, 401);
    }

    const operatorUserId = userData.user.id;
    const metaName =
      typeof userData.user.user_metadata?.full_name === 'string'
        ? userData.user.user_metadata.full_name.trim()
        : '';
    const operatorName = metaName || userData.user.email || 'IT Operator';

    const body = (await req.json().catch(() => ({}))) as {
      agentId?: unknown;
      agent?: unknown;
      message?: unknown;
      history?: unknown;
      allowWriteActions?: unknown;
      model?: unknown;
      attachments?: unknown;
    };

    const DEFAULT_FAST_MODEL = 'gemini-3.5-flash-lite';
    const FALLBACK_MODELS = [
      'gemini-3.5-flash-lite',
      'gemini-2.5-flash',
      'gemini-4-hydrogen',
    ] as const;
    const ALLOWED_CHAT_MODELS = [...FALLBACK_MODELS] as const;
    const requestedModelRaw = typeof body.model === 'string' ? body.model.trim() : '';
    const mappedModelRaw =
      requestedModelRaw === 'gemini-3.1-flash-lite' ? DEFAULT_FAST_MODEL : requestedModelRaw;
    const selectedModel = ALLOWED_CHAT_MODELS.includes(
      mappedModelRaw as (typeof ALLOWED_CHAT_MODELS)[number]
    )
      ? mappedModelRaw
      : DEFAULT_FAST_MODEL;

    const rawAgent = String(body.agentId || body.agent || 'all').trim() as AgentChatId;
    const agentId: AgentChatId = Object.prototype.hasOwnProperty.call(AGENT_PERSONAS, rawAgent)
      ? rawAgent
      : 'all';
    const persona = AGENT_PERSONAS[agentId];
    const allowWriteActions = body.allowWriteActions !== false;

    const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 3) : [];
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
        return jsonResponse(
          { error: 'Invalid image attachment. Upload a valid JPEG, PNG, WEBP, or GIF photo under 3 MB.' },
          400
        );
      }
      validatedAttachments.push({ mimeType: mime, dataBase64: b64 });
    }

    const rawUserMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';
    if (!rawUserMessage && validatedAttachments.length === 0) {
      return jsonResponse({ error: 'Message or photo attachment is required.' }, 400);
    }
    const userMessage =
      rawUserMessage ||
      'Analyze the attached photo(s) in the context of TRISTELLAR IT CMMS (hardware condition, asset tags, error screens, parts, or maintenance).';

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const formattedHistory: Content[] = rawHistory
      .filter((item): item is { role?: unknown; text?: unknown } => Boolean(item && typeof item === 'object'))
      .slice(-12)
      .map((item) => {
        const role: 'user' | 'model' = item.role === 'model' ? 'model' : 'user';
        const text = typeof item.text === 'string' ? item.text.trim().slice(0, 2000) : '';
        return { role, parts: [{ text }] };
      })
      .filter((item) => Boolean(item.parts?.[0]?.text));

    const contextStartedAt = Date.now();
    const [stateRes, deltasRes] = await Promise.all([
      dbClient.from('cmms_state').select('payload, updated_at').eq('id', 1).maybeSingle(),
      dbClient
        .from('cmms_deltas')
        .select('source_table, category, severity, title, summary, status, detected_at')
        .order('detected_at', { ascending: false })
        .limit(15),
    ]);
    const contextMs = Date.now() - contextStartedAt;

    const payload =
      stateRes.data?.payload && typeof stateRes.data.payload === 'object'
        ? (stateRes.data.payload as Record<string, unknown>)
        : {};
    const assets = Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [];
    const tasks = Array.isArray(payload.maintenanceTasks) ? (payload.maintenanceTasks as Record<string, unknown>[]) : [];
    const parts = Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [];
    const disposalItems = Array.isArray(payload.disposalItems) ? (payload.disposalItems as Record<string, unknown>[]) : [];
    const vouchers = Array.isArray(payload.wifiVouchers) ? (payload.wifiVouchers as Record<string, unknown>[]) : [];
    const tickets = Array.isArray(payload.helpdeskTickets) ? (payload.helpdeskTickets as Record<string, unknown>[]) : [];

    const contextSnapshot = {
      snapshotUpdatedAt: stateRes.data?.updated_at || payload.updatedAt || null,
      counts: {
        assets: assets.length,
        pmTasks: tasks.length,
        pmPending: tasks.filter((t) => t.status === 'Pending').length,
        pmDone: tasks.filter((t) => t.status === 'Done').length,
        spareParts: parts.length,
        disposalItems: disposalItems.length,
        helpdeskTickets: tickets.length,
        wifiVouchers: vouchers.length,
      },
      pendingPmSample: tasks
        .filter((t) => t.status === 'Pending')
        .slice(0, 15)
        .map((t) => ({
          seqNumber: t.seqNumber,
          assetCode: t.assetCode,
          equipmentName: t.equipmentName,
          branchLocation: t.branchLocation,
          quarter: t.quarter,
          year: t.year,
          scheduledDate: t.scheduledDate,
          technician: t.technician,
        })),
      attentionAssets: assets
        .filter((a) => a.operationalStatus !== 'OPERATIONAL')
        .slice(0, 15)
        .map((a) => ({
          assetCode: a.assetCode,
          equipmentName: a.equipmentName,
          branchLocation: a.branchLocation,
          operationalStatus: a.operationalStatus,
          condition: a.condition,
          assignedTo: a.assignedTo,
        })),
      urgentParts: parts
        .filter((p) => p.isUrgent || Number(p.stockLeft ?? 0) <= 2)
        .slice(0, 12)
        .map((p) => ({
          item: p.item,
          type: p.type,
          stockLeft: p.stockLeft,
          isUrgent: Boolean(p.isUrgent),
        })),
      recentTickets: tickets.slice(0, 10).map((tk) => ({
        ticketNo: tk.ticketNo,
        date: tk.date,
        branchLocation: tk.branchLocation,
        category: tk.category,
        description: tk.description,
        status: tk.status,
      })),
      recentDeltas: deltasRes.data ?? [],
    };

    const ai = geminiApiKey
      ? new GoogleGenAI({
          apiKey: geminiApiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        })
      : null;

    const authInstruction = allowWriteActions
      ? [
          `Operator Write Authorization: GRANTED for "${operatorName}". Use the provided search, creation (create_it_note, create_asset, create_spare_part, create_disposal_items), update, diagnostic, and Telegram tools directly whenever needed.`,
          'PHOTO & HARDWARE LABEL WORKFLOW: When an operator uploads photos or pastes a hardware table and asks to add/log/register them: (1) use create_it_note whenever they ask to add a note/reminder/request or upload a chat/message screenshot to save as a note (available from ANY agent persona); (2) use create_disposal_items for defective, keep, or disposal turnover batches (including mice/peripherals/assets marked DEFECT, KEEP, FOR DISPOSAL, or Unmarked turnover boxes with asset tags like 00070-01); (3) use create_asset for active routers/APs/switches/PCs/printers entering Asset Registry; (4) use create_spare_part for consumables/spare parts. Default branchLocation/fromBranch to "Main" if unspecified, then report all saved fields clearly.',
          'TELEGRAM RULE: ONLY call check_telegram_bot or send_telegram_message when the operator explicitly asks about Telegram or asks to message/notify Telegram. NEVER attempt to relay to Telegram as a fallback when another tool fails or when a screenshot simply contains chat text like "Reply IT".',
          'Never claim you are read-only or lack permissions when Write Authorization is GRANTED.',
          'SELF-REPAIR PROTOCOL: If any tool returns ok: false, an error, or 0 matches, NEVER stop or apologize immediately. Analyze the error and diagnosticHint, call search_pm_tasks / search_assets / search_spare_parts / inspect_cmms_health to inspect the real data, adjust your arguments or run diagnose_and_repair_cmms, and retry automatically. Clearly state the root cause found and the fix applied.',
          'When the operator asks you to check/fix errors or self-repair, call diagnose_and_repair_cmms directly.',
        ].join('\n')
      : [
          'Operator Write Authorization: READ-ONLY MODE. Use read/search/inspect_cmms_health/check_telegram_bot tools to analyze issues and tell the operator to enable Edits Authorized to apply repairs, add assets, or send Telegram messages.',
        ].join('\n');

    const systemInstruction = [
      `You are ${persona.name} (${persona.role}) inside the TRISTELLAR IT DEPT. CMMS workspace.`,
      persona.guidance,
      authInstruction,
      'Always ground answers in the live CMMS snapshot and tool results.',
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
    let finalResponseText = '';
    let modelUsed = selectedModel;
    let stepsExecuted = 0;
    let serverSelfRepair: {
      repaired: boolean;
      errorCategory: 'transient_model' | 'provider_fallback';
      originalError: string;
      diagnosis: string;
      fixApplied: string;
      checksRun: string[];
    } | undefined;

    const TURN_DEADLINE_MS = 38_000;
    const STEP_TIMEOUT_MS = 14_000;
    const llmStartedAt = Date.now();
    const remainingBudgetMs = () => TURN_DEADLINE_MS - (Date.now() - llmStartedAt);
    const thinkingFor = (m: string) =>
      m === 'gemini-3.5-flash-lite'
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
        : m === 'gemini-4-hydrogen'
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {};
    const callEdgeModel = (
      m: string,
      callContents: Content[],
      includeTools: boolean,
      capMs = STEP_TIMEOUT_MS
    ) => {
      if (!ai) {
        throw new Error('GEMINI_API_KEY is not configured.');
      }
      const budget = Math.max(2000, Math.min(capMs, remainingBudgetMs()));
      modelUsed = m;
      return ai.models.generateContent({
        model: m,
        contents: callContents,
        config: {
          systemInstruction,
          ...(includeTools ? { tools: activeTools } : {}),
          abortSignal: AbortSignal.timeout(budget),
          ...thinkingFor(m),
        },
      });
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
        turnDeadlineMs: Math.max(12_000, remainingBudgetMs()),
        executeTool: (toolName, args) =>
          executeTool({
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
        diagnosis: geminiApiKey
          ? 'Primary Gemini provider was unavailable or failed authentication.'
          : 'GEMINI_API_KEY is not configured; using Anthropic Claude directly.',
        fixApplied: `Routed turn to Anthropic Claude (${claudeRes.modelUsed}).`,
        checksRun: [`Completed turn via Anthropic Claude (${claudeRes.modelUsed})`],
      };
    };

    if (!geminiApiKey && anthropicApiKey) {
      await runClaudeFallback('GEMINI_API_KEY is not configured.');
    } else {
      try {
        for (let step = 0; step < 5; step++) {
          if (remainingBudgetMs() <= 2000) break;
          stepsExecuted = step + 1;
          const useFastFallbackDirectly =
            selectedModel === 'gemini-4-hydrogen' && Date.now() < primaryModelCooldownUntil;
          const firstModel = useFastFallbackDirectly ? DEFAULT_FAST_MODEL : selectedModel;
          const candidateChain = Array.from(new Set([firstModel, ...FALLBACK_MODELS]));

          let stepResponse;
          let lastStepErr: unknown;
          for (let ci = 0; ci < candidateChain.length; ci++) {
            const candidate = candidateChain[ci];
            if (remainingBudgetMs() <= 2000) break;
            try {
              stepResponse = await callEdgeModel(
                candidate,
                ci === 0 ? contents : contents.slice(-4),
                true,
                STEP_TIMEOUT_MS
              );
          if (ci > 0 && !serverSelfRepair) {
            const origMsg = lastStepErr instanceof Error ? lastStepErr.message : 'Primary model slow or unavailable.';
            serverSelfRepair = {
              repaired: true,
              errorCategory: 'transient_model',
              originalError: origMsg,
              diagnosis: 'Primary model turn timed out or was under high demand.',
              fixApplied: `Switched to ${candidate} for a faster response.`,
              checksRun: [`Routed turn to ${candidate}`],
            };
          }
          break;
        } catch (err) {
          lastStepErr = err;
          const errMsg = err instanceof Error ? err.message : 'Model step failed.';
          const lower = errMsg.toLowerCase();
          if (
            lower.includes('429') ||
            lower.includes('quota') ||
            lower.includes('resource_exhausted') ||
            lower.includes('api key') ||
            lower.includes('api_key_invalid') ||
            lower.includes('401') ||
            lower.includes('403') ||
            lower.includes('unauthenticated') ||
            lower.includes('permission_denied') ||
            lower.includes('service account') ||
            lower.includes('deleted or disabled')
          ) {
            throw err;
          }
          if (candidate === 'gemini-4-hydrogen') {
            primaryModelCooldownUntil = Date.now() + PRIMARY_MODEL_COOLDOWN_MS;
          }
        }
      }
      if (!stepResponse) {
        if (executedActions.length > 0) break;
        throw lastStepErr ?? new Error('Agent timed out waiting for AI model.');
      }

      const modelContent = stepResponse.candidates?.[0]?.content;
      const functionCalls = stepResponse.functionCalls ?? [];

      if (functionCalls.length === 0) {
        finalResponseText = (stepResponse.text || '').trim();
        if (!finalResponseText && remainingBudgetMs() > 3500) {
          const altModel =
            FALLBACK_MODELS.find((m) => m !== modelUsed) || 'gemini-2.5-flash';

          if (step === 0) {
            try {
              const altToolRes = await callEdgeModel(altModel, contents, true, 10_000);
              const altCalls = altToolRes.functionCalls ?? [];
              if (altCalls.length > 0) {
                const altContent = altToolRes.candidates?.[0]?.content;
                if (altContent) contents.push(altContent);
                const altResponseParts = [];
                for (const call of altCalls) {
                  const callName = call.name || '';
                  const callArgs = call.args && typeof call.args === 'object' ? (call.args as Record<string, unknown>) : {};
                  let toolOutput: Record<string, unknown>;
                  try {
                    toolOutput = await executeTool({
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
                      error: toolErr instanceof Error ? toolErr.message : 'Tool execution failed.',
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
              // Fall through to tool-free completion
            }
          }

          if (!finalResponseText) {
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
            if (remainingBudgetMs() > 3000) {
              try {
                const fallbackRes = await callEdgeModel(altModel, directPromptContents, false, 10_000);
                finalResponseText = (fallbackRes.text || '').trim();
              } catch {
                // ignore
              }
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

      if (modelContent) contents.push(modelContent);

      const responseParts = [];
      for (const call of functionCalls) {
        const callName = call.name || '';
        const callArgs = call.args && typeof call.args === 'object' ? (call.args as Record<string, unknown>) : {};
        let toolOutput: Record<string, unknown>;
        try {
          toolOutput = await executeTool({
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
            error: toolErr instanceof Error ? toolErr.message : 'Tool execution failed.',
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

          contents.push({ role: 'user', parts: responseParts });
        }
        if (!finalResponseText.trim() && executedActions.length > 0 && remainingBudgetMs() > 3500) {
          try {
            const wrapUpRes = await callEdgeModel(
              DEFAULT_FAST_MODEL,
              [
                ...contents,
                {
                  role: 'user',
                  parts: [{ text: 'Summarize your findings and completed actions concisely for the operator.' }],
                },
              ],
              false,
              8_000
            );
            finalResponseText = (wrapUpRes.text || '').trim();
          } catch {
            // ignore and fall back to executedActions bullet list
          }
        }
      } catch (geminiErr) {
        const rawErrMsg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr || '');
        const lowerErr = rawErrMsg.toLowerCase();
        const shouldFallbackToClaude =
          Boolean(anthropicApiKey) &&
          executedActions.length === 0 &&
          (lowerErr.includes('api key') ||
            lowerErr.includes('api_key_invalid') ||
            lowerErr.includes('unauthenticated') ||
            lowerErr.includes('permission_denied') ||
            lowerErr.includes('service account') ||
            lowerErr.includes('deleted or disabled') ||
            lowerErr.includes('401') ||
            lowerErr.includes('403') ||
            lowerErr.includes('429') ||
            lowerErr.includes('quota') ||
            lowerErr.includes('resource_exhausted') ||
            lowerErr.includes('503') ||
            lowerErr.includes('unavailable') ||
            lowerErr.includes('timed out') ||
            lowerErr.includes('timeout') ||
            lowerErr.includes('overloaded'));
        if (shouldFallbackToClaude) {
          await runClaudeFallback(redactSecretTokens(rawErrMsg.slice(0, 240)));
        } else {
          throw geminiErr;
        }
      }
    }
    const llmMs = Date.now() - llmStartedAt;

    const reply =
      finalResponseText ||
      (executedActions.length > 0
        ? executedActions.map((a) => `• ${a.summary}`).join('\n')
        : '');

    if (!reply) {
      return jsonResponse({ error: 'The agent returned an empty response.' }, 502);
    }

    return jsonResponse({
      ok: true,
      agentId,
      agentName: persona.name,
      reply,
      answeredAt: new Date().toISOString(),
      actions: executedActions,
      authorized: allowWriteActions,
      timing: {
        totalMs: Math.max(1, Date.now() - reqStartedAt),
        authMs,
        contextMs,
        llmMs,
        steps: stepsExecuted,
        modelUsed,
        transport: 'edge',
      },
      ...(serverSelfRepair ? { selfRepair: serverSelfRepair } : {}),
    });
  } catch (err) {
    if (err instanceof AnthropicApiError) {
      return jsonResponse({ error: redactSecretTokens(err.message) }, err.status);
    }
    const rawMsg = redactSecretTokens(
      err instanceof Error ? err.message : 'Unexpected agent-chat Edge Function error.'
    );
    const lower = rawMsg.toLowerCase();
    const isKeyAuthErr =
      lower.includes('api key') ||
      lower.includes('api_key_invalid') ||
      lower.includes('unauthenticated') ||
      lower.includes('permission_denied') ||
      lower.includes('service account') ||
      lower.includes('deleted or disabled') ||
      lower.includes('gemini_api_key');
    const msg = isKeyAuthErr
      ? `Gemini API authentication failed (check GEMINI_API_KEY in Supabase Edge Function Secrets). Upstream: ${rawMsg.slice(0, 240)}`
      : rawMsg;
    const status =
      lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')
        ? 429
        : isKeyAuthErr
        ? 401
        : lower.includes('503') || lower.includes('unavailable')
        ? 503
        : 500;
    return jsonResponse({ error: msg, serverFallbackExhausted: status === 503 }, status);
  }
});
