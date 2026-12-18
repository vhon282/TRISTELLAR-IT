import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Check, Printer, QrCode, Scissors, Wifi } from 'lucide-react';
import { WifiVoucher } from '../../types/cmms';
import { buildRuijieVoucherFormUrl } from '../../services/voucherSubmissions';
import { Modal } from '../ui/Modal';

interface VoucherPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  vouchers: WifiVoucher[];
  filteredVouchers: WifiVoucher[];
  initialVoucher?: WifiVoucher | null;
  defaultGroupFilter?: 'ALL' | 'Employee' | 'GUEST';
}

type PrintScope = 'single' | 'available' | 'filtered';
type GroupScope = 'ALL' | 'Employee' | 'GUEST';
type LayoutDensity = 'standard' | 'compact';

function isGuestVoucher(v: WifiVoucher): boolean {
  return (v.userGroup || '').trim().toUpperCase().includes('GUEST');
}

function buildVoucherQrTarget(v: WifiVoucher): string {
  const base = buildRuijieVoucherFormUrl();
  try {
    const url = new URL(base);
    url.searchParams.set('voucher', v.voucherCode);
    url.searchParams.set('group', isGuestVoucher(v) ? 'GUEST' : 'Employee');
    return url.toString();
  } catch {
    return `${base}&voucher=${encodeURIComponent(v.voucherCode)}`;
  }
}

