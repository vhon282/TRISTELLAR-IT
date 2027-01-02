import React, { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Eraser, Printer, ShieldCheck } from 'lucide-react';
import { Asset } from '../../types/cmms';
import { BRANCHES } from '../../data/seedData';
import { Modal } from '../ui/Modal';

export interface BulkTransferPayload {
  toBranch: string;
  assignedTo?: string;
  department?: string;
  notes?: string;
  signatureDataUrl?: string;
}

interface BulkTransferModalProps {
  isOpen: boolean;
  assets: Asset[];
  operatorName: string;
  onClose: () => void;
  onConfirm: (payload: BulkTransferPayload) => void;
}

export const BulkTransferModal: React.FC<BulkTransferModalProps> = ({
  isOpen,
  assets,
  operatorName,
  onClose,
  onConfirm,
}) => {
  const [toBranch, setToBranch] = useState<string>(BRANCHES[0] || 'Main');
  const [assignedTo, setAssignedTo] = useState('');
  const [department, setDepartment] = useState('');
  const [notes, setNotes] = useState('');
  const [hasSignature, setHasSignature] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [printMode, setPrintMode] = useState(false);
  const [lastSignature, setLastSignature] = useState<string | undefined>(undefined);
  const [lastTimestamp, setLastTimestamp] = useState<string>('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const distinctBranches = new Set(assets.map((a) => a.branchLocation));
    const currentSingle = distinctBranches.size === 1 ? [...distinctBranches][0] : '';
    const defaultTarget =
      BRANCHES.find((b) => b !== currentSingle) || BRANCHES[0] || 'Main';
    setToBranch(defaultTarget);
    setAssignedTo('');
    setDepartment('');
    setNotes('');
    setHasSignature(false);
    setErrorMsg('');
    setPrintMode(false);
    setLastSignature(undefined);
    setLastTimestamp('');
  }, [isOpen, assets]);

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
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPointRef.current = getPointerPos(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const next = getPointerPos(e);
    const prev = lastPointRef.current || next;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    lastPointRef.current = next;
    if (!hasSignature) setHasSignature(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  const handleSubmit = (openPrintAfter: boolean) => {
    if (!toBranch.trim()) {
      setErrorMsg('Please select a destination branch.');
      return;
    }
    if (assets.length === 0) {
      setErrorMsg('No assets selected for transfer.');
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

    onConfirm({
      toBranch: toBranch.trim(),
      assignedTo: assignedTo.trim() || undefined,
      department: department.trim() || undefined,
      notes: notes.trim() || undefined,
      signatureDataUrl,
    });

    if (openPrintAfter) {
      setLastSignature(signatureDataUrl);
      setLastTimestamp(new Date().toISOString());
      setPrintMode(true);
    } else {
      onClose();
    }
  };

  const count = assets.length;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        printMode
          ? `Branch Transfer Slip (${count} ${count === 1 ? 'Asset' : 'Assets'})`
          : count === 1
            ? `Transfer Asset · ${assets[0].assetCode}`
            : `Transfer ${count} Assets to Branch`
      }
      subtitle={
        printMode
          ? 'Printable branch transfer receipt logged to each asset custody timeline'
          : 'Updates branch location and logs a transfer event inside each asset custody history.'
      }
      maxWidthClass="max-w-2xl"
    >
      {printMode ? (
        <div className="space-y-4">
          <div
            id="printable-label-area"
            className="rounded-xl border border-stone-200 bg-white text-stone-900 p-6 space-y-4"
          >
            <div className="flex items-start justify-between border-b border-stone-300 pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-600">
                  TRISTELLAR IT DEPARTMENT
                </p>
                <h3 className="text-lg font-bold tracking-tight mt-0.5">
                  Equipment Branch Transfer Slip
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Destination Branch:{' '}
                  <span className="font-semibold text-stone-900">{toBranch}</span>
                </p>
              </div>
              <div className="text-right font-mono text-xs">
                <p className="font-bold text-stone-900">{count} Items</p>
                <p className="text-stone-500">
                  {new Date(lastTimestamp || Date.now()).toLocaleString()}
                </p>
                <p className="text-[11px] text-stone-500">By: {operatorName}</p>
              </div>
            </div>

            {(assignedTo.trim() || department.trim() || notes.trim()) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-stone-50 rounded-lg p-3 border border-stone-200">
                {assignedTo.trim() && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-stone-500">
                      New Assignee
                    </p>
                    <p className="font-semibold text-stone-900 mt-0.5">{assignedTo.trim()}</p>
                  </div>
                )}
                {department.trim() && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-stone-500">
                      Department
                    </p>
                    <p className="font-medium text-stone-800 mt-0.5">{department.trim()}</p>
                  </div>
                )}
                {notes.trim() && (
                  <div className="sm:col-span-2">
                    <p className="text-[10px] font-semibold uppercase text-stone-500">
                      Transfer Notes
                    </p>
                    <p className="text-stone-800 mt-0.5 whitespace-pre-wrap">{notes.trim()}</p>
                  </div>
                )}
              </div>
            )}

            <table className="w-full text-xs border-collapse border border-stone-200">
              <thead>
                <tr className="bg-stone-100 text-left text-[10px] uppercase tracking-wider text-stone-600">
                  <th className="px-3 py-2 border-b border-stone-200">Asset Code</th>
                  <th className="px-3 py-2 border-b border-stone-200">Equipment</th>
                  <th className="px-3 py-2 border-b border-stone-200">Route</th>
                  <th className="px-3 py-2 border-b border-stone-200">Serial No.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {assets.map((asset) => (
                  <tr key={asset.id}>
                    <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                      {asset.assetCode}
                    </td>
                    <td className="px-3 py-2">{asset.equipmentName}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {asset.branchLocation} → <span className="font-semibold">{toBranch}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-stone-600">
                      {asset.serialNumber || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-6 pt-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Released By (IT)
                </p>
                <div className="h-14 border-b border-stone-400 flex items-end pb-1">
                  <span className="text-xs font-medium text-stone-800">{operatorName}</span>
                </div>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Received By / Sign-Off
                </p>
                <div className="h-14 border-b border-stone-400 flex items-end justify-center pb-1">
                  {lastSignature ? (
                    <img
                      src={lastSignature}
                      alt="Receiver signature"
                      className="max-h-12 object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-stone-400 italic">
                      Signature optional / pending
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              Done
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Transfer Slip</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {errorMsg && (
            <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Selected Assets Preview */}
          <div className="rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 max-h-32 overflow-y-auto divide-y divide-stone-200/70 dark:divide-stone-800">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono font-semibold text-stone-900 dark:text-stone-100 mr-2">
                    {asset.assetCode}
                  </span>
                  <span className="text-stone-600 dark:text-stone-300">{asset.equipmentName}</span>
                </div>
                <span className="font-mono text-[11px] text-stone-500 whitespace-nowrap shrink-0">
                  {asset.branchLocation} →{' '}
                  <span className="font-semibold text-orange-600 dark:text-orange-400">
                    {toBranch}
                  </span>
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="bulk-transfer-branch"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                Destination Branch *
              </label>
              <select
                id="bulk-transfer-branch"
                value={toBranch}
                onChange={(e) => {
                  setToBranch(e.target.value);
                  setErrorMsg('');
                }}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              >
                {BRANCHES.map((branch) => (
                  <option key={branch} value={branch}>
                    {branch}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="bulk-transfer-dept"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                Receiving Department (optional)
              </label>
              <input
                id="bulk-transfer-dept"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. Operations, Cashier, Admin"
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="bulk-transfer-assignee"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                New Assigned User (optional — leave blank to keep current assignee)
              </label>
              <input
                id="bulk-transfer-assignee"
                type="text"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                placeholder="Leave blank to preserve each asset's existing assignee"
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="bulk-transfer-notes"
                className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
              >
                Transfer Notes (optional)
              </label>
              <textarea
                id="bulk-transfer-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason for transfer, courier, or equipment condition upon release..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
              />
            </div>
          </div>

          {/* Optional Digital Signature Pad */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-stone-300">
                <ShieldCheck className="w-3.5 h-3.5 text-orange-600" />
                Digital Sign-Off (optional)
              </label>
              <button
                type="button"
                onClick={clearCanvas}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
              >
                <Eraser className="w-3 h-3" />
                Clear
              </button>
            </div>
            <div className="relative rounded-lg border border-dashed border-stone-300 dark:border-stone-700 bg-white overflow-hidden">
              <canvas
                ref={canvasRef}
                width={580}
                height={120}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="w-full h-[100px] touch-none cursor-crosshair block"
              />
              {!hasSignature && (
                <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-stone-400">
                  Draw receiving staff signature here (optional)
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-stone-200 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSubmit(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/70"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Transfer &amp; Print Slip</span>
            </button>
            <button
              type="button"
              onClick={() => handleSubmit(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>Confirm Transfer</span>
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};
