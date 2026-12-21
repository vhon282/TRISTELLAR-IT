import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Check, CheckCircle2, Copy, Maximize2, Printer, QrCode, RotateCcw, Save, Scissors, Wifi, X } from 'lucide-react';
import { VoucherDeviceType, WifiVoucher } from '../../types/cmms';
import { Modal } from '../ui/Modal';

interface VoucherPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  vouchers: WifiVoucher[];
  filteredVouchers: WifiVoucher[];
  initialVoucher?: WifiVoucher | null;
  defaultGroupFilter?: 'ALL' | 'Employee' | 'GUEST';
  onSaveVoucher?: (entry: WifiVoucher) => void;
}

type PrintScope = 'single' | 'available' | 'filtered';
type GroupScope = 'ALL' | 'Employee' | 'GUEST';
type LayoutDensity = 'standard' | 'compact';

const EMPLOYEE_WIFI_SSID = 'TTC EMPLOYEES';
const EMPLOYEE_WIFI_PASSWORD = '3Stellar';
const GUEST_WIFI_SSID = 'GUEST';

function escapeWifiQrField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

function buildEmployeeWifiQrPayload(): string {
  return `WIFI:T:WPA;S:${escapeWifiQrField(EMPLOYEE_WIFI_SSID)};P:${escapeWifiQrField(EMPLOYEE_WIFI_PASSWORD)};;`;
}

function buildGuestWifiQrPayload(): string {
  return `WIFI:T:nopass;S:${escapeWifiQrField(GUEST_WIFI_SSID)};;`;
}

function isGuestVoucher(v: WifiVoucher): boolean {
  return (v.userGroup || '').trim().toUpperCase().includes('GUEST');
}

function buildVoucherQrTarget(v: WifiVoucher): string {
  return isGuestVoucher(v)
    ? buildGuestWifiQrPayload()
    : buildEmployeeWifiQrPayload();
}