export const VoucherPrintModal: React.FC<VoucherPrintModalProps> = ({
  isOpen,
  onClose,
  vouchers,
  filteredVouchers,
  initialVoucher = null,
  defaultGroupFilter = 'ALL',
}) => {
  const [scope, setScope] = useState<PrintScope>(
    initialVoucher ? 'single' : 'available'
  );
  const [groupFilter, setGroupFilter] = useState<GroupScope>(defaultGroupFilter);
  const [batchLimit, setBatchLimit] = useState<number>(20);
  const [layout, setLayout] = useState<LayoutDensity>('standard');
  const [includeQr, setIncludeQr] = useState<boolean>(true);
  const [wifiNote, setWifiNote] = useState<string>(
    'Connect to TRISTELLAR Wi-Fi and enter this voucher code on the login portal.'
  );
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(new Set());
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setDeselectedIds(new Set());
    if (initialVoucher) {
      setScope('single');
      setGroupFilter(isGuestVoucher(initialVoucher) ? 'GUEST' : 'Employee');
    } else {
      setScope('available');
      setGroupFilter(defaultGroupFilter);
    }
  }, [isOpen, initialVoucher, defaultGroupFilter]);

  const candidateVouchers = useMemo(() => {
    if (scope === 'single' && initialVoucher) {
      return [initialVoucher];
    }
    const basePool =
      scope === 'filtered'
        ? filteredVouchers
        : vouchers.filter((v) => v.status === 'Available');

    const groupMatched = basePool.filter((v) => {
      if (groupFilter === 'ALL') return true;
      const guest = isGuestVoucher(v);
      return groupFilter === 'GUEST' ? guest : !guest;
    });

    return batchLimit > 0 ? groupMatched.slice(0, batchLimit) : groupMatched;
  }, [scope, initialVoucher, filteredVouchers, vouchers, groupFilter, batchLimit]);

  const totalAvailablePoolCount = useMemo(() => {
    const basePool =
      scope === 'filtered'
        ? filteredVouchers
        : vouchers.filter((v) => v.status === 'Available');
    return basePool.filter((v) => {
      if (groupFilter === 'ALL') return true;
      const guest = isGuestVoucher(v);
      return groupFilter === 'GUEST' ? guest : !guest;
    }).length;
  }, [scope, filteredVouchers, vouchers, groupFilter]);

  const selectedVouchers = useMemo(
    () => candidateVouchers.filter((v) => !deselectedIds.has(v.id)),
    [candidateVouchers, deselectedIds]
  );

  useEffect(() => {
    if (!isOpen || !includeQr || selectedVouchers.length === 0) {
      return;
    }
    let cancelled = false;
    const missing = selectedVouchers.filter((v) => !qrMap[v.id]);
    if (missing.length === 0) return;

    Promise.all(
      missing.slice(0, 120).map(async (v) => {
        try {
          const url = await QRCode.toDataURL(buildVoucherQrTarget(v), {
            width: 160,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#0f172a', light: '#ffffff' },
          });
          return [v.id, url] as const;
        } catch {
          return [v.id, ''] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setQrMap((prev) => {
        const next = { ...prev };
        for (const [id, dataUrl] of entries) {
          if (dataUrl) next[id] = dataUrl;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, includeQr, selectedVouchers, qrMap]);

  const toggleVoucher = (id: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderSlipGrid = (forPrint: boolean) => {
    const gridCols =
      layout === 'compact'
        ? forPrint
          ? 'grid-cols-3 gap-2.5'
          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5'
        : forPrint
          ? 'grid-cols-2 gap-3'
          : 'grid-cols-1 sm:grid-cols-2 gap-3';

    return (
      <div className={`grid ${gridCols}`}>
        {selectedVouchers.map((v) => {
          const guest = isGuestVoucher(v);
          const validity = v.period || (guest ? '1Days' : 'Unlimited');
          const qrUrl = includeQr ? qrMap[v.id] : undefined;

          return (
            <div
              key={v.id}
              className={`voucher-slip-card bg-white text-stone-900 border-2 border-dashed border-stone-400 rounded-lg ${
                layout === 'compact' ? 'p-2.5' : 'p-3.5'
              } flex flex-col justify-between gap-2`}
            >
              <div className="flex items-start justify-between gap-2 border-b border-stone-200 pb-1.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-600">
                    <Wifi className="w-3 h-3 text-orange-600 shrink-0" />
                    <span className="truncate">TRISTELLAR CORP. WI-FI</span>
                  </div>
                  <p className="text-[10px] text-stone-500 font-mono">
                    {guest ? 'GUEST ACCESS' : 'EMPLOYEE ACCESS'} · {validity}
                  </p>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${
                    guest
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  }`}
                >
                  {guest ? 'GUEST' : 'EMP'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-stone-500">
                    Voucher Code
                  </p>
                  <p
                    className={`font-mono font-extrabold tracking-wider text-stone-950 select-all break-all ${
                      layout === 'compact' ? 'text-base' : 'text-xl'
                    }`}
                  >
                    {v.voucherCode}
                  </p>
                  {v.employeeName && (
                    <p className="text-[10px] font-medium text-stone-700 truncate mt-0.5">
                      Issued to: {v.employeeName}
                      {v.employeeNumber ? ` (${v.employeeNumber})` : ''}
                    </p>
                  )}
                  <p className="text-[10px] text-stone-500 mt-0.5">
                    Device: {v.deviceType || (guest ? 'Guest Device' : 'Company Laptop')}
                  </p>
                </div>
                {qrUrl && (
                  <div className="shrink-0 flex flex-col items-center border border-stone-200 rounded p-1 bg-white">
                    <img
                      src={qrUrl}
                      alt={`QR code for voucher ${v.voucherCode}`}
                      className={layout === 'compact' ? 'w-12 h-12' : 'w-16 h-16'}
                    />
                    <span className="text-[8px] font-mono text-stone-500 uppercase mt-0.5">
                      Check-In QR
                    </span>
                  </div>
                )}
              </div>

              {wifiNote.trim() && (
                <p className="text-[9px] leading-snug text-stone-500 border-t border-stone-200 pt-1.5">
                  {wifiNote.trim()}
                </p>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Print Wi-Fi Voucher Slips"
        subtitle="Format printable cut-out voucher slips with optional pre-filled registration QR codes."
        maxWidthClass="max-w-4xl"
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              Close
            </button>
            <button
              type="button"
              disabled={selectedVouchers.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>
                Print {selectedVouchers.length} Voucher
                {selectedVouchers.length === 1 ? '' : 's'}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {/* Controls */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-800">
            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                Voucher Source
              </label>
              <select
                value={scope}
                onChange={(e) => {
                  setDeselectedIds(new Set());
                  setScope(e.target.value as PrintScope);
                }}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100"
              >
                {initialVoucher && (
                  <option value="single">
                    Selected ({initialVoucher.voucherCode})
                  </option>
                )}
                <option value="available">Available (Unused) Pool</option>
                <option value="filtered">Current Filtered Table</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                User Group
              </label>
              <select
                value={groupFilter}
                disabled={scope === 'single'}
                onChange={(e) => {
                  setDeselectedIds(new Set());
                  setGroupFilter(e.target.value as GroupScope);
                }}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 disabled:opacity-50"
              >
                <option value="ALL">All Groups</option>
                <option value="Employee">Employee · Unlimited</option>
                <option value="GUEST">GUEST · 1Days</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                Batch Size ({totalAvailablePoolCount} total)
              </label>
              <select
                value={batchLimit}
                disabled={scope === 'single'}
                onChange={(e) => {
                  setDeselectedIds(new Set());
                  setBatchLimit(Number(e.target.value));
                }}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 disabled:opacity-50"
              >
                <option value={10}>First 10 vouchers</option>
                <option value={20}>First 20 vouchers</option>
                <option value={40}>First 40 vouchers</option>
                <option value={0}>All matching ({totalAvailablePoolCount})</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                Slip Layout
              </label>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-stone-200/70 dark:bg-stone-900 border border-stone-200 dark:border-stone-700">
                <button
                  type="button"
                  onClick={() => setLayout('standard')}
                  className={`flex-1 py-1 text-[11px] font-medium rounded-md transition-colors ${
                    layout === 'standard'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  2-Col Slip
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('compact')}
                  className={`flex-1 py-1 text-[11px] font-medium rounded-md transition-colors ${
                    layout === 'compact'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-xs'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  3-Col Batch
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1">
              <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                Slip Footer Instructions
              </label>
              <input
                type="text"
                value={wifiNote}
                onChange={(e) => setWifiNote(e.target.value)}
                placeholder="Optional SSID & instructions printed on each voucher slip"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100"
              />
            </div>

            <button
              type="button"
              onClick={() => setIncludeQr((v) => !v)}
              className={`sm:mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                includeQr
                  ? 'border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300'
                  : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-400'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{includeQr ? 'Check-In QR: On' : 'Check-In QR: Off'}</span>
            </button>
          </div>

          {/* Interactive toggle strip when printing multiple vouchers */}
          {candidateVouchers.length > 1 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
                <span className="inline-flex items-center gap-1">
                  <Scissors className="w-3 h-3" />
                  Click codes to include/exclude before printing ({selectedVouchers.length} of{' '}
                  {candidateVouchers.length} selected)
                </span>
                {deselectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setDeselectedIds(new Set())}
                    className="text-orange-600 dark:text-orange-400 hover:underline font-medium"
                  >
                    Select all {candidateVouchers.length}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-2 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/50">
                {candidateVouchers.map((v) => {
                  const selected = !deselectedIds.has(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => toggleVoucher(v.id)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono border transition-colors ${
                        selected
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white dark:bg-stone-900 text-stone-500 dark:text-stone-400 border-stone-200 dark:border-stone-700 line-through'
                      }`}
                    >
                      {selected && <Check className="w-2.5 h-2.5" />}
                      <span>{v.voucherCode}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Print Sheet Preview */}
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-100 dark:bg-stone-950 p-3 max-h-[380px] overflow-y-auto">
            {selectedVouchers.length === 0 ? (
              <div className="py-10 text-center text-xs text-stone-500 dark:text-stone-400">
                No vouchers match the selected scope. Try switching User Group or Voucher Source.
              </div>
            ) : (
              renderSlipGrid(false)
            )}
          </div>
        </div>
      </Modal>

      {/* Portal mount directly on body so multi-page prints never clip inside modal overflow */}
      {isOpen &&
        selectedVouchers.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="printable-voucher-sheet" className="hidden print:block">
            <div className="mb-3 pb-2 border-b border-stone-300 flex items-center justify-between text-xs text-stone-700">
              <span className="font-bold uppercase tracking-wider">
                TRISTELLAR IT DEPT. — WI-FI VOUCHER PRINT SHEET
              </span>
              <span className="font-mono">
                {selectedVouchers.length} voucher{selectedVouchers.length === 1 ? '' : 's'} ·{' '}
                {new Date().toLocaleDateString()}
              </span>
            </div>
            {renderSlipGrid(true)}
          </div>,
          document.body
        )}
    </>
  );
};
