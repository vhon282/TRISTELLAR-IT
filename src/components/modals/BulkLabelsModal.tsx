import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Grid3X3, Loader2, Printer } from 'lucide-react';
import { Asset } from '../../types/cmms';
import { Modal } from '../ui/Modal';
import { buildBarcodeBars } from './AssetLabelModal';

type GridDensity = 6 | 8 | 12;

interface BulkLabelsModalProps {
  isOpen: boolean;
  assets: Asset[];
  onClose: () => void;
}

const DENSITY_OPTIONS: {
  value: GridDensity;
  label: string;
  colsClass: string;
  qrSizeClass: string;
}[] = [
  {
    value: 6,
    label: '6 / page (2×3)',
    colsClass: 'grid-cols-2 print:grid-cols-2',
    qrSizeClass: 'w-[92px] h-[92px]',
  },
  {
    value: 8,
    label: '8 / page (2×4)',
    colsClass: 'grid-cols-2 print:grid-cols-2',
    qrSizeClass: 'w-[78px] h-[78px]',
  },
  {
    value: 12,
    label: '12 / page (3×4)',
    colsClass: 'grid-cols-2 sm:grid-cols-3 print:grid-cols-3',
    qrSizeClass: 'w-[66px] h-[66px]',
  },
];

export const BulkLabelsModal: React.FC<BulkLabelsModalProps> = ({
  isOpen,
  assets,
  onClose,
}) => {
  const [density, setDensity] = useState<GridDensity>(8);
  const [showBarcode, setShowBarcode] = useState(true);
  const [showSerial, setShowSerial] = useState(true);
  const [showAssignee, setShowAssignee] = useState(true);
  const [qrUrls, setQrUrls] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);

  const selectedConfig = useMemo(
    () => DENSITY_OPTIONS.find((d) => d.value === density) || DENSITY_OPTIONS[1],
    [density]
  );

  useEffect(() => {
    if (!isOpen || assets.length === 0) return;
    let cancelled = false;
    setGenerating(true);

    Promise.all(
      assets.map(async (asset) => {
        const payload = JSON.stringify({
          code: asset.assetCode,
          name: asset.equipmentName,
          sn: asset.serialNumber,
          branch: asset.branchLocation,
          assigned: asset.assignedTo,
        });
        try {
          const url = await QRCode.toDataURL(payload, {
            width: 180,
            margin: 1,
            color: { dark: '#0f172a', light: '#ffffff' },
          });
          return [asset.id, url] as const;
        } catch {
          return [asset.id, ''] as const;
        }
      })
    )
      .then((entries) => {
        if (cancelled) return;
        const map: Record<string, string> = {};
        for (const [id, url] of entries) {
          if (url) map[id] = url;
        }
        setQrUrls(map);
      })
      .finally(() => {
        if (!cancelled) setGenerating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, assets]);

  const pageCount = Math.max(1, Math.ceil(assets.length / density));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Print QR & Barcode Label Sheet (${assets.length} ${assets.length === 1 ? 'Label' : 'Labels'})`}
      subtitle={`Previewing ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} at ${density} labels per sheet`}
      maxWidthClass="max-w-5xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            Close
          </button>
          <button
            type="button"
            disabled={generating || assets.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Printer className="w-3.5 h-3.5" />
            )}
            <span>Print Label Sheet</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300 mr-1">
              <Grid3X3 className="w-3.5 h-3.5 text-orange-600" />
              Grid Layout:
            </span>
            {DENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDensity(opt.value)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                  density === opt.value
                    ? 'bg-orange-600 border-orange-600 text-white'
                    : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-stone-700 dark:text-stone-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showBarcode}
                onChange={(e) => setShowBarcode(e.target.checked)}
                className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
              />
              Barcode
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showSerial}
                onChange={(e) => setShowSerial(e.target.checked)}
                className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
              />
              Serial No.
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showAssignee}
                onChange={(e) => setShowAssignee(e.target.checked)}
                className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
              />
              Assignee
            </label>
          </div>
        </div>

        {/* Printable Multi-Label Grid */}
        <div
          id="printable-bulk-labels-sheet"
          className="bg-white text-stone-900 rounded-xl border border-stone-200 p-3 max-h-[60vh] overflow-y-auto print:max-h-none print:overflow-visible print:border-0 print:p-0"
        >
          <div className={`grid ${selectedConfig.colsClass} gap-2.5 print:gap-2`}>
            {assets.map((asset) => {
              const qrSrc = qrUrls[asset.id];
              const bars = showBarcode ? buildBarcodeBars(asset.assetCode) : [];
              const totalW =
                bars.length > 0
                  ? Math.ceil(bars[bars.length - 1].x + bars[bars.length - 1].w + 4)
                  : 180;

              return (
                <div
                  key={asset.id}
                  className={`bulk-label-card bg-white text-stone-900 border border-stone-900 rounded-md flex flex-col justify-between ${
                    density === 12 ? 'p-2' : 'p-2.5'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 border-b border-stone-300 pb-1.5">
                    <div className="min-w-0">
                      <p className="text-[9px] font-bold uppercase tracking-wider text-stone-500 truncate">
                        TRISTELLAR IT · {asset.branchLocation}
                      </p>
                      <p
                        className={`font-bold text-stone-900 leading-tight truncate ${
                          density === 12 ? 'text-[10px]' : 'text-xs'
                        }`}
                      >
                        {asset.equipmentName}
                      </p>
                    </div>
                    <span
                      className={`font-mono font-bold text-stone-900 whitespace-nowrap shrink-0 ${
                        density === 12 ? 'text-[10px]' : 'text-xs'
                      }`}
                    >
                      {asset.assetCode}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-1.5">
                    <div
                      className={`shrink-0 border border-stone-200 rounded p-0.5 bg-white flex items-center justify-center ${selectedConfig.qrSizeClass}`}
                    >
                      {qrSrc ? (
                        <img
                          src={qrSrc}
                          alt={`QR ${asset.assetCode}`}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="text-[8px] font-mono text-stone-400">QR</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-[9px] text-stone-600 truncate">
                        {asset.brand} {asset.model}
                      </p>
                      {showSerial && (
                        <p className="text-[9px] font-mono text-stone-800 truncate">
                          SN: {asset.serialNumber || 'N/A'}
                        </p>
                      )}
                      {showAssignee && (
                        <p className="text-[9px] text-stone-700 truncate">
                          {asset.assignedTo || 'Unassigned'}
                        </p>
                      )}
                      <p className="text-[9px] text-stone-500 truncate">
                        {asset.category}
                      </p>
                    </div>
                  </div>

                  {showBarcode && (
                    <div className="pt-1.5 mt-1 border-t border-stone-200">
                      <svg
                        viewBox={`0 0 ${totalW} 28`}
                        className="w-full h-5"
                        role="img"
                        aria-label={`Barcode ${asset.assetCode}`}
                      >
                        <rect x="0" y="0" width={totalW} height="28" fill="#ffffff" />
                        {bars.map((bar, idx) => (
                          <rect
                            key={idx}
                            x={bar.x}
                            y={1}
                            width={bar.w}
                            height={22}
                            fill="#0f172a"
                          />
                        ))}
                      </svg>
                      <p className="text-center font-mono text-[8px] tracking-widest text-stone-700 leading-none">
                        *{asset.assetCode}*
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
};
