import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Eraser,
  Package,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Asset, AssetBundle, CustodyEvent } from '../../types/cmms';
import { Modal } from '../ui/Modal';
import { generateUid } from '../../utils/csv';
import { getOverdueDays, getTodayIsoDate, isReturnOverdue } from '../../utils/itamHelpers';

export interface CheckoutSubmission {
  action: 'checkout' | 'checkin';
  assignedTo: string;
  department: string;
  expectedReturnDate: string;
  notes: string;
  signatureDataUrl?: string;
  event: CustodyEvent;
}

interface CheckoutHandoverModalProps {
  isOpen: boolean;
  onClose: () => void;
  asset?: Asset | null;
  bundle?: AssetBundle | null;
  operatorName: string;
  /** Opens directly in printable accountability form mode for viewing a past event or current checkout */
  initialPrintMode?: boolean;
  printEvent?: CustodyEvent | null;
  onSubmit: (submission: CheckoutSubmission) => void;
}

export const CheckoutHandoverModal: React.FC<CheckoutHandoverModalProps> = ({
  isOpen,
  onClose,
  asset = null,
  bundle = null,
  operatorName,
  initialPrintMode = false,
  printEvent = null,
  onSubmit,
}) => {
  const isBundle = Boolean(bundle);
  const currentStatus = isBundle
    ? bundle?.custodyStatus || 'available'
    : asset?.custodyStatus || 'available';
  const defaultAction: 'checkout' | 'checkin' =
    currentStatus === 'checked_out' ? 'checkin' : 'checkout';

  const [action, setAction] = useState<'checkout' | 'checkin'>(defaultAction);
  const [assignedTo, setAssignedTo] = useState('');
  const [department, setDepartment] = useState('');
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [notes, setNotes] = useState('');
  const [hasSignature, setHasSignature] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [viewMode, setViewMode] = useState<'form' | 'print'>(
    initialPrintMode ? 'print' : 'form'
  );
  const [activePrintData, setActivePrintData] = useState<{
    action: 'checkout' | 'checkin' | 'transfer';
    assignedTo: string;
    department: string;
    expectedReturnDate?: string;
    notes?: string;
    signatureDataUrl?: string;
    timestamp: string;
    operatorName: string;
    fromBranch?: string;
    toBranch?: string;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const nextAction =
      (isBundle ? bundle?.custodyStatus : asset?.custodyStatus) === 'checked_out'
        ? 'checkin'
        : 'checkout';
    setAction(nextAction);
    setAssignedTo(
      isBundle
        ? bundle?.assigneeName || ''
        : nextAction === 'checkin'
          ? asset?.checkedOutTo || asset?.assignedTo || ''
          : asset?.assignedTo || ''
    );
    setDepartment(
      isBundle
        ? bundle?.department || ''
        : asset?.checkedOutDepartment || ''
    );
    setExpectedReturnDate(
      nextAction === 'checkin'
        ? (isBundle ? bundle?.expectedReturnDate : asset?.expectedReturnDate) || ''
        : ''
    );
    setNotes('');
    setHasSignature(false);
    setErrorMsg('');
    setViewMode(initialPrintMode ? 'print' : 'form');

    if (printEvent) {
      setActivePrintData({
        action: printEvent.action,
        assignedTo: printEvent.assignedTo,
        department: printEvent.department,
        expectedReturnDate: printEvent.expectedReturnDate,
        notes: printEvent.notes,
        signatureDataUrl: printEvent.signatureDataUrl,
        timestamp: printEvent.timestamp,
        operatorName: printEvent.operatorName,
        fromBranch: printEvent.fromBranch,
        toBranch: printEvent.toBranch,
      });
    } else if (initialPrintMode) {
      setActivePrintData({
        action: nextAction === 'checkin' ? 'checkout' : 'checkin',
        assignedTo: isBundle
          ? bundle?.assigneeName || '—'
          : asset?.checkedOutTo || asset?.assignedTo || '—',
        department: isBundle
          ? bundle?.department || '—'
          : asset?.checkedOutDepartment || '—',
        expectedReturnDate: isBundle
          ? bundle?.expectedReturnDate
          : asset?.expectedReturnDate,
        notes: isBundle ? bundle?.checkoutNotes : asset?.checkoutNotes,
        signatureDataUrl: isBundle
          ? bundle?.checkoutSignature
          : asset?.checkoutSignature,
        timestamp:
          (isBundle ? bundle?.checkedOutAt : asset?.checkedOutAt) ||
          new Date().toISOString(),
        operatorName,
      });
    } else {
      setActivePrintData(null);
    }
  }, [isOpen, asset, bundle, isBundle, initialPrintMode, printEvent, operatorName]);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignature(false);
  };

  const getPointerPos = (
    e: React.PointerEvent<HTMLCanvasElement>
  ): { x: number; y: number } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPointRef.current = getPointerPos(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx || !lastPointRef.current) return;
    const pos = getPointerPos(e);
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    lastPointRef.current = pos;
    if (!hasSignature) setHasSignature(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  if (!asset && !bundle) return null;

  const targetCode = isBundle ? bundle!.bundleCode : asset!.assetCode;
  const targetTitle = isBundle ? bundle!.bundleName : asset!.equipmentName;
  const targetBranch = isBundle ? bundle!.branchLocation : asset!.branchLocation;
  const isCurrentlyOverdue = isBundle
    ? isReturnOverdue(bundle?.custodyStatus, bundle?.expectedReturnDate)
    : isReturnOverdue(asset?.custodyStatus, asset?.expectedReturnDate);
  const overdueDays = getOverdueDays(
    isBundle ? bundle?.expectedReturnDate : asset?.expectedReturnDate
  );

  const handleSubmit = (e: React.FormEvent, openPrintAfter = false) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanUser = assignedTo.trim();
    if (action === 'checkout' && !cleanUser) {
      setErrorMsg('Please enter the assigned user name.');
      return;
    }

    let signatureDataUrl: string | undefined;
    if (hasSignature && canvasRef.current) {
      try {
        signatureDataUrl = canvasRef.current.toDataURL('image/png');
      } catch {
        signatureDataUrl = undefined;
      }
    }

    const timestamp = new Date().toISOString();
    const event: CustodyEvent = {
      id: generateUid('cst'),
      action,
      assignedTo: cleanUser || (isBundle ? bundle!.assigneeName : asset!.checkedOutTo || 'Returned'),
      department: department.trim(),
      expectedReturnDate: action === 'checkout' ? expectedReturnDate.trim() || undefined : undefined,
      notes: notes.trim() || undefined,
      signatureDataUrl,
      operatorName: operatorName || 'IT Operator',
      timestamp,
      ...(isBundle ? { bundleCode: bundle!.bundleCode } : {}),
    };

    onSubmit({
      action,
      assignedTo: event.assignedTo,
      department: event.department,
      expectedReturnDate: event.expectedReturnDate || '',
      notes: event.notes || '',
      signatureDataUrl,
      event,
    });

    if (openPrintAfter) {
      setActivePrintData({
        action,
        assignedTo: event.assignedTo,
        department: event.department,
        expectedReturnDate: event.expectedReturnDate,
        notes: event.notes,
        signatureDataUrl,
        timestamp,
        operatorName: event.operatorName,
      });
      setViewMode('print');
    } else {
      onClose();
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const printItems = isBundle
    ? [
        ...(bundle!.registryAssets || []).map((r) => ({
          code: r.assetCode,
          name: r.equipmentName,
          serial: r.serialNumber || '—',
          qty: 1,
          detail: r.brandModel || r.category,
        })),
        ...(bundle!.accessories || []).map((acc) => ({
          code: 'ACC',
          name: acc.name,
          serial: acc.serialNumber || '—',
          qty: Math.max(1, Number(acc.quantity) || 1),
          detail: acc.brandModel || acc.category,
        })),
      ]
    : [
        {
          code: asset!.assetCode,
          name: asset!.equipmentName,
          serial: asset!.serialNumber || '—',
          qty: 1,
          detail: [asset!.brand, asset!.model, asset!.specification].filter(Boolean).join(' · ') || asset!.category,
        },
      ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        viewMode === 'print'
          ? `Accountability / Handover Form · ${targetCode}`
          : action === 'checkout'
            ? `Check Out ${isBundle ? 'Equipment Kit' : 'Asset'} · ${targetCode}`
            : `Check In ${isBundle ? 'Equipment Kit' : 'Asset'} · ${targetCode}`
      }
      subtitle={
        viewMode === 'print'
          ? 'Printable custody handover receipt with digital signature'
          : `${targetTitle} · Branch: ${targetBranch}`
      }
      maxWidthClass="max-w-2xl"
    >
      {viewMode === 'print' && activePrintData ? (
        <div className="space-y-4">
          <div
            id="handover-print-area"
            className="rounded-xl border border-stone-200 bg-white text-stone-900 p-6 space-y-5 print:border-0 print:p-0"
          >
            <div className="flex items-start justify-between border-b border-stone-300 pb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-600">
                  TRISTELLAR IT DEPARTMENT
                </p>
                <h2 className="text-lg font-bold tracking-tight mt-0.5">
                  Equipment Accountability &amp; Handover Form
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Transaction Type:{' '}
                  <span className="font-semibold uppercase text-stone-800">
                    {activePrintData.action === 'checkout'
                      ? 'Check-Out / Issuance'
                      : activePrintData.action === 'transfer'
                        ? `Branch Transfer${
                            activePrintData.fromBranch || activePrintData.toBranch
                              ? ` (${activePrintData.fromBranch || '—'} → ${activePrintData.toBranch || targetBranch})`
                              : ''
                          }`
                        : 'Check-In / Return'}
                  </span>
                </p>
              </div>
              <div className="text-right font-mono text-xs">
                <p className="font-bold text-stone-900">{targetCode}</p>
                <p className="text-stone-500">
                  {new Date(activePrintData.timestamp).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </p>
                <p className="text-[11px] text-stone-400">Branch: {targetBranch}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-stone-50 rounded-lg p-3.5 border border-stone-200">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Recipient / User
                </p>
                <p className="font-semibold text-stone-900 mt-0.5">
                  {activePrintData.assignedTo || '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Department
                </p>
                <p className="font-medium text-stone-800 mt-0.5">
                  {activePrintData.department || '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Expected Return
                </p>
                <p className="font-mono font-medium text-stone-800 mt-0.5">
                  {activePrintData.expectedReturnDate || 'Permanent / Open'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Issued / Logged By
                </p>
                <p className="font-medium text-stone-800 mt-0.5">
                  {activePrintData.operatorName}
                </p>
              </div>
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-2">
                {isBundle ? `Kit Contents (${printItems.length} entries)` : 'Equipment Details'}
              </p>
              <table className="w-full text-xs border-collapse border border-stone-200">
                <thead>
                  <tr className="bg-stone-100 text-left text-[10px] uppercase tracking-wider text-stone-600">
                    <th className="px-3 py-2 border-b border-stone-200">Code</th>
                    <th className="px-3 py-2 border-b border-stone-200">Item / Model</th>
                    <th className="px-3 py-2 border-b border-stone-200">Serial No.</th>
                    <th className="px-3 py-2 border-b border-stone-200 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {printItems.map((it, idx) => (
                    <tr key={`${it.code}-${idx}`}>
                      <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                        {it.code}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-stone-900">{it.name}</div>
                        <div className="text-[11px] text-stone-500">{it.detail}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-stone-700 whitespace-nowrap">
                        {it.serial}
                      </td>
                      <td className="px-3 py-2 font-mono text-right">{it.qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {activePrintData.notes && (
              <div className="text-xs border border-stone-200 rounded-lg p-3 bg-stone-50/70">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                  Handover Notes / Condition Remarks
                </p>
                <p className="text-stone-800 whitespace-pre-wrap">{activePrintData.notes}</p>
              </div>
            )}

            <p className="text-[11px] text-stone-500 leading-relaxed">
              I acknowledge receipt/return of the IT equipment listed above in good working
              condition (unless otherwise noted) and agree to comply with company IT asset
              care and accountability guidelines.
            </p>

            <div className="grid grid-cols-2 gap-6 pt-3">
              <div className="space-y-1.5">
                <div className="h-24 border-b border-stone-400 flex items-end justify-center pb-1">
                  {activePrintData.signatureDataUrl ? (
                    <img
                      src={activePrintData.signatureDataUrl}
                      alt="Recipient signature"
                      className="max-h-20 w-auto object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-stone-400 italic">No digital signature captured</span>
                  )}
                </div>
                <p className="text-xs font-semibold text-stone-900 text-center">
                  {activePrintData.assignedTo || 'Employee Signature'}
                </p>
                <p className="text-[10px] text-stone-500 text-center uppercase tracking-wider">
                  Recipient / Custodian Signature
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="h-24 border-b border-stone-400 flex items-end justify-center pb-2">
                  <span className="font-mono text-xs text-stone-500">
                    {new Date(activePrintData.timestamp).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs font-semibold text-stone-900 text-center">
                  {activePrintData.operatorName}
                </p>
                <p className="text-[10px] text-stone-500 text-center uppercase tracking-wider">
                  IT Department Representative
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200 dark:border-stone-800 print:hidden">
            <button
              type="button"
              onClick={() => setViewMode('form')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              Back to Form
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="w-3.5 h-3.5" />
                Close
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save PDF
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-4">
          {isCurrentlyOverdue && (
            <div className="flex items-center gap-2.5 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                <strong>Overdue return:</strong> Due back{' '}
                <span className="font-mono">{isBundle ? bundle?.expectedReturnDate : asset?.expectedReturnDate}</span>{' '}
                ({overdueDays} {overdueDays === 1 ? 'day' : 'days'} overdue).
              </span>
            </div>
          )}

          {isBundle && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 text-xs">
              <Package className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-stone-900 dark:text-stone-100">
                  1-Click Kit {action === 'checkout' ? 'Check-Out' : 'Check-In'}
                </p>
                <p className="text-stone-500 dark:text-stone-400">
                  Automatically updates this kit and{' '}
                  <strong className="text-stone-800 dark:text-stone-200">
                    {bundle!.registryAssets.length} linked registry asset(s)
                  </strong>
                  {bundle!.accessories.length > 0
                    ? ` plus ${bundle!.accessories.length} accessory line(s)`
                    : ''}{' '}
                  in a single transaction.
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 p-1 rounded-lg bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700">
            <button
              type="button"
              onClick={() => setAction('checkout')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                action === 'checkout'
                  ? 'bg-orange-600 text-white shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              Check Out / Handover
            </button>
            <button
              type="button"
              onClick={() => setAction('checkin')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                action === 'checkin'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              Check In / Return
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                {action === 'checkout' ? 'Assigned User Name *' : 'Returned By'}
              </label>
              <input
                type="text"
                required={action === 'checkout'}
                placeholder="e.g., Juan Dela Cruz"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Department
              </label>
              <input
                type="text"
                placeholder="e.g., Sales, Dispatch, Finance"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>

            {action === 'checkout' && (
              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Expected Return Date{' '}
                  <span className="text-stone-400 font-normal">(optional — leave blank if permanent)</span>
                </label>
                <input
                  type="date"
                  min={getTodayIsoDate()}
                  value={expectedReturnDate}
                  onChange={(e) => setExpectedReturnDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                />
              </div>
            )}

            <div className={action === 'checkout' ? '' : 'sm:col-span-2'}>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Notes / Condition Remarks
              </label>
              <input
                type="text"
                placeholder={
                  action === 'checkout'
                    ? 'e.g., Includes charger, bag, no scratches'
                    : 'e.g., Returned complete and working'
                }
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-stone-300">
                <ShieldCheck className="w-3.5 h-3.5 text-orange-600" />
                Digital Signature Pad{' '}
                <span className="text-stone-400 font-normal">(draw with mouse or touch)</span>
              </label>
              <button
                type="button"
                onClick={clearCanvas}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <Eraser className="w-3 h-3" />
                Clear
              </button>
            </div>
            <div className="relative rounded-lg border-2 border-dashed border-stone-300 dark:border-stone-700 bg-white overflow-hidden">
              <canvas
                ref={canvasRef}
                width={600}
                height={150}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-32 touch-none cursor-crosshair block"
              />
              {!hasSignature && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-stone-400 select-none">
                  Sign here to confirm handover
                </div>
              )}
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{errorMsg}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              Cancel
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={(e) => handleSubmit(e, true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/70 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Save &amp; Print Form
              </button>
              <button
                type="submit"
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg text-white transition-colors ${
                  action === 'checkout'
                    ? 'bg-orange-600 hover:bg-orange-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {action === 'checkout' ? (
                  <>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    Confirm Check Out
                  </>
                ) : (
                  <>
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    Confirm Check In
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
};