export const VoucherPrintModal: React.FC<VoucherPrintModalProps> = ({
  isOpen,
  onClose,
  vouchers,
  filteredVouchers,
  initialVoucher = null,
  defaultGroupFilter = 'ALL',
  onSaveVoucher,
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
  const [enlargedVoucherId, setEnlargedVoucherId] = useState<string | null>(null);
  const [enlargedQrUrl, setEnlargedQrUrl] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>('');
  const [draftEmpNo, setDraftEmpNo] = useState<string>('');
  const [draftDeviceType, setDraftDeviceType] = useState<VoucherDeviceType>('Company Laptop');
  const [draftAlias, setDraftAlias] = useState<string>('');
  const [detailsSaved, setDetailsSaved] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      setEnlargedVoucherId(null);
      setCopiedCode(false);
      return;
    }
    setDeselectedIds(new Set());
    setEnlargedVoucherId(null);
    if (initialVoucher) {
      setScope('single');
      setGroupFilter(isGuestVoucher(initialVoucher) ? 'GUEST' : 'Employee');
    } else {
      setScope('available');
      setGroupFilter(defaultGroupFilter);
    }
  }, [isOpen, initialVoucher, defaultGroupFilter]);

  const enlargedVoucher = useMemo(
    () =>
      enlargedVoucherId
        ? vouchers.find((v) => v.id === enlargedVoucherId) ||
          (initialVoucher?.id === enlargedVoucherId ? initialVoucher : null)
        : null,
    [enlargedVoucherId, vouchers, initialVoucher]
  );

  useEffect(() => {
    if (!enlargedVoucher || !includeQr) {
      setEnlargedQrUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(buildVoucherQrTarget(enlargedVoucher), {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setEnlargedQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setEnlargedQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [enlargedVoucher, includeQr]);

  useEffect(() => {
    if (!enlargedVoucherId) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setEnlargedVoucherId(null);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [enlargedVoucherId]);

  useEffect(() => {
    if (!enlargedVoucher) {
      setDetailsSaved(false);
      return;
    }
    setDraftName(enlargedVoucher.employeeName || '');
    setDraftEmpNo(enlargedVoucher.employeeNumber || '');
    setDraftDeviceType(
      enlargedVoucher.deviceType ||
        (isGuestVoucher(enlargedVoucher) ? 'Guest Device' : 'Company Laptop')
    );
    setDraftAlias(enlargedVoucher.alias || '');
    setDetailsSaved(false);
  }, [enlargedVoucher?.id]);

  const handleSetVoucherStatus = (voucher: WifiVoucher, nextStatus: 'Used' | 'Available') => {
    if (!onSaveVoucher) return;
    const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    onSaveVoucher({
      ...voucher,
      employeeName: draftName.trim(),
      employeeNumber: draftEmpNo.trim(),
      deviceType: draftDeviceType,
      alias: draftAlias.trim() || undefined,
      status: nextStatus,
      portalStatus: nextStatus === 'Used' ? 'In use' : 'Not used',
      activatedAt: nextStatus === 'Used' ? voucher.activatedAt || stamp : undefined,
    });
    setDetailsSaved(true);
    window.setTimeout(() => setDetailsSaved(false), 1800);
  };

  const handleSaveDetails = (voucher: WifiVoucher) => {
    if (!onSaveVoucher) return;
    onSaveVoucher({
      ...voucher,
      employeeName: draftName.trim(),
      employeeNumber: draftEmpNo.trim(),
      deviceType: draftDeviceType,
      alias: draftAlias.trim() || undefined,
    });
    setDetailsSaved(true);
    window.setTimeout(() => setDetailsSaved(false), 1800);
  };

  const handleCopyCode = (code: string) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => undefined);
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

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

    const displayList = forPrint ? selectedVouchers : candidateVouchers;

    return (
      <div className={`grid ${gridCols}`}>
        {displayList.map((v) => {
          const guest = isGuestVoucher(v);
          const validity = v.period || (guest ? '1Days' : 'Unlimited');
          const qrUrl = includeQr ? qrMap[v.id] : undefined;
          const isSelected = !deselectedIds.has(v.id);

          const cardContent = (
            <>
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
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${
                      guest
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    }`}
                  >
                    {guest ? 'GUEST' : 'EMP'}
                  </span>
                  {!forPrint && (
                    <span
                      role="checkbox"
                      aria-checked={isSelected}
                      tabIndex={0}
                      title={isSelected ? 'Exclude from print' : 'Include in print'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleVoucher(v.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleVoucher(v.id);
                        }
                      }}
                      className={`inline-flex items-center justify-center w-4 h-4 rounded border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-orange-600 border-orange-600 text-white'
                          : 'bg-white border-stone-300 text-transparent hover:border-orange-400'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-semibold uppercase tracking-wider text-stone-500">
                    Voucher Code
                  </p>
                  <p
                    className={`font-mono font-extrabold tracking-wider text-stone-950 break-all ${
                      forPrint ? 'select-all' : ''
                    } ${layout === 'compact' ? 'text-base' : 'text-xl'} ${
                      !forPrint && !isSelected ? 'line-through decoration-stone-400' : ''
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
                  <p className="text-[9px] font-mono text-stone-600 mt-0.5">
                    {guest
                      ? `SSID: ${GUEST_WIFI_SSID} · Open (No password)`
                      : `SSID: ${EMPLOYEE_WIFI_SSID}`}
                  </p>
                </div>
                {qrUrl && (
                  <div className="shrink-0 flex flex-col items-center border border-stone-200 rounded p-1 bg-white">
                    <img
                      src={qrUrl}
                      alt={
                        guest
                          ? `Wi-Fi connect QR code for open ${GUEST_WIFI_SSID} network`
                          : `Wi-Fi connect QR code for ${EMPLOYEE_WIFI_SSID}`
                      }
                      className={layout === 'compact' ? 'w-12 h-12' : 'w-16 h-16'}
                    />
                    <span className="text-[8px] font-mono text-stone-500 uppercase mt-0.5">
                      Wi-Fi QR
                    </span>
                  </div>
                )}
              </div>

              {wifiNote.trim() && (
                <p className="text-[9px] leading-snug text-stone-500 border-t border-stone-200 pt-1.5">
                  {wifiNote.trim()}
                </p>
              )}

              {!forPrint && (
                <div className="flex items-center justify-between text-[9px] font-medium pt-0.5">
                  <span className={isSelected ? 'text-orange-700' : 'text-stone-500'}>
                    {v.status === 'Used'
                      ? 'In use'
                      : isSelected
                      ? 'Included in print'
                      : 'Excluded from print'}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-stone-500">
                    <Maximize2 className="w-2.5 h-2.5" />
                    Click to enlarge
                  </span>
                </div>
              )}
            </>
          );

          if (forPrint) {
            return (
              <div
                key={v.id}
                className={`voucher-slip-card bg-white text-stone-900 border-2 border-dashed border-stone-400 rounded-lg ${
                  layout === 'compact' ? 'p-2.5' : 'p-3.5'
                } flex flex-col justify-between gap-2`}
              >
                {cardContent}
              </div>
            );
          }

          return (
            <button
              key={v.id}
              type="button"
              onClick={() => {
                setCopiedCode(false);
                setEnlargedVoucherId(v.id);
              }}
              title={`Click to enlarge voucher ${v.voucherCode}`}
              className={`voucher-slip-card text-left w-full bg-white text-stone-900 border-2 border-dashed rounded-lg ${
                layout === 'compact' ? 'p-2.5' : 'p-3.5'
              } flex flex-col justify-between gap-2 cursor-pointer transition-all focus:outline-none focus:ring-2 focus:ring-orange-500 ${
                isSelected
                  ? 'border-orange-500 ring-1 ring-orange-200 shadow-xs hover:border-orange-600'
                  : 'border-stone-300 opacity-45 hover:opacity-75 grayscale'
              }`}
            >
              {cardContent}
            </button>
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
              <span>{includeQr ? 'QR Codes: On' : 'QR Codes: Off'}</span>
            </button>
          </div>

          {/* Interactive toggle strip when printing multiple vouchers */}
          {candidateVouchers.length > 1 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                <span className="inline-flex items-center gap-1">
                  <Scissors className="w-3 h-3" />
                  Click a slip to enlarge &amp; mark for use, or click codes below to toggle print ({selectedVouchers.length} of{' '}
                  {candidateVouchers.length} selected)
                </span>
                <div className="flex items-center gap-3">
                  {selectedVouchers.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDeselectedIds(new Set(candidateVouchers.map((v) => v.id)))
                      }
                      className="text-stone-600 dark:text-stone-300 hover:underline font-medium"
                    >
                      Clear all
                    </button>
                  )}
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
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-100 dark:bg-stone-950 p-3 max-h-[380px] overflow-y-auto space-y-2.5">
            {candidateVouchers.length === 0 ? (
              <div className="py-10 text-center text-xs text-stone-500 dark:text-stone-400">
                No vouchers match the selected scope. Try switching User Group or Voucher Source.
              </div>
            ) : (
              <>
                {selectedVouchers.length === 0 && (
                  <div className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200">
                    No vouchers selected for printing. Click any slip below to include it.
                  </div>
                )}
                {renderSlipGrid(false)}
              </>
            )}
          </div>
        </div>
      </Modal>

      {/* Enlarged Single-Voucher Preview Overlay */}
      {isOpen &&
        enlargedVoucher &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] print:hidden flex items-center justify-center bg-stone-950/75 backdrop-blur-xs p-4"
            onClick={() => setEnlargedVoucherId(null)}
            role="dialog"
            aria-modal="true"
            aria-label={`Voucher ${enlargedVoucher.voucherCode}`}
          >
            <div
              className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-3 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/60">
                <div className="flex items-center gap-2">
                  <Wifi className="w-4 h-4 text-orange-600" />
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-stone-200">
                    Wi-Fi Voucher Slip
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                      enlargedVoucher.status === 'Used'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                    }`}
                  >
                    {enlargedVoucher.status === 'Used' ? 'In Use' : 'Available'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEnlargedVoucherId(null)}
                  className="p-1.5 rounded-lg text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-200/70 dark:hover:bg-stone-800 transition-colors"
                  aria-label="Close enlarged voucher"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
                <div className="rounded-xl border-2 border-dashed border-stone-400 dark:border-stone-600 bg-white text-stone-900 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2 border-b border-stone-200 pb-2.5">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-700">
                        <Wifi className="w-4 h-4 text-orange-600" />
                        <span>TRISTELLAR CORP. WI-FI</span>
                      </div>
                      <p className="text-xs text-stone-500 font-mono mt-0.5">
                        {isGuestVoucher(enlargedVoucher) ? 'GUEST ACCESS' : 'EMPLOYEE ACCESS'} ·{' '}
                        {enlargedVoucher.period ||
                          (isGuestVoucher(enlargedVoucher) ? '1Days' : 'Unlimited')}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                        isGuestVoucher(enlargedVoucher)
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      }`}
                    >
                      {isGuestVoucher(enlargedVoucher) ? 'GUEST' : 'EMP'}
                    </span>
                  </div>

                  <div className="text-center space-y-1 py-1">
                    <p className="text-[10px] font-semibold uppercase tracking-widest text-stone-500">
                      Voucher Code
                    </p>
                    <p className="font-mono font-extrabold text-4xl sm:text-5xl tracking-[0.16em] text-stone-950 select-all break-all">
                      {enlargedVoucher.voucherCode}
                    </p>
                  </div>

                  {includeQr && (enlargedQrUrl || qrMap[enlargedVoucher.id]) && (
                    <div className="flex flex-col items-center">
                      <div className="p-2.5 rounded-xl border border-stone-200 bg-white shadow-xs">
                        <img
                          src={enlargedQrUrl || qrMap[enlargedVoucher.id]}
                          alt={
                            isGuestVoucher(enlargedVoucher)
                              ? `Wi-Fi connect QR code for open ${GUEST_WIFI_SSID} network`
                              : `Wi-Fi connect QR code for ${EMPLOYEE_WIFI_SSID}`
                          }
                          className="w-44 h-44 sm:w-52 sm:h-52"
                        />
                      </div>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-stone-600 mt-1.5 text-center">
                        {isGuestVoucher(enlargedVoucher)
                          ? `Scan to Connect · ${GUEST_WIFI_SSID} (Open)`
                          : `Scan to Connect · ${EMPLOYEE_WIFI_SSID}`}
                      </span>
                    </div>
                  )}

                  <div className="text-xs text-stone-600 space-y-0.5 border-t border-stone-200 pt-2.5">
                    {!isGuestVoucher(enlargedVoucher) ? (
                      <p className="font-mono text-[11px] font-semibold text-stone-800">
                        SSID: {EMPLOYEE_WIFI_SSID} · Security: WPA2-PSK
                      </p>
                    ) : (
                      <p className="font-mono text-[11px] text-amber-800">
                        SSID: {GUEST_WIFI_SSID} · Open (no password) — connect and enter voucher code.
                      </p>
                    )}
                    {draftName.trim() && (
                      <p className="font-medium text-stone-800">
                        Issued to: {draftName.trim()}
                        {draftEmpNo.trim() ? ` (${draftEmpNo.trim()})` : ''}
                      </p>
                    )}
                    <p>
                      Device: {draftDeviceType}
                      {draftAlias.trim() ? ` · ${draftAlias.trim()}` : ''}
                    </p>
                    {enlargedVoucher.activatedAt && (
                      <p className="text-[11px] text-stone-500 font-mono">
                        Activated: {enlargedVoucher.activatedAt}
                      </p>
                    )}
                    {wifiNote.trim() && (
                      <p className="text-[11px] leading-snug text-stone-500 pt-1">
                        {wifiNote.trim()}
                      </p>
                    )}
                  </div>
                </div>

                {/* Recipient / Usage Input Data */}
                {onSaveVoucher && (
                  <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-300">
                        Recipient &amp; Usage Details
                      </p>
                      {detailsSaved && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          <Check className="w-3 h-3" />
                          Saved
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                          {isGuestVoucher(enlargedVoucher) ? 'Guest Name' : 'Employee Name'}
                        </label>
                        <input
                          type="text"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          placeholder={
                            isGuestVoucher(enlargedVoucher) ? 'e.g. Juan Dela Cruz' : 'e.g. Jeremy Carreon'
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                          Employee # / ID
                        </label>
                        <input
                          type="text"
                          value={draftEmpNo}
                          onChange={(e) => setDraftEmpNo(e.target.value)}
                          placeholder="Optional"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                          Device Type
                        </label>
                        <select
                          value={draftDeviceType}
                          onChange={(e) => setDraftDeviceType(e.target.value as VoucherDeviceType)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                        >
                          <option value="Company Laptop">Company Laptop</option>
                          <option value="Company Phone">Company Phone</option>
                          <option value="Personal Phone">Personal Phone</option>
                          <option value="Tablet">Tablet</option>
                          <option value="Guest Device">Guest Device</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                          Alias / Note
                        </label>
                        <input
                          type="text"
                          value={draftAlias}
                          onChange={(e) => setDraftAlias(e.target.value)}
                          placeholder="e.g. laptop, phone, visitor"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {onSaveVoucher &&
                      (enlargedVoucher.status === 'Used' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveDetails(enlargedVoucher)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>Save Details</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetVoucherStatus(enlargedVoucher, 'Available')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Set Available</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetVoucherStatus(enlargedVoucher, 'Used')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors shadow-xs"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Mark as Used (For Use)</span>
                        </button>
                      ))}

                    <button
                      type="button"
                      onClick={() => handleCopyCode(enlargedVoucher.voucherCode)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Code</span>
                        </>
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleVoucher(enlargedVoucher.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      !deselectedIds.has(enlargedVoucher.id)
                        ? 'border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/50'
                        : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {!deselectedIds.has(enlargedVoucher.id)
                        ? 'Included in Print'
                        : 'Include in Print'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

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
