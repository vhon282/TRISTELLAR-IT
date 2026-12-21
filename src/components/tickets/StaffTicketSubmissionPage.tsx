import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Headset,
  Loader2,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  OFFICIAL_BRANCH_LOCATIONS,
  OFFICIAL_HELPDESK_CATEGORIES,
} from '../../utils/helpdeskTickets';
import {
  StaffTicketSubmission,
  submitPublicStaffTicket,
} from '../../services/publicTicketSubmissions';

const DEPARTMENTS = [
  'OPERATION',
  'SALES & MARKETING',
  'FINANCE / ACCOUNTING',
  'HUMAN RESOURCE',
  'WAREHOUSE / LOGISTICS',
  'PROCUREMENT',
  'EXECUTIVE',
  'OTHER',
];

export const StaffTicketSubmissionPage: React.FC = () => {
  const [fullName, setFullName] = useState('');
  const [branchLocation, setBranchLocation] = useState<string>(OFFICIAL_BRANCH_LOCATIONS[0]);
  const [department, setDepartment] = useState('OPERATION');
  const [category, setCategory] = useState<string>('BIS/APPS');
  const [urgency, setUrgency] = useState<'Normal' | 'Urgent'>('Normal');
  const [contactInfo, setContactInfo] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<StaffTicketSubmission | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanName = fullName.trim();
    const cleanDesc = description.trim();
    if (cleanName.length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (cleanDesc.length < 4) {
      setErrorMsg('Please describe the IT issue or request.');
      return;
    }

    setSubmitting(true);
    const submission: StaffTicketSubmission = {
      id: `stf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      fullName: cleanName,
      branchLocation,
      department,
      category,
      description: cleanDesc,
      contactInfo: contactInfo.trim(),
      urgency,
      submittedAt: new Date().toISOString(),
    };

    try {
      await submitPublicStaffTicket(submission);
      setSubmittedTicket(submission);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmittedTicket(null);
    setDescription('');
    setUrgency('Normal');
    setErrorMsg(null);
  };

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col justify-between px-4 py-6 sm:py-10">
      <div className="w-full max-w-lg mx-auto my-auto space-y-5">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="inline-flex items-center justify-center rounded-xl bg-white px-3.5 py-2 border border-stone-200 dark:border-stone-800 shadow-xs">
            <img
              src={`${import.meta.env.BASE_URL}assets/aistudio/TTC.Logo.Tagline_MKT_Ver7824_3b47c9b8.png`}
              alt="TriStellar — Bigas ng Bayan"
              className="h-9 w-auto object-contain"
            />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
              <Headset className="w-3.5 h-3.5" />
              <span>TRISTELLAR IT Helpdesk Intake</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100 mt-1">
              Submit an IT Support Request
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-md">
              Report computer, printer, BIS/APPS, Kiosk, Dropbox, or network issues directly to the IT Helpdesk queue — no login required.
            </p>
          </div>
        </div>

        {submittedTicket ? (
          <div className="bg-white dark:bg-stone-900 border border-emerald-200 dark:border-emerald-900/60 rounded-2xl p-6 sm:p-8 text-center space-y-3 shadow-xs">
            <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-stone-900 dark:text-stone-100">
              Ticket Submitted to IT Helpdesk
            </h2>
            <p className="text-xs text-stone-600 dark:text-stone-300">
              Thank you, <strong>{submittedTicket.fullName}</strong>. Your request for{' '}
              <span className="font-semibold">{submittedTicket.branchLocation}</span> has been queued for IT support.
            </p>
            <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 text-left text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-stone-500">Reference ID:</span>
                <span className="font-mono font-bold text-stone-800 dark:text-stone-200">
                  {submittedTicket.id.toUpperCase()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Category:</span>
                <span className="font-medium text-stone-800 dark:text-stone-200">
                  {submittedTicket.category} · {submittedTicket.urgency}
                </span>
              </div>
              <p className="text-stone-600 dark:text-stone-400 pt-1 border-t border-stone-200 dark:border-stone-800">
                {submittedTicket.description}
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-orange-600 text-white hover:bg-orange-700 transition-colors"
            >
              <span>Submit Another Request</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs"
          >
            {errorMsg && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="ticket-requester"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  Your Full Name *
                </label>
                <input
                  id="ticket-requester"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Juan Dela Cruz"
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                />
              </div>

              <div>
                <label
                  htmlFor="ticket-branch"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  Branch / Location *
                </label>
                <select
                  id="ticket-branch"
                  value={branchLocation}
                  onChange={(e) => setBranchLocation(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                >
                  {OFFICIAL_BRANCH_LOCATIONS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                  <option value="CATTALEYA">CATTALEYA</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="ticket-dept"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  Department *
                </label>
                <select
                  id="ticket-dept"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ticket-cat"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  Issue Category *
                </label>
                <select
                  id="ticket-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                >
                  {OFFICIAL_HELPDESK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Priority
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-stone-100 dark:bg-stone-800">
                  <button
                    type="button"
                    onClick={() => setUrgency('Normal')}
                    className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                      urgency === 'Normal'
                        ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                        : 'text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    Normal
                  </button>
                  <button
                    type="button"
                    onClick={() => setUrgency('Urgent')}
                    className={`inline-flex items-center justify-center gap-1 py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                      urgency === 'Urgent'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>Urgent</span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="ticket-contact"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
                >
                  AnyDesk ID or Phone (Optional)
                </label>
                <input
                  id="ticket-contact"
                  type="text"
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  placeholder="e.g. 412 889 501 / 0917..."
                  className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="ticket-description"
                className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1"
              >
                Concern / Issue Details *
              </label>
              <textarea
                id="ticket-description"
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what happened, PC/printer name, or error message..."
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl text-sm font-semibold bg-orange-600 hover:bg-orange-700 text-white transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending to IT Helpdesk...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Submit Support Request</span>
                </>
              )}
            </button>
          </form>
        )}

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-stone-400">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>TRISTELLAR IT Department · Direct Staff Support Intake</span>
        </div>
      </div>
    </div>
  );
};
