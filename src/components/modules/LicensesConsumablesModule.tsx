import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Minus,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { ConsumableItem, SoftwareLicense } from '../../types/cmms';
import { BRANCHES } from '../../data/seedData';
import { Modal } from '../ui/Modal';
import { exportToCsv, generateUid } from '../../utils/csv';
import {
  countExpiringLicenses,
  countLowStockConsumables,
  getLicenseRenewalState,
  isConsumableLowStock,
  maskLicenseKey,
} from '../../utils/itamHelpers';

interface LicensesConsumablesModuleProps {
  licenses: SoftwareLicense[];
  consumables: ConsumableItem[];
  onSaveLicense: (item: SoftwareLicense) => void;
  onDeleteLicense: (id: string) => void;
  onSaveConsumable: (item: ConsumableItem) => void;
  onDeleteConsumable: (id: string) => void;
}

const CONSUMABLE_CATEGORIES = [
  'Cables & Adapters',
  'Toner & Ink',
  'Peripherals (Mice/Keyboards)',
  'Networking',
  'Storage & RAM',
  'Power & Batteries',
  'Other',
];

export const LicensesConsumablesModule: React.FC<LicensesConsumablesModuleProps> = ({
  licenses,
  consumables,
  onSaveLicense,
  onDeleteLicense,
  onSaveConsumable,
  onDeleteConsumable,
}) => {
  const [subTab, setSubTab] = useState<'licenses' | 'consumables'>('licenses');
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // License Modal State
  const [licenseModalOpen, setLicenseModalOpen] = useState(false);
  const [editingLicense, setEditingLicense] = useState<SoftwareLicense | null>(null);
  const [licForm, setLicForm] = useState({
    softwareName: '',
    vendor: '',
    licenseKey: '',
    totalSeats: 1,
    usedSeats: 0,
    assignedUsersText: '',
    renewalDate: '',
    cost: '',
    notes: '',
  });

  // Consumable Modal State
  const [consumableModalOpen, setConsumableModalOpen] = useState(false);
  const [editingConsumable, setEditingConsumable] = useState<ConsumableItem | null>(null);
  const [conForm, setConForm] = useState({
    name: '',
    category: 'Cables & Adapters',
    quantity: 0,
    minThreshold: 5,
    unit: 'pcs',
    branchLocation: 'Main',
    notes: '',
  });

  const licenseAlerts = useMemo(() => countExpiringLicenses(licenses), [licenses]);
  const lowStockCount = useMemo(() => countLowStockConsumables(consumables), [consumables]);

  const filteredLicenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return licenses;
    return licenses.filter(
      (l) =>
        l.softwareName.toLowerCase().includes(q) ||
        (l.vendor || '').toLowerCase().includes(q) ||
        l.assignedUsers.some((u) => u.toLowerCase().includes(q)) ||
        (l.notes || '').toLowerCase().includes(q)
    );
  }, [licenses, search]);

  const filteredConsumables = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return consumables;
    return consumables.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.branchLocation.toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q)
    );
  }, [consumables, search]);

  const openNewLicense = () => {
    setEditingLicense(null);
    setLicForm({
      softwareName: '',
      vendor: '',
      licenseKey: '',
      totalSeats: 1,
      usedSeats: 0,
      assignedUsersText: '',
      renewalDate: '',
      cost: '',
      notes: '',
    });
    setLicenseModalOpen(true);
  };

  const openEditLicense = (lic: SoftwareLicense) => {
    setEditingLicense(lic);
    setLicForm({
      softwareName: lic.softwareName,
      vendor: lic.vendor || '',
      licenseKey: lic.licenseKey,
      totalSeats: lic.totalSeats,
      usedSeats: lic.usedSeats,
      assignedUsersText: lic.assignedUsers.join(', '),
      renewalDate: lic.renewalDate,
      cost: lic.cost || '',
      notes: lic.notes || '',
    });
    setLicenseModalOpen(true);
  };

  const handleSaveLicenseForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!licForm.softwareName.trim()) return;
    const assignedUsers = licForm.assignedUsersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const totalSeats = Math.max(1, Number(licForm.totalSeats) || 1);
    const usedSeats = Math.max(
      0,
      licForm.usedSeats > 0 ? Number(licForm.usedSeats) : assignedUsers.length
    );

    onSaveLicense({
      id: editingLicense?.id || generateUid('lic'),
      softwareName: licForm.softwareName.trim(),
      vendor: licForm.vendor.trim() || undefined,
      licenseKey: licForm.licenseKey.trim(),
      totalSeats,
      usedSeats,
      assignedUsers,
      renewalDate: licForm.renewalDate,
      cost: licForm.cost.trim() || undefined,
      notes: licForm.notes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
    setLicenseModalOpen(false);
  };

  const openNewConsumable = () => {
    setEditingConsumable(null);
    setConForm({
      name: '',
      category: 'Cables & Adapters',
      quantity: 1,
      minThreshold: 5,
      unit: 'pcs',
      branchLocation: 'Main',
      notes: '',
    });
    setConsumableModalOpen(true);
  };

  const openEditConsumable = (item: ConsumableItem) => {
    setEditingConsumable(item);
    setConForm({
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      minThreshold: item.minThreshold,
      unit: item.unit,
      branchLocation: item.branchLocation,
      notes: item.notes || '',
    });
    setConsumableModalOpen(true);
  };

  const handleSaveConsumableForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!conForm.name.trim()) return;
    onSaveConsumable({
      id: editingConsumable?.id || generateUid('con'),
      name: conForm.name.trim(),
      category: conForm.category,
      quantity: Math.max(0, Number(conForm.quantity) || 0),
      minThreshold: Math.max(0, Number(conForm.minThreshold) || 0),
      unit: conForm.unit.trim() || 'pcs',
      branchLocation: conForm.branchLocation,
      notes: conForm.notes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
    setConsumableModalOpen(false);
  };

  const adjustConsumableQty = (item: ConsumableItem, delta: number) => {
    onSaveConsumable({
      ...item,
      quantity: Math.max(0, item.quantity + delta),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleCopyKey = async (id: string, key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard API may fail in insecure contexts
    }
  };

  const handleExport = () => {
    if (subTab === 'licenses') {
      exportToCsv(
        `tristellar-software-licenses-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          { key: 'softwareName', label: 'Software Name' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'totalSeats', label: 'Total Seats' },
          { key: 'usedSeats', label: 'Used Seats' },
          {
            key: 'assignedUsers',
            label: 'Assigned Users',
            format: (l) => l.assignedUsers.join('; '),
          },
          { key: 'renewalDate', label: 'Renewal Date' },
          { key: 'cost', label: 'Cost' },
          { key: 'notes', label: 'Notes' },
        ],
        filteredLicenses
      );
    } else {
      exportToCsv(
        `tristellar-consumables-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          { key: 'name', label: 'Item Name' },
          { key: 'category', label: 'Category' },
          { key: 'branchLocation', label: 'Branch' },
          { key: 'quantity', label: 'Quantity' },
          { key: 'minThreshold', label: 'Min Threshold' },
          { key: 'unit', label: 'Unit' },
          {
            key: 'lowStock',
            label: 'Low Stock',
            format: (c) => (isConsumableLowStock(c) ? 'YES' : 'NO'),
          },
          { key: 'notes', label: 'Notes' },
        ],
        filteredConsumables
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Software Licenses &amp; Consumables
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-0.5">
            Track license keys, seat utilization, renewal alerts (&lt;30 days), and low-stock IT supplies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={subTab === 'licenses' ? openNewLicense : openNewConsumable}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
          >
            <Plus className="w-3.5 h-3.5" />
            {subTab === 'licenses' ? 'Add License' : 'Add Consumable'}
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">Software Licenses</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {licenses.length}
          </p>
          <p className="text-[11px] font-mono text-stone-500 mt-0.5">
            {licenses.reduce((s, l) => s + l.usedSeats, 0)} /{' '}
            {licenses.reduce((s, l) => s + l.totalSeats, 0)} seats used
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">Renewal Alerts (&lt;30d)</p>
          <p
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              licenseAlerts.totalAlert > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {licenseAlerts.totalAlert}
          </p>
          <p className="text-[11px] font-mono text-stone-500 mt-0.5">
            {licenseAlerts.expired} expired · {licenseAlerts.expiringSoon} expiring
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">Consumable Items</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
            {consumables.length}
          </p>
          <p className="text-[11px] font-mono text-stone-500 mt-0.5">
            {consumables.reduce((s, c) => s + c.quantity, 0)} total units on hand
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 p-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">Low-Stock Warnings</p>
          <p
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              lowStockCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {lowStockCount}
          </p>
          <p className="text-[11px] font-mono text-stone-500 mt-0.5">
            at or below threshold
          </p>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-stone-100 dark:bg-stone-800 border border-stone-200/80 dark:border-stone-700">
          <button
            type="button"
            onClick={() => {
              setSubTab('licenses');
              setConfirmDeleteId(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'licenses'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Software Licenses ({licenses.length})</span>
            {licenseAlerts.totalAlert > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                {licenseAlerts.totalAlert}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('consumables');
              setConfirmDeleteId(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'consumables'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            <Boxes className="w-3.5 h-3.5" />
            <span>Consumables ({consumables.length})</span>
            {lowStockCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                {lowStockCount}
              </span>
            )}
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              subTab === 'licenses'
                ? 'Search software, vendor, user...'
                : 'Search cable, toner, branch...'
            }
            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100"
          />
        </div>
      </div>

      {/* Tables */}
      {subTab === 'licenses' ? (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
          {filteredLicenses.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <KeyRound className="w-8 h-8 text-stone-300 dark:text-stone-600 mx-auto" />
              <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                No software licenses recorded yet
              </p>
              <p className="text-xs text-stone-500 max-w-md mx-auto">
                Track Microsoft 365, Windows keys, antivirus, SAP, and cloud subscriptions with
                masked keys, seat counts, and automatic 30-day renewal alerts.
              </p>
              <button
                type="button"
                onClick={openNewLicense}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First License
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    <th className="px-4 py-3">Software</th>
                    <th className="px-4 py-3">License Key</th>
                    <th className="px-4 py-3 whitespace-nowrap">Seats Used</th>
                    <th className="px-4 py-3">Assigned Users</th>
                    <th className="px-4 py-3 whitespace-nowrap">Renewal Date</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-xs">
                  {filteredLicenses.map((lic) => {
                    const revealed = Boolean(revealedIds[lic.id]);
                    const renewal = getLicenseRenewalState(lic.renewalDate);
                    const pct = Math.min(100, Math.round((lic.usedSeats / Math.max(1, lic.totalSeats)) * 100));
                    return (
                      <tr key={lic.id} className="hover:bg-stone-50/70 dark:hover:bg-stone-800/40">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-stone-900 dark:text-stone-100">
                            {lic.softwareName}
                          </div>
                          <div className="text-[11px] text-stone-500">
                            {[lic.vendor, lic.cost].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] bg-stone-100 dark:bg-stone-800 px-2 py-1 rounded-md text-stone-800 dark:text-stone-200">
                            <span>{revealed ? lic.licenseKey || '—' : maskLicenseKey(lic.licenseKey)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedIds((prev) => ({ ...prev, [lic.id]: !prev[lic.id] }))
                              }
                              title={revealed ? 'Hide key' : 'Show key'}
                              className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                            >
                              {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                            {lic.licenseKey && (
                              <button
                                type="button"
                                onClick={() => handleCopyKey(lic.id, lic.licenseKey)}
                                title="Copy key"
                                className="text-stone-500 hover:text-orange-600"
                              >
                                {copiedId === lic.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap min-w-[130px]">
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                            <span className="font-semibold text-stone-900 dark:text-stone-100">
                              {lic.usedSeats} / {lic.totalSeats}
                            </span>
                            <span className="text-stone-400">{pct}%</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                lic.usedSeats > lic.totalSeats
                                  ? 'bg-rose-500'
                                  : pct >= 90
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3 max-w-[220px]">
                          {lic.assignedUsers.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {lic.assignedUsers.slice(0, 4).map((u, idx) => (
                                <span
                                  key={`${u}-${idx}`}
                                  className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-[10px] font-medium text-stone-700 dark:text-stone-300"
                                >
                                  {u}
                                </span>
                              ))}
                              {lic.assignedUsers.length > 4 && (
                                <span className="text-[10px] text-stone-400">
                                  +{lic.assignedUsers.length - 4} more
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-stone-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-[11px] text-stone-800 dark:text-stone-200">
                            {lic.renewalDate || 'Perpetual'}
                          </div>
                          {renewal.status === 'expired' && (
                            <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                              <AlertTriangle className="w-3 h-3" />
                              Expired ({Math.abs(renewal.daysUntil!)}d ago)
                            </span>
                          )}
                          {renewal.status === 'expiring' && (
                            <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="w-3 h-3" />
                              Due in {renewal.daysUntil}d
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditLicense(lic)}
                              className="p-1.5 rounded-md text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:hover:text-stone-100 dark:hover:bg-stone-800"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (confirmDeleteId === lic.id) {
                                  onDeleteLicense(lic.id);
                                  setConfirmDeleteId(null);
                                } else {
                                  setConfirmDeleteId(lic.id);
                                }
                              }}
                              className={`p-1.5 rounded-md transition-colors ${
                                confirmDeleteId === lic.id
                                  ? 'bg-rose-600 text-white'
                                  : 'text-stone-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
          {filteredConsumables.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Boxes className="w-8 h-8 text-stone-300 dark:text-stone-600 mx-auto" />
              <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                No consumables tracked yet
              </p>
              <p className="text-xs text-stone-500 max-w-md mx-auto">
                Add quantity-based items like LAN cables, toner cartridges, mice, and HDMI
                adapters for instant +1 / -1 stock tracking and low-stock warnings.
              </p>
              <button
                type="button"
                onClick={openNewConsumable}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First Consumable
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3 whitespace-nowrap">Category</th>
                    <th className="px-4 py-3 whitespace-nowrap">Branch</th>
                    <th className="px-4 py-3 text-center whitespace-nowrap">Stock Quantity</th>
                    <th className="px-4 py-3 whitespace-nowrap">Status</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-xs">
                  {filteredConsumables.map((item) => {
                    const low = isConsumableLowStock(item);
                    return (
                      <tr
                        key={item.id}
                        className={
                          low
                            ? 'bg-rose-50/40 dark:bg-rose-950/15'
                            : 'hover:bg-stone-50/70 dark:hover:bg-stone-800/40'
                        }
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-stone-900 dark:text-stone-100">
                            {item.name}
                          </div>
                          {item.notes && (
                            <div className="text-[11px] text-stone-500">{item.notes}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-stone-700 dark:text-stone-300">
                          {item.category}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-stone-700 dark:text-stone-300">
                          {item.branchLocation}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="inline-flex items-center justify-center gap-2 w-full">
                            <button
                              type="button"
                              onClick={() => adjustConsumableQty(item, -1)}
                              aria-label={`Decrease ${item.name}`}
                              className="p-1 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="min-w-[64px] text-center font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100">
                              {item.quantity} {item.unit}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustConsumableQty(item, 1)}
                              aria-label={`Increase ${item.name}`}
                              className="p-1 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {low ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                              <AlertTriangle className="w-3 h-3" />
                              Low Stock (≤ {item.minThreshold})
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                              In Stock (min {item.minThreshold})
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditConsumable(item)}
                              className="p-1.5 rounded-md text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:hover:text-stone-100 dark:hover:bg-stone-800"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (confirmDeleteId === item.id) {
                                  onDeleteConsumable(item.id);
                                  setConfirmDeleteId(null);
                                } else {
                                  setConfirmDeleteId(item.id);
                                }
                              }}
                              className={`p-1.5 rounded-md transition-colors ${
                                confirmDeleteId === item.id
                                  ? 'bg-rose-600 text-white'
                                  : 'text-stone-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* License Modal */}
      <Modal
        isOpen={licenseModalOpen}
        onClose={() => setLicenseModalOpen(false)}
        title={editingLicense ? `Edit License · ${editingLicense.softwareName}` : 'Add Software License'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveLicenseForm} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Software Name *
              </label>
              <input
                required
                type="text"
                placeholder="e.g., Microsoft 365 Business"
                value={licForm.softwareName}
                onChange={(e) => setLicForm({ ...licForm, softwareName: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Vendor
              </label>
              <input
                type="text"
                placeholder="e.g., Microsoft"
                value={licForm.vendor}
                onChange={(e) => setLicForm({ ...licForm, vendor: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Cost (optional)
              </label>
              <input
                type="text"
                placeholder="e.g., ₱5,400 / yr"
                value={licForm.cost}
                onChange={(e) => setLicForm({ ...licForm, cost: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                License Key (masked by default)
              </label>
              <input
                type="text"
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                value={licForm.licenseKey}
                onChange={(e) => setLicForm({ ...licForm, licenseKey: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Total Seats
              </label>
              <input
                type="number"
                min={1}
                value={licForm.totalSeats}
                onChange={(e) => setLicForm({ ...licForm, totalSeats: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Used Seats
              </label>
              <input
                type="number"
                min={0}
                value={licForm.usedSeats}
                onChange={(e) => setLicForm({ ...licForm, usedSeats: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Renewal / Expiry Date
              </label>
              <input
                type="date"
                value={licForm.renewalDate}
                onChange={(e) => setLicForm({ ...licForm, renewalDate: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Assigned Users (comma-separated)
              </label>
              <input
                type="text"
                placeholder="Ana, Ben, Carlo"
                value={licForm.assignedUsersText}
                onChange={(e) => setLicForm({ ...licForm, assignedUsersText: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Notes
              </label>
              <input
                type="text"
                placeholder="Optional billing or portal note"
                value={licForm.notes}
                onChange={(e) => setLicForm({ ...licForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-stone-200 dark:border-stone-800">
            <button
              type="button"
              onClick={() => setLicenseModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
            >
              {editingLicense ? 'Save License' : 'Add License'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Consumable Modal */}
      <Modal
        isOpen={consumableModalOpen}
        onClose={() => setConsumableModalOpen(false)}
        title={editingConsumable ? `Edit Consumable · ${editingConsumable.name}` : 'Add Consumable Item'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveConsumableForm} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Item Name *
              </label>
              <input
                required
                type="text"
                placeholder="e.g., Cat6 Patch Cable 2m"
                value={conForm.name}
                onChange={(e) => setConForm({ ...conForm, name: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Category
              </label>
              <select
                value={conForm.category}
                onChange={(e) => setConForm({ ...conForm, category: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              >
                {CONSUMABLE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Branch Location
              </label>
              <select
                value={conForm.branchLocation}
                onChange={(e) => setConForm({ ...conForm, branchLocation: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              >
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Current Quantity
              </label>
              <input
                type="number"
                min={0}
                value={conForm.quantity}
                onChange={(e) => setConForm({ ...conForm, quantity: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Low-Stock Threshold
              </label>
              <input
                type="number"
                min={0}
                value={conForm.minThreshold}
                onChange={(e) => setConForm({ ...conForm, minThreshold: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Unit
              </label>
              <input
                type="text"
                placeholder="pcs, box, bottle"
                value={conForm.unit}
                onChange={(e) => setConForm({ ...conForm, unit: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Notes
              </label>
              <input
                type="text"
                placeholder="Optional supplier or part code"
                value={conForm.notes}
                onChange={(e) => setConForm({ ...conForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-stone-200 dark:border-stone-800">
            <button
              type="button"
              onClick={() => setConsumableModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700"
            >
              {editingConsumable ? 'Save Item' : 'Add Item'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
