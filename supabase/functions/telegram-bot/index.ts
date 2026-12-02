import { createClient } from 'npm:@supabase/supabase-js@2';
import { GoogleGenAI } from 'npm:@google/genai@3';

interface TelegramChat {
  id: number;
  type?: string;
}

interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
}

interface TelegramMessage {
  message_id: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
}

interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
}

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(digestA);
  const bytesB = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

async function sendTelegramMessage(
  botToken: string,
  chatId: number,
  text: string,
  replyToMessageId?: number
): Promise<void> {
  const truncated = text.trim().slice(0, 4000) || 'No response available.';
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: truncated,
      ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
    }),
  });

  if (!res.ok) {
    console.error(`Telegram sendMessage failed with HTTP ${res.status}`);
  }
}

async function loadLiveSnapshot(
  supabaseUrl: string,
  serviceRoleKey: string
): Promise<{
  snapshotUpdatedAt: string | null;
  assets: Record<string, unknown>[];
  tasks: Record<string, unknown>[];
  parts: Record<string, unknown>[];
  tickets: Record<string, unknown>[];
  vouchers: Record<string, unknown>[];
  recentDeltas: Record<string, unknown>[];
} | null> {
  if (!supabaseUrl || !serviceRoleKey) return null;

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [stateRes, deltasRes] = await Promise.all([
    client.from('cmms_state').select('payload, updated_at').eq('id', 1).maybeSingle(),
    client
      .from('cmms_deltas')
      .select('source_table, category, severity, title, summary, status, detected_at')
      .order('detected_at', { ascending: false })
      .limit(10),
  ]);

  if (stateRes.error) {
    console.error(`Failed to read cmms_state: ${stateRes.error.message}`);
    return null;
  }

  const payload =
    stateRes.data?.payload && typeof stateRes.data.payload === 'object'
      ? (stateRes.data.payload as Record<string, unknown>)
      : {};

  return {
    snapshotUpdatedAt:
      (typeof stateRes.data?.updated_at === 'string' ? stateRes.data.updated_at : null) ||
      (typeof payload.updatedAt === 'string' ? payload.updatedAt : null),
    assets: Array.isArray(payload.assets) ? (payload.assets as Record<string, unknown>[]) : [],
    tasks: Array.isArray(payload.maintenanceTasks)
      ? (payload.maintenanceTasks as Record<string, unknown>[])
      : [],
    parts: Array.isArray(payload.spareParts) ? (payload.spareParts as Record<string, unknown>[]) : [],
    tickets: Array.isArray(payload.helpdeskTickets)
      ? (payload.helpdeskTickets as Record<string, unknown>[])
      : [],
    vouchers: Array.isArray(payload.wifiVouchers)
      ? (payload.wifiVouchers as Record<string, unknown>[])
      : [],
    recentDeltas: (deltasRes.data ?? []) as Record<string, unknown>[],
  };
}

