import React, { useEffect, useState } from 'react';
import { Check, Layers } from 'lucide-react';
import {
  Asset,
  AssetCategory,
  AssetCondition,
  OperationalStatus,
} from '../../types/cmms';
import { CONDITIONS, OPERATIONAL_STATUSES } from '../../data/seedData';
import { ALL_ASSET_CATEGORIES } from '../../utils/assetCategorizer';
import { Modal } from '../ui/Modal';

export interface BulkEditPatch {
  category?: AssetCategory;
  condition?: AssetCondition;
  operationalStatus?: OperationalStatus;
  assignedTo?: string;
}

interface BulkEditAssetsModalProps {
  isOpen: boolean;
  assets: Asset[];
  onClose: () => void;
  onConfirm: (patch: BulkEditPatch) => void;
}

export const BulkEditAssetsModal: React.FC<BulkEditAssetsModalProps> = ({
  isOpen,
  assets,
  onClose,
  onConfirm,
}) => {
  const [applyCategory, setApplyCategory] = useState(false);
  const [category, setCategory] = useState<AssetCategory>('Computer');

  const [applyCondition, setApplyCondition] = useState(false);
  const [condition, setCondition] = useState<AssetCondition>('GOOD');

  const [applyStatus, setApplyStatus] = useState(false);
  const [operationalStatus, setOperationalStatus] =
    useState<OperationalStatus>('OPERATIONAL');

  const [applyAssignedTo, setApplyAssignedTo] = useState(false);
  const [assignedTo, setAssignedTo] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setApplyCategory(false);
    setApplyCondition(false);
    setApplyStatus(false);
    setApplyAssignedTo(false);
    setCategory(assets[0]?.category || 'Computer');
    setCondition(assets[0]?.condition || 'GOOD');
    setOperationalStatus(assets[0]?.operationalStatus || 'OPERATIONAL');
    setAssignedTo('');
  }, [isOpen, assets]);

  const anySelected =
    applyCategory || applyCondition || applyStatus || applyAssignedTo;

  const handleApply = () => {
    const patch: BulkEditPatch = {};
    if (applyCategory) patch.category = category;
    if (applyCondition) patch.condition = condition;
    if (applyStatus) patch.operationalStatus = operationalStatus;
    if (applyAssignedTo) patch.assignedTo = assignedTo.trim();
    if (Object.keys(patch).length === 0) return;
    onConfirm(patch);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Bulk Edit ${assets.length} ${assets.length === 1 ? 'Asset' : 'Assets'}`}
      subtitle="Check only the fields you want to update. Unchecked fields stay unchanged."
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!anySelected}
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Apply to {assets.length} Selected</span>
          </button>
        </>
      }
    >
      <div className="space-y-3.5">
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-300">
          <Layers className="w-3.5 h-3.5 text-orange-600 shrink-0" />
          <span className="truncate">
            Selected: {assets.slice(0, 4).map((a) => a.assetCode).join(', ')}
            {assets.length > 4 ? ` +${assets.length - 4} more` : ''}
          </span>
        </div>

        {/* Category */}
        <div className="rounded-lg border border-stone-200 dark:border-stone-800 p-3 space-y-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-900 dark:text-stone-100 cursor-pointer">
            <input
              type="checkbox"
              checked={applyCategory}
              onChange={(e) => setApplyCategory(e.target.checked)}
              className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
            />
            Update Category
          </label>
          <select
            value={category}
            disabled={!applyCategory}
            onChange={(e) => setCategory(e.target.value as AssetCategory)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          >
            {ALL_ASSET_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {/* Condition */}
        <div className="rounded-lg border border-stone-200 dark:border-stone-800 p-3 space-y-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-900 dark:text-stone-100 cursor-pointer">
            <input
              type="checkbox"
              checked={applyCondition}
              onChange={(e) => setApplyCondition(e.target.checked)}
              className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
            />
            Update Condition
          </label>
          <select
            value={condition}
            disabled={!applyCondition}
            onChange={(e) => setCondition(e.target.value as AssetCondition)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          >
            {CONDITIONS.map((cond) => (
              <option key={cond} value={cond}>
                {cond}
              </option>
            ))}
          </select>
        </div>

        {/* Operational Status */}
        <div className="rounded-lg border border-stone-200 dark:border-stone-800 p-3 space-y-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-900 dark:text-stone-100 cursor-pointer">
            <input
              type="checkbox"
              checked={applyStatus}
              onChange={(e) => setApplyStatus(e.target.checked)}
              className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
            />
            Update Operational Status
          </label>
          <select
            value={operationalStatus}
            disabled={!applyStatus}
            onChange={(e) =>
              setOperationalStatus(e.target.value as OperationalStatus)
            }
            className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          >
            {OPERATIONAL_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {/* Assigned To */}
        <div className="rounded-lg border border-stone-200 dark:border-stone-800 p-3 space-y-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-900 dark:text-stone-100 cursor-pointer">
            <input
              type="checkbox"
              checked={applyAssignedTo}
              onChange={(e) => setApplyAssignedTo(e.target.checked)}
              className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
            />
            Update Assigned User
          </label>
          <input
            type="text"
            value={assignedTo}
            disabled={!applyAssignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
            placeholder="Name (or leave blank to mark Unassigned)"
            className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          />
        </div>
      </div>
    </Modal>
  );
};
