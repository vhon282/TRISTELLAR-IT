import type { HelpdeskTicket } from '../types/cmms';
import {
  normalizeBranchLocation,
  normalizeHelpdeskCategory,
} from '../utils/helpdeskTickets';
import { GITHUB_PAGES_BASE_URL } from './voucherSubmissions';
import { getSupabaseClient } from './supabaseClient';

export interface StaffTicketSubmission {
  id: string;
  fullName: string;
  branchLocation: string;
  department: string;
  category: string;
  description: string;
  contactInfo: string;
  urgency: 'Normal' | 'Urgent';
  submittedAt: string;
}

const LOCAL_STAFF_TICKETS_KEY = 'tristellar_staff_ticket_submissions_v1';
const DISMISSED_STAFF_TICKETS_KEY = 'tristellar_dismissed_staff_tickets_v1';
const STAFF_TICKET_BC = 'tristellar-staff-ticket-submissions-bc';

export function readDismissedStaffTicketIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(DISMISSED_STAFF_TICKETS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markStaffTicketDismissed(submissionId: string): void {
  const cleanId = submissionId.trim();
  if (!cleanId) return;
  try {
    const existing = readDismissedStaffTicketIds();
    existing.add(cleanId);
    const trimmed = Array.from(existing).slice(-500);
    window.localStorage.setItem(DISMISSED_STAFF_TICKETS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

export async function dismissStaffTicketSubmission(submissionId: string): Promise<void> {
  const cleanId = submissionId.trim();
  if (!cleanId) return;
  markStaffTicketDismissed(cleanId);
  try {
    const remaining = readLocalStaffTicketSubmissions().filter((s) => s.id !== cleanId);
    window.localStorage.setItem(LOCAL_STAFF_TICKETS_KEY, JSON.stringify(remaining));
  } catch {
    // ignore storage errors
  }
  try {
    const supabase = getSupabaseClient();
    await supabase.from('staff_ticket_submissions').delete().eq('id', cleanId);
  } catch {
    // Dismissed ID set prevents re-insertion even if table delete fails or lacks permission
  }
}

export function buildStaffTicketFormUrl(): string {
  return `${GITHUB_PAGES_BASE_URL}ticket-submit.html`;
}

export function buildCurrentHostTicketFormUrl(): string {
  try {
    const base = `${window.location.origin}${import.meta.env.BASE_URL || '/'}`;
    return new URL('ticket-submit.html', base).toString();
  } catch {
    return buildStaffTicketFormUrl();
  }
}

export function isStaffTicketFormRoute(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const page = (params.get('page') || '').trim().toLowerCase();
    if (page === 'ticket-submit' || page === 'ticket') return true;
    if (params.has('ticket-submit') || params.has('ticketSubmit')) return true;

    const hash = window.location.hash.toLowerCase();
    if (hash.includes('ticket-submit')) return true;

    const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
    if (
      path.endsWith('/ticket-submit') ||
      path.endsWith('/ticket-submit.html')
    ) {
      return true;
    }
  } catch {
    // ignore URL errors
  }
  return false;
}

export function readLocalStaffTicketSubmissions(): StaffTicketSubmission[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STAFF_TICKETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StaffTicketSubmission[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalStaffTicketSubmission(sub: StaffTicketSubmission): void {
  try {
    const existing = readLocalStaffTicketSubmissions().filter((s) => s.id !== sub.id);
    window.localStorage.setItem(
      LOCAL_STAFF_TICKETS_KEY,
      JSON.stringify([sub, ...existing].slice(0, 200))
    );
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      const bc = new BroadcastChannel(STAFF_TICKET_BC);
      bc.postMessage(sub);
      bc.close();
    }
  } catch {
    // ignore storage errors
  }
}

function mapRowToStaffTicket(row: Record<string, unknown>): StaffTicketSubmission {
  return {
    id: String(row.id || `stf-${Date.now()}`),
    fullName: String(row.full_name || '').trim(),
    branchLocation: String(row.branch_location || 'CONCHU WAREHOUSE').trim(),
    department: String(row.department || 'OPERATION').trim(),
    category: String(row.category || '').trim(),
    description: String(row.description || '').trim(),
    contactInfo: String(row.contact_info || '').trim(),
    urgency: String(row.urgency || '').toUpperCase() === 'URGENT' ? 'Urgent' : 'Normal',
    submittedAt: row.submitted_at
      ? String(row.submitted_at)
      : new Date().toISOString(),
  };
}

export async function submitPublicStaffTicket(
  sub: StaffTicketSubmission
): Promise<{ remoteSaved: boolean }> {
  saveLocalStaffTicketSubmission(sub);

  const persistRemote = async (): Promise<boolean> => {
    try {
      const supabase = getSupabaseClient();
      const { error } = await supabase.from('staff_ticket_submissions').insert({
        id: sub.id,
        full_name: sub.fullName.trim(),
        branch_location: sub.branchLocation.trim(),
        department: sub.department.trim(),
        category: sub.category.trim(),
        description: sub.description.trim(),
        contact_info: sub.contactInfo.trim(),
        urgency: sub.urgency,
        submitted_at: sub.submittedAt,
      });
      return !error;
    } catch {
      return false;
    }
  };

  const timeoutPromise = new Promise<boolean>((resolve) => {
    window.setTimeout(() => resolve(false), 3500);
  });

  const remoteSaved = await Promise.race([persistRemote(), timeoutPromise]);
  return { remoteSaved };
}

export async function fetchRemoteStaffTicketSubmissions(): Promise<StaffTicketSubmission[]> {
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('staff_ticket_submissions')
      .select('*')
      .order('submitted_at', { ascending: false })
      .limit(200);
    if (error || !Array.isArray(data)) return [];
    return data
      .map((row) => mapRowToStaffTicket(row as Record<string, unknown>))
      .filter((s) => Boolean(s.fullName && s.description));
  } catch {
    return [];
  }
}

export function subscribeStaffTicketSubmissions(
  onInsert: (sub: StaffTicketSubmission) => void
): () => void {
  let disposed = false;
  let supabaseUnsub = () => undefined;

  try {
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel('tristellar-staff-ticket-submissions')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'staff_ticket_submissions' },
        (payload) => {
          if (disposed) return;
          const row = payload.new as Record<string, unknown> | null;
          if (!row || !row.full_name || !row.description) return;
          onInsert(mapRowToStaffTicket(row));
        }
      )
      .subscribe();
    supabaseUnsub = () => {
      void supabase.removeChannel(channel).catch(() => undefined);
    };
  } catch {
    // ignore realtime init failure
  }

  let bc: BroadcastChannel | null = null;
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      bc = new BroadcastChannel(STAFF_TICKET_BC);
      bc.onmessage = (event) => {
        if (disposed) return;
        const sub = event.data as StaffTicketSubmission | null;
        if (sub && sub.fullName && sub.description) {
          onInsert(sub);
        }
      };
    } catch {
      bc = null;
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (disposed || event.key !== LOCAL_STAFF_TICKETS_KEY) return;
    const latest = readLocalStaffTicketSubmissions()[0];
    if (latest && latest.fullName && latest.description) {
      onInsert(latest);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    disposed = true;
    supabaseUnsub();
    if (bc) bc.close();
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function formatLongDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function mergeStaffTicketSubmissionsIntoHelpdesk(
  existingTickets: HelpdeskTicket[],
  submissions: StaffTicketSubmission[]
): { tickets: HelpdeskTicket[]; addedCount: number } {
  if (submissions.length === 0) {
    return { tickets: existingTickets, addedCount: 0 };
  }

  const existingIds = new Set(existingTickets.map((t) => t.id));
  const dismissedIds = readDismissedStaffTicketIds();
  let maxNo = existingTickets.reduce(
    (max, t) => (t.ticketNo > max ? t.ticketNo : max),
    0
  );

  const chronological = [...submissions].sort(
    (a, b) =>
      new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()
  );

  const additions: HelpdeskTicket[] = [];
  for (const sub of chronological) {
    if (dismissedIds.has(sub.id)) continue;
    const ticketId = `stf-ticket-${sub.id}`;
    if (existingIds.has(ticketId)) continue;
    existingIds.add(ticketId);
    maxNo += 1;

    const dateStr = formatLongDate(sub.submittedAt);
    const branch = normalizeBranchLocation(sub.branchLocation) || 'CONCHU WAREHOUSE';
    const isHardware = /\b(printer|mouse|keyboard|monitor|ups|cctv|pc|laptop|cable|hardware|computer\/peripherals)\b/i.test(
      `${sub.category} ${sub.description}`
    );
    const classification = isHardware ? 'Hardware' : 'Software';
    const category = normalizeHelpdeskCategory(
      sub.category,
      sub.description,
      classification,
      ''
    );

    additions.push({
      id: ticketId,
      ticketNo: maxNo,
      date: dateStr,
      branchLocation: branch,
      department: sub.department || 'OPERATION',
      description: sub.description,
      notedBy: sub.fullName,
      dateStart: dateStr,
      dateFinish: '',
      attendedBy: '',
      detailsOfNarration: sub.contactInfo
        ? `${sub.description} (Contact/AnyDesk: ${sub.contactInfo})`
        : sub.description,
      solution: '',
      classification,
      category,
      natureOfWork: 'Provide Assistance',
      remarks:
        sub.urgency === 'Urgent'
          ? 'URGENT · Staff Ticket Portal'
          : 'Staff Ticket Portal',
      status: 'PENDING',
      cost: '',
    });
  }

  if (additions.length === 0) {
    return { tickets: existingTickets, addedCount: 0 };
  }

  return {
    tickets: [...additions.reverse(), ...existingTickets],
    addedCount: additions.length,
  };
}
