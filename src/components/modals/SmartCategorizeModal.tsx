import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FolderSync,
  Search,
  Sparkles,
} from 'lucide-react';
import { AssetCategory } from '../../types/cmms';
import {
  ALL_ASSET_CATEGORIES,
  getCategoryBadgeClass,
  SmartCategoryPlan,
} from '../../utils/assetCategorizer';
import { Modal } from '../ui/Modal';

interface SmartCategorizeModalProps {
  open: boolean;
  onClose: () => void;
  plan: SmartCategoryPlan;
  onApplyMoves: (updates: Record<string, AssetCategory>) => void;
}

export const SmartCategorizeModal: React.FC<SmartCategorizeModalProps> = ({
  open,
  onClose,
  plan,
  onApplyMoves,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [targetFilter, setTargetFilter] = useState<AssetCategory | 'ALL'>('ALL');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      setSelectedIds(new Set(plan.moves.map((m) => m.assetId)));
      setTargetFilter('ALL');
      setQuery('');
    }
  }, [open, plan.moves]);

  const incomingCountByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of plan.moves) {
      counts[m.toCategory] = (counts[m.toCategory] || 0) + 1;
    }
    return counts;
  }, [plan.moves]);

  const filteredMoves = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plan.moves.filter((m) => {
      if (targetFilter !== 'ALL' && m.toCategory !== targetFilter) return false;
      if (!q) return true;
      return (
        m.assetCode.toLowerCase().includes(q) ||
        m.equipmentName.toLowerCase().includes(q) ||
        m.brand.toLowerCase().includes(q) ||
        m.model.toLowerCase().includes(q) ||
        m.fromCategory.toLowerCase().includes(q) ||
        m.toCategory.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q)
      );
    });
  }, [plan.moves, targetFilter, query]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectFiltered = () => {
    const allFilteredSelected =
      filteredMoves.length > 0 &&
      filteredMoves.every((m) => selectedIds.has(m.assetId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredMoves.forEach((m) => next.delete(m.assetId));
      } else {
        filteredMoves.forEach((m) => next.add(m.assetId));
      }
      return next;
    });
  };

  const handleApply = () => {
    const updates: Record<string, AssetCategory> = {};
    for (const m of plan.moves) {
      if (selectedIds.has(m.assetId)) {
        updates[m.assetId] = m.toCategory;
      }
    }
    if (Object.keys(updates).length > 0) {
      onApplyMoves(updates);
    }
    onClose();
  };

  const activeCategoryCount = useMemo(
    () => ALL_ASSET_CATEGORIES.filter((c) => (plan.byCategory[c] || 0) > 0).length,
    [plan.byCategory]
  );

  const selectedCount = selectedIds.size;
  const allFilteredSelected =
    filteredMoves.length > 0 &&
    filteredMoves.every((m) => selectedIds.has(m.assetId));

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Smart Organize Asset Categories"
      subtitle="Review suggested category moves based on each asset's name, brand, model, and specifications."
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Summary strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950/60 px-3.5 py-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Total Assets Scanned
            </p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
              {plan.totalAssets}
            </p>
          </div>
          <div className="rounded-xl border border-orange-200 dark:border-orange-900/50 bg-orange-50/70 dark:bg-orange-950/25 px-3.5 py-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-orange-700 dark:text-orange-300">
              Suggested Moves
            </p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-orange-700 dark:text-orange-300">
              {plan.changedCount}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/25 px-3.5 py-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              Active Categories
            </p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
              {activeCategoryCount} / {ALL_ASSET_CATEGORIES.length}
            </p>
          </div>
        </div>

        {/* Target category breakdown pills */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Projected Category Breakdown (click to filter moves)
            </span>
            {targetFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setTargetFilter('ALL')}
                className="text-[11px] font-medium text-orange-600 dark:text-orange-400 hover:underline"
              >
                Show all moves
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_ASSET_CATEGORIES.map((cat) => {
              const total = plan.byCategory[cat] || 0;
              const incoming = incomingCountByCategory[cat] || 0;
              const isSelected = targetFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() =>
                    setTargetFilter((prev) => (prev === cat ? 'ALL' : cat))
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-all ${
                    isSelected
                      ? 'ring-2 ring-orange-500/60 border-orange-400 ' +
                        getCategoryBadgeClass(cat)
                      : getCategoryBadgeClass(cat) + ' opacity-90 hover:opacity-100'
                  }`}
                >
                  <span>{cat}</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {total}
                  </span>
                  {incoming > 0 && (
                    <span className="font-mono tabular-nums text-[10px] opacity-80">
                      (+{incoming})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {plan.changedCount === 0 ? (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 px-5 py-8 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              All assets are already cleanly organized!
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
              Every asset in your registry currently matches the best-fitting category across all {ALL_ASSET_CATEGORIES.length} categories.
            </p>
          </div>
        ) : (
          <>
            {/* Search & select controls */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search moves by code, name, model, or category..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                />
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleSelectFiltered}
                  className="text-xs font-medium text-stone-700 dark:text-stone-300 hover:text-orange-600 dark:hover:text-orange-400"
                >
                  {allFilteredSelected
                    ? `Deselect visible (${filteredMoves.length})`
                    : `Select visible (${filteredMoves.length})`}
                </button>
                <span className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  {selectedCount} selected
                </span>
              </div>
            </div>

            {/* Moves table */}
            <div className="rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden">
              <div className="max-h-72 overflow-y-auto overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-stone-50 dark:bg-stone-800 border-b border-stone-200 dark:border-stone-700 text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    <tr>
                      <th className="w-9 px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectFiltered}
                          aria-label="Toggle all visible category moves"
                          className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
                        />
                      </th>
                      <th className="px-3 py-2">Asset</th>
                      <th className="px-3 py-2">Current</th>
                      <th className="w-6 px-1 py-2"></th>
                      <th className="px-3 py-2">New Category</th>
                      <th className="px-3 py-2 hidden md:table-cell">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800 bg-white dark:bg-stone-900">
                    {filteredMoves.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-8 text-center text-xs text-stone-500 dark:text-stone-400"
                        >
                          No suggested moves match your current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredMoves.map((move) => {
                        const checked = selectedIds.has(move.assetId);
                        return (
                          <tr
                            key={move.assetId}
                            onClick={() => toggleId(move.assetId)}
                            className={`cursor-pointer transition-colors ${
                              checked
                                ? 'hover:bg-orange-50/40 dark:hover:bg-orange-950/15'
                                : 'opacity-55 hover:opacity-80'
                            }`}
                          >
                            <td
                              className="px-3 py-2 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleId(move.assetId)}
                                aria-label={`Move ${move.equipmentName}`}
                                className="rounded border-stone-300 text-orange-600 focus:ring-orange-500"
                              />
                            </td>
                            <td className="px-3 py-2 min-w-[180px]">
                              <div className="font-medium text-stone-900 dark:text-stone-100 leading-tight">
                                {move.equipmentName}
                              </div>
                              <div className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
                                {move.assetCode}
                                {move.brand || move.model
                                  ? ` · ${[move.brand, move.model]
                                      .filter(Boolean)
                                      .join(' ')}`
                                  : ''}
                              </div>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${getCategoryBadgeClass(
                                  move.fromCategory
                                )}`}
                              >
                                {move.fromCategory}
                              </span>
                            </td>
                            <td className="px-1 py-2 text-stone-400">
                              <ArrowRight className="w-3.5 h-3.5" />
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getCategoryBadgeClass(
                                  move.toCategory
                                )}`}
                              >
                                {move.toCategory}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-[11px] text-stone-500 dark:text-stone-400 hidden md:table-cell">
                              {move.reason}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200 dark:border-stone-800">
          <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
            <Sparkles className="w-3.5 h-3.5 text-orange-600 shrink-0" />
            <span>Only asset categories change — photos, serials, and custody logs stay intact.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors"
            >
              {plan.changedCount === 0 ? 'Close' : 'Cancel'}
            </button>
            {plan.changedCount > 0 && (
              <button
                type="button"
                onClick={handleApply}
                disabled={selectedCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
              >
                <FolderSync className="w-3.5 h-3.5" />
                <span>Apply {selectedCount} Move{selectedCount === 1 ? '' : 's'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