function formatStatusReply(snapshot: NonNullable<Awaited<ReturnType<typeof loadLiveSnapshot>>>): string {
  const pmPending = snapshot.tasks.filter((t) => t.status === 'Pending').length;
  const pmDone = snapshot.tasks.filter((t) => t.status === 'Done').length;
  const nonOpAssets = snapshot.assets.filter((a) => a.operationalStatus !== 'OPERATIONAL').length;
  const urgentParts = snapshot.parts.filter((p) => p.isUrgent || Number(p.stockLeft ?? 0) <= 2).length;
  const openDeltas = snapshot.recentDeltas.filter((d) => d.status === 'unacknowledged').length;
  const availVouchers = snapshot.vouchers.filter((v) => v.status === 'Available').length;

  return [
    'TRISTELLAR IT CMMS — Live Status',
    `• Assets: ${snapshot.assets.length} total (${nonOpAssets} needing attention)`,
    `• PM Tasks: ${snapshot.tasks.length} total (${pmPending} Pending / ${pmDone} Done)`,
    `• Helpdesk Tickets: ${snapshot.tickets.length} logged`,
    `• Spare Parts: ${snapshot.parts.length} tracked (${urgentParts} urgent/low stock)`,
    `• Wi-Fi Vouchers: ${availVouchers} available`,
    `• Unacknowledged Alerts: ${openDeltas}`,
    snapshot.snapshotUpdatedAt ? `Updated: ${snapshot.snapshotUpdatedAt}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const webhookSecret = (Deno.env.get('TELEGRAM_WEBHOOK_SECRET') || '').trim();
  const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();

  // Fail closed if required secrets are missing so the webhook is never left open.
  if (!webhookSecret || !botToken) {
    console.error('Telegram webhook secrets are not configured.');
    return jsonResponse({ error: 'Webhook is not configured.' }, 500);
  }

  const providedSecret = (req.headers.get('x-telegram-bot-api-secret-token') || '').trim();
  if (!providedSecret || !(await timingSafeEqual(providedSecret, webhookSecret))) {
    return jsonResponse({ error: 'Unauthorized webhook request.' }, 401);
  }

  const update = (await req.json().catch(() => null)) as TelegramUpdate | null;
  if (!update || typeof update !== 'object') {
    return jsonResponse({ error: 'Invalid Telegram update payload.' }, 400);
  }

  const message = update.message ?? update.edited_message;
  const chatId = message?.chat?.id;
  const rawText = typeof message?.text === 'string' ? message.text.trim().slice(0, 1500) : '';

  if (typeof chatId !== 'number' || !rawText) {
    return jsonResponse({ ok: true, ignored: true });
  }

  const allowedChatsRaw = (Deno.env.get('TELEGRAM_ALLOWED_CHAT_IDS') || '').trim();
  if (allowedChatsRaw) {
    const allowedSet = new Set(
      allowedChatsRaw
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    );
    if (!allowedSet.has(String(chatId))) {
      // Acknowledge with 200 to prevent Telegram from endlessly retrying unauthorized chats.
      return jsonResponse({ ok: true, ignored: 'unauthorized_chat' });
    }
  }

  const commandToken = rawText.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() || '';

  if (commandToken === '/start' || commandToken === '/help') {
    await sendTelegramMessage(
      botToken,
      chatId,
      [
        'TRISTELLAR IT DEPT. CMMS Bot (Read-Only)',
        '',
        'Commands:',
        '/status — Live CMMS counts across assets, PM, parts, and alerts',
        '/pm — Pending Preventive Maintenance work orders summary',
        '/alerts — Recent unacknowledged delta alerts',
        '/id — Show this chat ID for TELEGRAM_DEFAULT_CHAT_ID setup',
        '',
        'Or send any question about assets, PM schedules, tickets, or spare parts.',
      ].join('\n'),
      message.message_id
    );
    return jsonResponse({ ok: true });
  }

  if (commandToken === '/id') {
    await sendTelegramMessage(
      botToken,
      chatId,
      `Your Telegram Chat ID: ${chatId}`,
      message.message_id
    );
    return jsonResponse({ ok: true });
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  const snapshot = await loadLiveSnapshot(supabaseUrl, serviceRoleKey);

  if (commandToken === '/status') {
    const text = snapshot
      ? formatStatusReply(snapshot)
      : 'Live CMMS snapshot unavailable (configure SUPABASE_SERVICE_ROLE_KEY in Edge Function Secrets).';
    await sendTelegramMessage(botToken, chatId, text, message.message_id);
    return jsonResponse({ ok: true });
  }

  if (commandToken === '/pm') {
    if (!snapshot) {
      await sendTelegramMessage(
        botToken,
        chatId,
        'Live PM data unavailable (configure SUPABASE_SERVICE_ROLE_KEY in Edge Function Secrets).',
        message.message_id
      );
      return jsonResponse({ ok: true });
    }
    const pending = snapshot.tasks.filter((t) => t.status === 'Pending');
    const doneCount = snapshot.tasks.filter((t) => t.status === 'Done').length;
    const sample = pending
      .slice(0, 10)
      .map(
        (t) =>
          `• ${String(t.seqNumber || t.assetCode || 'PM')} — ${String(t.equipmentName || 'Asset')} (${String(
            t.branchLocation || 'N/A'
          )}, ${String(t.scheduledDate || 'unscheduled')})`
      );
    const replyText = [
      `PM Summary: ${pending.length} Pending / ${doneCount} Done`,
      ...(sample.length > 0 ? ['', 'Next Pending Tasks:', ...sample] : ['', 'All PM tasks are Done.']),
    ].join('\n');
    await sendTelegramMessage(botToken, chatId, replyText, message.message_id);
    return jsonResponse({ ok: true });
  }

  if (commandToken === '/alerts') {
    if (!snapshot) {
      await sendTelegramMessage(
        botToken,
        chatId,
        'Live alerts unavailable (configure SUPABASE_SERVICE_ROLE_KEY in Edge Function Secrets).',
        message.message_id
      );
      return jsonResponse({ ok: true });
    }
    const open = snapshot.recentDeltas.filter((d) => d.status === 'unacknowledged');
    const lines = open
      .slice(0, 8)
      .map((d) => `• [${String(d.severity || 'info').toUpperCase()}] ${String(d.title || 'Alert')}: ${String(d.summary || '')}`);
    const replyText =
      lines.length > 0
        ? ['Unacknowledged CMMS Alerts:', ...lines].join('\n')
        : 'No unacknowledged CMMS delta alerts right now.';
    await sendTelegramMessage(botToken, chatId, replyText, message.message_id);
    return jsonResponse({ ok: true });
  }

  const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY') || '').trim();
  if (!geminiApiKey) {
    const fallback = snapshot
      ? `${formatStatusReply(snapshot)}\n\nTip: Set GEMINI_API_KEY in Edge Function Secrets to enable natural-language Q&A.`
      : 'Bot is online. Use /status, /pm, or /alerts (configure GEMINI_API_KEY for natural-language Q&A).';
    await sendTelegramMessage(botToken, chatId, fallback, message.message_id);
    return jsonResponse({ ok: true });
  }

  const compactContext = snapshot
    ? {
        snapshotUpdatedAt: snapshot.snapshotUpdatedAt,
        counts: {
          assets: snapshot.assets.length,
          pmTasks: snapshot.tasks.length,
          pmPending: snapshot.tasks.filter((t) => t.status === 'Pending').length,
          pmDone: snapshot.tasks.filter((t) => t.status === 'Done').length,
          spareParts: snapshot.parts.length,
          helpdeskTickets: snapshot.tickets.length,
          wifiVouchers: snapshot.vouchers.length,
        },
        pendingPmSample: snapshot.tasks.filter((t) => t.status === 'Pending').slice(0, 20),
        attentionAssets: snapshot.assets.filter((a) => a.operationalStatus !== 'OPERATIONAL').slice(0, 20),
        urgentParts: snapshot.parts.filter((p) => p.isUrgent || Number(p.stockLeft ?? 0) <= 2).slice(0, 15),
        recentTickets: snapshot.tickets.slice(0, 12),
        recentDeltas: snapshot.recentDeltas,
      }
    : { note: 'Live database snapshot unavailable; SUPABASE_SERVICE_ROLE_KEY not configured.' };

  try {
    const ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const result = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: [{ role: 'user', parts: [{ text: rawText }] }],
      config: {
        systemInstruction: [
          'You are the TRISTELLAR IT DEPT. CMMS Telegram assistant (read-only mode).',
          'Answer concisely in plain text suitable for Telegram chat (no markdown tables).',
          'Ground every figure strictly in the live CMMS snapshot below.',
          '',
          JSON.stringify(compactContext),
        ].join('\n'),
      },
    });
    const answer = (result.text || '').trim() || 'Unable to generate a response right now.';
    await sendTelegramMessage(botToken, chatId, answer, message.message_id);
  } catch (err) {
    console.error('Telegram AI query failed:', err instanceof Error ? err.message : 'Unknown error');
    await sendTelegramMessage(
      botToken,
      chatId,
      'Sorry, I could not process that request right now. Try /status, /pm, or /alerts.',
      message.message_id
    );
  }

  return jsonResponse({ ok: true });
});
