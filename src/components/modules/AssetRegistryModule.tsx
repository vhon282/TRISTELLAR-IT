import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  QrCode,
  Download,
  Upload,
  Pencil,
  Trash2,
  CalendarClock,
  Layers,
  Package,
  Smartphone,
  Image as ImageIcon,
  Sparkles,
  UploadCloud,
  X,
  Loader2,
  LayoutGrid,
  Table2,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  ScanBarcode,
  AlertTriangle,
  History,
  Printer,
  Wrench,
  Archive,
  FolderSync,
} from 'lucide-react';
import {
  Asset,
  AssetBundle,
  AssetCategory,
  AssetCondition,
  AuditSession,
  CustodyEvent,
  DisposalKeepItem,
  GoogleSheetLink,
  GoogleSheetTargetModule,
  MaintenanceTask,
  OperationalStatus,
  Quarter,
  Technician,
} from '../../types/cmms';
import {
  BRANCHES,
  CATEGORIES,
  CONDITIONS,
  DEFAULT_CHECKLIST,
  OPERATIONAL_STATUSES,
  QUARTERS,
  TECHNICIANS,
} from '../../data/seedData';
import { StatusBadge } from '../ui/StatusBadge';
import { Modal } from '../ui/Modal';
import { ModuleGoogleSheetsBar } from '../ui/ModuleGoogleSheetsBar';
import { AssetLabelModal } from '../modals/AssetLabelModal';
import {
  BulkTransferModal,
  BulkTransferPayload,
} from '../modals/BulkTransferModal';
import {
  BulkEditAssetsModal,
  BulkEditPatch,
} from '../modals/BulkEditAssetsModal';
import { BulkLabelsModal } from '../modals/BulkLabelsModal';
import { AssetBundleBuilderModal } from '../modals/AssetBundleBuilderModal';
import { BundleLabelModal } from '../modals/BundleLabelModal';
import {
  CheckoutHandoverModal,
  CheckoutSubmission,
} from '../modals/CheckoutHandoverModal';
import { CsvImportModal } from '../modals/CsvImportModal';
import { SmartCategorizeModal } from '../modals/SmartCategorizeModal';
import { AssetAuditPanel } from './AssetAuditPanel';
import { exportToCsv, generateUid, pickField } from '../../utils/csv';
import { countBundleTotalItems } from '../../utils/assetBundles';
import { isAssetBadAndDown, isReturnOverdue } from '../../utils/itamHelpers';
import {
  ALL_ASSET_CATEGORIES,
  classifyAssetCategory,
  computeSmartCategoryPlan,
  getCategoryBadgeClass,
} from '../../utils/assetCategorizer';
import {
  matchHardwarePhotoLocally,
  normalizeAssetPhotoValue,
  resolveAssetPhotoDisplayUrl,
} from '../../utils/assetPhotos';
import { resolveAssetPhotosViaApi } from '../../services/assetPhotoLookup';
import { getSupabaseClient } from '../../services/supabaseClient';

interface AssetRegistryModuleProps {
  assets: Asset[];
  maintenanceTasks: MaintenanceTask[];
  assetBundles: AssetBundle[];
  initialBranchFilter?: string;
  initialViewMode?: 'inventory' | 'schedule' | 'bundles' | 'audit';
  onViewModeChange?: (mode: 'inventory' | 'schedule' | 'bundles' | 'audit') => void;
  auditSessions?: AuditSession[];
  operatorName?: string;
  onSaveAuditSession?: (session: AuditSession) => void;
  onCheckoutAsset?: (asset: Asset, submission: CheckoutSubmission) => void;
  onCheckoutBundle?: (bundle: AssetBundle, submission: CheckoutSubmission) => void;
  onLogTicketForAsset?: (asset: Asset) => void;
  disposalItems?: DisposalKeepItem[];
  onSendAssetToDisposal?: (asset: Asset) => void;
  onMoveAssetToTrash?: (asset: Asset) => void;
  googleSheetLinks: GoogleSheetLink[];
  onAddSheetLink: (defaultTarget: GoogleSheetTargetModule) => void;
  onEditSheetLink: (link: GoogleSheetLink) => void;
  onSaveAsset: (asset: Asset) => void;
  onBatchUpdateAssetPhotos?: (updates: Record<string, string>) => void;
  onBatchUpdateAssetCategories?: (updates: Record<string, AssetCategory>) => void;
  onBatchUpdateAssets?: (assetIds: string[], patch: BulkEditPatch) => void;
  onBatchTransferAssets?: (assetIds: string[], payload: BulkTransferPayload) => void;
  onDeleteAsset: (assetId: string) => void;
  onSaveBundle: (bundle: AssetBundle) => void;
  onDeleteBundle: (bundleId: string) => void;
  onPreviewScannedBundle: (bundle: AssetBundle) => void;
  onBulkImportAssetsAndPm: (
    newAssets: Asset[],
    newTasks: MaintenanceTask[]
  ) => void;
  onOpenMaintenanceForAsset: (assetCode: string) => void;
}

const EMPTY_ASSET: Omit<Asset, 'id'> = {
  equipmentName: '',
  assetCode: '',
  serialNumber: '',
  category: 'Computer',
  brand: '',
  model: '',
  specification: '',
  branchLocation: 'Main',
  assignedTo: '',
  condition: 'GOOD',
  operationalStatus: 'OPERATIONAL',
  lastMaintenanceDate: '',
  notes: '',
  photoUrl: '',
};

function resizeAssetImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const AssetRegistryModule: React.FC<AssetRegistryModuleProps> = ({
  assets,
  maintenanceTasks,
  assetBundles,
  initialBranchFilter = 'ALL',
  initialViewMode = 'inventory',
  onViewModeChange,
  auditSessions = [],
  operatorName = 'IT Operator',
  onSaveAuditSession,
  onCheckoutAsset,
  onCheckoutBundle,
  onLogTicketForAsset,
  disposalItems = [],
  onSendAssetToDisposal,
  onMoveAssetToTrash,
  googleSheetLinks,
  onAddSheetLink,
  onEditSheetLink,
  onSaveAsset,
  onBatchUpdateAssetPhotos,
  onBatchUpdateAssetCategories,
  onBatchUpdateAssets,
  onBatchTransferAssets,
  onDeleteAsset,
  onSaveBundle,
  onDeleteBundle,
  onPreviewScannedBundle,
  onBulkImportAssetsAndPm,
  onOpenMaintenanceForAsset,
}) => {
  const [viewMode, setViewModeState] = useState<'inventory' | 'schedule' | 'bundles' | 'audit'>(
    initialViewMode
  );
  const setViewMode = (mode: 'inventory' | 'schedule' | 'bundles' | 'audit') => {
    setViewModeState(mode);
    onViewModeChange?.(mode);
  };

  React.useEffect(() => {
    setViewModeState(initialViewMode);
  }, [initialViewMode]);
  const [inventoryLayout, setInventoryLayout] = useState<'table' | 'cards'>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState(initialBranchFilter);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [conditionFilter, setConditionFilter] = useState('ALL');

  const [labelAsset, setLabelAsset] = useState<Asset | null>(null);
  const [photoPreviewAsset, setPhotoPreviewAsset] = useState<Asset | null>(null);
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Record<string, boolean>>({});
  const [resolvingAllPhotos, setResolvingAllPhotos] = useState(false);
  const [photoSyncNotice, setPhotoSyncNotice] = useState<string | null>(null);
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formState, setFormState] = useState<Omit<Asset, 'id'>>(EMPTY_ASSET);
  const [resolvingFormPhoto, setResolvingFormPhoto] = useState(false);
  const [formPhotoNote, setFormPhotoNote] = useState<string | null>(null);
  const photoFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [isCsvOpen, setIsCsvOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmTrashAssetId, setConfirmTrashAssetId] = useState<string | null>(null);
  const [disposalActionNotice, setDisposalActionNotice] = useState<string | null>(null);
  const [smartCategorizeOpen, setSmartCategorizeOpen] = useState(false);
  const [categorySyncNotice, setCategorySyncNotice] = useState<string | null>(null);

  const smartCategoryPlan = useMemo(
    () => computeSmartCategoryPlan(assets),
    [assets]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cat of ALL_ASSET_CATEGORIES) counts[cat] = 0;
    for (const a of assets) {
      if (branchFilter !== 'ALL' && a.branchLocation !== branchFilter) continue;
      counts[a.category] = (counts[a.category] || 0) + 1;
    }
    return counts;
  }, [assets, branchFilter]);

  const disposalByTagMap = useMemo(() => {
    const map = new Map<string, DisposalKeepItem>();
    for (const d of disposalItems) {
      const key = (d.assetTag || '').replace(/\s+/g, '').toUpperCase();
      if (key) map.set(key, d);
    }
    return map;
  }, [disposalItems]);

  // Computer Set Bundles state
  const [bundleBuilderOpen, setBundleBuilderOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<AssetBundle | null>(null);
  const [labelBundle, setLabelBundle] = useState<AssetBundle | null>(null);
  const [confirmDeleteBundleId, setConfirmDeleteBundleId] = useState<string | null>(null);

  // Check-Out / Check-In & Digital Handover state
  const [checkoutAsset, setCheckoutAsset] = useState<Asset | null>(null);
  const [checkoutBundle, setCheckoutBundle] = useState<AssetBundle | null>(null);
  const [checkoutPrintMode, setCheckoutPrintMode] = useState(false);
  const [checkoutPrintEvent, setCheckoutPrintEvent] = useState<CustodyEvent | null>(null);

  // Bulk select / transfer / edit / multi-label print state
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<string>>(() => new Set());
  const [bulkTransferTargets, setBulkTransferTargets] = useState<Asset[] | null>(null);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkLabelsOpen, setBulkLabelsOpen] = useState(false);

  // Sync external branch click from dashboard
  React.useEffect(() => {
    if (initialBranchFilter) {
      setBranchFilter(initialBranchFilter);
    }
  }, [initialBranchFilter]);

  const branchOptions = useMemo(() => {
    return Array.from(new Set([...BRANCHES, ...assets.map((a) => a.branchLocation).filter(Boolean)]));
  }, [assets]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((a) => {
      if (branchFilter !== 'ALL' && a.branchLocation !== branchFilter) return false;
      if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && a.operationalStatus !== statusFilter) return false;
      if (conditionFilter !== 'ALL' && a.condition !== conditionFilter) return false;
      if (!q) return true;
      return (
        a.equipmentName.toLowerCase().includes(q) ||
        a.assetCode.toLowerCase().includes(q) ||
        a.serialNumber.toLowerCase().includes(q) ||
        a.brand.toLowerCase().includes(q) ||
        a.model.toLowerCase().includes(q) ||
        a.assignedTo.toLowerCase().includes(q) ||
        a.specification.toLowerCase().includes(q)
      );
    });
  }, [assets, searchQuery, branchFilter, categoryFilter, statusFilter, conditionFilter]);

  const selectedAssets = useMemo(
    () => assets.filter((a) => selectedAssetIds.has(a.id)),
    [assets, selectedAssetIds]
  );

  const allFilteredSelected =
    filteredAssets.length > 0 &&
    filteredAssets.every((a) => selectedAssetIds.has(a.id));

  const toggleAssetSelected = (assetId: string) => {
    setSelectedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedAssetIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const a of filteredAssets) next.delete(a.id);
      } else {
        for (const a of filteredAssets) next.add(a.id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedAssetIds(new Set());

  const handleExportSelectedCsv = () => {
    if (selectedAssets.length === 0) return;
    exportToCsv(
      `tristellar-selected-assets-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'assetCode', label: 'Asset Code' },
        { key: 'equipmentName', label: 'Equipment Name' },
        { key: 'serialNumber', label: 'Serial Number' },
        { key: 'category', label: 'Category' },
        { key: 'brand', label: 'Brand' },
        { key: 'model', label: 'Model' },
        { key: 'branchLocation', label: 'Branch Location' },
        { key: 'assignedTo', label: 'Assigned To' },
        { key: 'condition', label: 'Condition' },
        { key: 'operationalStatus', label: 'Operational Status' },
        { key: 'lastMaintenanceDate', label: 'Last Maintenance Date' },
      ],
      selectedAssets
    );
    setDisposalActionNotice(`Exported ${selectedAssets.length} selected assets to CSV.`);
  };

  const filteredBundles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assetBundles.filter((b) => {
      if (branchFilter !== 'ALL' && b.branchLocation !== branchFilter) return false;
      if (!q) return true;
      const inReg = b.registryAssets.some(
        (r) =>
          r.assetCode.toLowerCase().includes(q) ||
          r.equipmentName.toLowerCase().includes(q) ||
          r.serialNumber.toLowerCase().includes(q)
      );
      const inAcc = b.accessories.some(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          (a.brandModel || '').toLowerCase().includes(q)
      );
      return (
        b.bundleCode.toLowerCase().includes(q) ||
        b.bundleName.toLowerCase().includes(q) ||
        b.assigneeName.toLowerCase().includes(q) ||
        (b.department || '').toLowerCase().includes(q) ||
        b.branchLocation.toLowerCase().includes(q) ||
        inReg ||
        inAcc
      );
    });
  }, [assetBundles, searchQuery, branchFilter]);

  const latestTaskYear = useMemo(() => {
    const years = maintenanceTasks.map((t) => t.year).filter(Boolean);
    return years.length > 0 ? Math.max(...years) : null;
  }, [maintenanceTasks]);

  const tasksByAssetAndQuarter = useMemo(() => {
    const map = new Map<string, Record<Quarter, MaintenanceTask | undefined>>();
    for (const asset of assets) {
      const matching = maintenanceTasks
        .filter(
          (t) =>
            t.assetId === asset.id ||
            (asset.assetCode && t.assetCode.toLowerCase() === asset.assetCode.toLowerCase())
        )
        .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
      map.set(asset.id, {
        Q1: matching.find((t) => t.quarter === 'Q1'),
        Q2: matching.find((t) => t.quarter === 'Q2'),
        Q3: matching.find((t) => t.quarter === 'Q3'),
        Q4: matching.find((t) => t.quarter === 'Q4'),
      });
    }
    return map;
  }, [assets, maintenanceTasks]);

  const openAddModal = () => {
    setEditingAsset(null);
    setFormState(EMPTY_ASSET);
    setFormPhotoNote(null);
    setIsAddOpen(true);
  };

  const openEditModal = (asset: Asset) => {
    setEditingAsset(asset);
    const { id: _ignored, ...rest } = asset;
    setFormState({ ...rest, photoUrl: rest.photoUrl || 'N/A' });
    setFormPhotoNote(null);
    setIsAddOpen(true);
  };

  const handleLookupFormPhoto = async () => {
    setResolvingFormPhoto(true);
    setFormPhotoNote(null);
    try {
      const local = matchHardwarePhotoLocally(formState);
      if (local.matched) {
        setFormState((prev) => ({ ...prev, photoUrl: local.photoUrl }));
        setFormPhotoNote(`Matched via ${local.matchedBy}`);
        return;
      }

      const { data: sessionData } = await getSupabaseClient().auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (accessToken) {
        const results = await resolveAssetPhotosViaApi(
          [
            {
              id: editingAsset?.id || 'draft',
              serialNumber: formState.serialNumber,
              brand: formState.brand,
              model: formState.model,
              equipmentName: formState.equipmentName,
              specification: formState.specification,
              category: formState.category,
              notes: formState.notes,
            },
          ],
          accessToken
        );
        const first = results?.[0];
        if (first?.matched && first.photoUrl && first.photoUrl !== 'N/A') {
          setFormState((prev) => ({ ...prev, photoUrl: first.photoUrl }));
          setFormPhotoNote(first.matchedBy || 'Matched verified product photo');
          return;
        }
      }

      setFormState((prev) => ({ ...prev, photoUrl: 'N/A' }));
      setFormPhotoNote('No verified photo found for serial/description — set to N/A.');
    } catch {
      const local = matchHardwarePhotoLocally(formState);
      setFormState((prev) => ({ ...prev, photoUrl: local.photoUrl }));
      setFormPhotoNote(
        local.matched
          ? `Matched via ${local.matchedBy}`
          : 'No verified photo found — set to N/A.'
      );
    } finally {
      setResolvingFormPhoto(false);
    }
  };

  const handleUploadFormPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeAssetImageFile(file);
      setFormState((prev) => ({ ...prev, photoUrl: dataUrl }));
      setFormPhotoNote(`Uploaded photo (${file.name})`);
    } catch (err) {
      setFormPhotoNote(err instanceof Error ? err.message : 'Unable to load image file.');
    }
  };

  const handleAutoMatchAllPhotos = async () => {
    if (assets.length === 0) return;
    setResolvingAllPhotos(true);
    setPhotoSyncNotice(null);
    const updates: Record<string, string> = {};
    const unresolvedForBackend: Asset[] = [];

    try {
      for (const asset of assets) {
        const current = normalizeAssetPhotoValue(asset.photoUrl);
        const isManualCustom =
          current !== 'N/A' &&
          !current.startsWith('/assets/hardware/') &&
          !brokenPhotoIds[asset.id];
        if (isManualCustom) {
          updates[asset.id] = current;
          continue;
        }

        const local = matchHardwarePhotoLocally(asset);
        if (local.matched) {
          updates[asset.id] = local.photoUrl;
        } else {
          updates[asset.id] = 'N/A';
          if (asset.brand?.trim() && asset.model?.trim()) {
            unresolvedForBackend.push(asset);
          }
        }
      }

      if (unresolvedForBackend.length > 0) {
        try {
          const { data: sessionData } = await getSupabaseClient().auth.getSession();
          const accessToken = sessionData.session?.access_token;
          if (accessToken) {
            for (let i = 0; i < unresolvedForBackend.length; i += 50) {
              const chunk = unresolvedForBackend.slice(i, i + 50);
              const results = await resolveAssetPhotosViaApi(chunk, accessToken);
              for (const r of results || []) {
                if (r.id && r.matched && r.photoUrl && r.photoUrl !== 'N/A') {
                  updates[r.id] = r.photoUrl;
                }
              }
            }
          }
        } catch {
          // Offline / static fallback: keep local matches and explicit N/A
        }
      }

      setBrokenPhotoIds({});
      if (onBatchUpdateAssetPhotos) {
        onBatchUpdateAssetPhotos(updates);
      } else {
        for (const asset of assets) {
          const nextUrl = updates[asset.id] ?? 'N/A';
          if ((asset.photoUrl || '') !== nextUrl) {
            onSaveAsset({ ...asset, photoUrl: nextUrl });
          }
        }
      }

      const matchedCount = Object.values(updates).filter((u) => u !== 'N/A').length;
      const naCount = assets.length - matchedCount;
      setPhotoSyncNotice(
        `Photo scan complete across ${assets.length} assets: ${matchedCount} matched with hardware photos, ${naCount} set to N/A.`
      );
    } finally {
      setResolvingAllPhotos(false);
    }
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.equipmentName.trim() || !formState.assetCode.trim()) return;
    const cleanedPhotoInput = String(formState.photoUrl || '').trim();
    const resolvedPhoto =
      cleanedPhotoInput && cleanedPhotoInput.toUpperCase() !== 'N/A'
        ? normalizeAssetPhotoValue(cleanedPhotoInput)
        : cleanedPhotoInput.toUpperCase() === 'N/A'
          ? 'N/A'
          : matchHardwarePhotoLocally(formState).photoUrl;
    const saved: Asset = {
      id: editingAsset ? editingAsset.id : generateUid('ast'),
      ...formState,
      equipmentName: formState.equipmentName.trim(),
      assetCode: formState.assetCode.trim(),
      serialNumber: formState.serialNumber.trim(),
      photoUrl: resolvedPhoto,
    };
    onSaveAsset(saved);
    setIsAddOpen(false);
  };

  const handleExportCsv = () => {
    exportToCsv(
      `tristellar-it-master-assets-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'equipmentName', label: 'Equipment Name' },
        { key: 'assetCode', label: 'Asset Code' },
        { key: 'serialNumber', label: 'Serial Number' },
        { key: 'category', label: 'Category' },
        { key: 'brand', label: 'Brand' },
        { key: 'model', label: 'Model' },
        { key: 'specification', label: 'Specification' },
        { key: 'branchLocation', label: 'Branch Location' },
        { key: 'assignedTo', label: 'Assigned To / Bound To' },
        { key: 'condition', label: 'Condition' },
        { key: 'operationalStatus', label: 'Operational Status' },
        { key: 'lastMaintenanceDate', label: 'Last Maintenance Date' },
        { key: 'notes', label: 'Notes / Remarks' },
        { key: 'photoUrl', label: 'Photo URL' },
      ],
      filteredAssets.map((a) => ({
        ...a,
        photoUrl: a.photoUrl && a.photoUrl.trim() ? a.photoUrl : 'N/A',
      }))
    );
  };

  const handleImportCsvRows = (rows: Record<string, string>[], headers: string[]) => {
    const normalizedHeaders = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const looksLikeMaintenanceReport =
      normalizedHeaders.includes('quarter') ||
      normalizedHeaders.includes('technician') ||
      normalizedHeaders.includes('actualdate') ||
      normalizedHeaders.includes('pmstatus');

    const assetsToUpsert: Asset[] = [];
    const tasksToUpsert: MaintenanceTask[] = [];
    const existingByCode = new Map(
      assets.filter((a) => a.assetCode).map((a) => [a.assetCode.toLowerCase(), a])
    );
    const existingBySerial = new Map(
      assets.filter((a) => a.serialNumber).map((a) => [a.serialNumber.toLowerCase(), a])
    );

    for (const row of rows) {
      const equipmentName =
        pickField(row, ['Equipment Name', 'Equipment', 'Name', 'Asset Name']) ||
        'Unnamed Equipment';
      const assetCode =
        pickField(row, ['Asset Code', 'Code', 'Asset Tag', 'Tag']) ||
        `IMP-${Math.floor(10000 + Math.random() * 89999)}`;
      const serialNumber = pickField(row, ['Serial Number', 'Serial No', 'Serial', 'SN']);
      const rawCat = pickField(row, ['Category', 'Type']);
      const brand = pickField(row, ['Brand', 'Manufacturer']);
      const model = pickField(row, ['Model']);
      const specification = pickField(row, ['Specification', 'Specs', 'Spec']);
      const category: AssetCategory = classifyAssetCategory(
        { equipmentName, assetCode, brand, model, specification },
        rawCat
      ).category;
      const branchLocation =
        pickField(row, ['Branch Location', 'Branch', 'Location']) || 'Main';
      const assignedTo = pickField(row, [
        'Assigned To / Bound To',
        'Assigned To',
        'Bound To',
        'User',
      ]);
      const rawCond = pickField(row, ['Condition']).toUpperCase();
      const condition: AssetCondition = (
        CONDITIONS.includes(rawCond as AssetCondition) ? rawCond : 'GOOD'
      ) as AssetCondition;

      const rawStatus = pickField(row, ['Operational Status', 'Op Status']).toUpperCase();
      const operationalStatus: OperationalStatus = (
        OPERATIONAL_STATUSES.includes(rawStatus as OperationalStatus)
          ? rawStatus
          : 'OPERATIONAL'
      ) as OperationalStatus;

      const lastMaintenanceDate = pickField(row, [
        'Last Maintenance Date',
        'Last PM',
        'Actual Date',
      ]);
      const notes = pickField(row, ['Notes / Remarks', 'Notes', 'Remarks']);
      const rawPhoto = pickField(row, ['Photo URL', 'Photo', 'Image URL']);

      // Match ONLY on unique Asset Code or Serial Number, NEVER on duplicate Equipment Name
      const matched =
        existingByCode.get(assetCode.toLowerCase()) ||
        (serialNumber ? existingBySerial.get(serialNumber.toLowerCase()) : undefined);

      const assetId = matched ? matched.id : generateUid('ast');
      const baseRecord = {
        equipmentName,
        serialNumber: serialNumber || matched?.serialNumber || '',
        category: matched && !rawCat ? matched.category : category,
        brand: brand || matched?.brand || '',
        model: model || matched?.model || '',
        specification: specification || matched?.specification || '',
        notes: notes || matched?.notes || '',
      };
      const resolvedPhotoUrl = rawPhoto
        ? normalizeAssetPhotoValue(rawPhoto)
        : matched?.photoUrl && matched.photoUrl.trim()
          ? matched.photoUrl
          : matchHardwarePhotoLocally(baseRecord).photoUrl;

      const assetRecord: Asset = {
        id: assetId,
        equipmentName,
        assetCode,
        serialNumber: baseRecord.serialNumber,
        category: baseRecord.category,
        brand: baseRecord.brand,
        model: baseRecord.model,
        specification: baseRecord.specification,
        branchLocation: branchLocation || matched?.branchLocation || 'Main',
        assignedTo: assignedTo || matched?.assignedTo || '',
        condition,
        operationalStatus,
        lastMaintenanceDate: lastMaintenanceDate || matched?.lastMaintenanceDate || '',
        notes: baseRecord.notes,
        photoUrl: resolvedPhotoUrl,
      };

      assetsToUpsert.push(assetRecord);
      existingByCode.set(assetCode.toLowerCase(), assetRecord);
      if (assetRecord.serialNumber) {
        existingBySerial.set(assetRecord.serialNumber.toLowerCase(), assetRecord);
      }

      if (looksLikeMaintenanceReport) {
        const rawQ = pickField(row, ['Quarter', 'Qtr']).toUpperCase();
        const quarter: Quarter = (QUARTERS.includes(rawQ as Quarter) ? rawQ : 'Q4') as Quarter;
        const rawTech = pickField(row, ['Technician', 'Tech', 'Assigned Tech']);
        const technician: Technician =
          TECHNICIANS.find((t) => t.toLowerCase() === rawTech.toLowerCase()) ?? 'Mac';
        const actualDate = pickField(row, ['Actual Date', 'Completed Date', 'Date']);
        const scheduledDate =
          pickField(row, ['Scheduled Date', 'Schedule']) || actualDate || new Date().toISOString().slice(0, 10);
        const rawPmStatus = pickField(row, ['PM Status', 'Status']);
        const pmStatus = rawPmStatus.toLowerCase().includes('done') || Boolean(actualDate)
          ? 'Done'
          : 'Pending';

        tasksToUpsert.push({
          id: generateUid('pm'),
          assetId,
          assetCode: assetRecord.assetCode,
          equipmentName: assetRecord.equipmentName,
          branchLocation: assetRecord.branchLocation,
          quarter,
          year: new Date().getFullYear(),
          technician,
          scheduledDate,
          actualDate,
          status: pmStatus,
          checklistItems: DEFAULT_CHECKLIST.map((c) => ({
            ...c,
            checked: pmStatus === 'Done',
          })),
          remarks: notes || 'Imported from Maintenance Report CSV',
          resultCondition: condition,
          setAssetStatusTo: operationalStatus,
        });
      }
    }

    onBulkImportAssetsAndPm(assetsToUpsert, tasksToUpsert);
    return {
      importedCount: assetsToUpsert.length,
      summary: looksLikeMaintenanceReport
        ? `Imported ${assetsToUpsert.length} assets and ${tasksToUpsert.length} maintenance records (duplicate equipment names preserved by Asset Code/Serial).`
        : `Imported ${assetsToUpsert.length} master assets cleanly (duplicate equipment names preserved by Asset Code/Serial).`,
    };
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Equipment &amp; Master Asset Registry
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
            {viewMode === 'bundles'
              ? `Showing ${filteredBundles.length} of ${assetBundles.length} bundled computer sets with QR & barcode tags`
              : viewMode === 'audit'
                ? 'Scan barcodes or QR tags to verify asset presence across branches'
                : `Showing ${filteredAssets.length} of ${assets.length} tracked IT assets across branches`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800 rounded-lg border border-stone-200/70 dark:border-stone-700">
            <button
              type="button"
              onClick={() => setViewMode('inventory')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'inventory'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Master Inventory</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('schedule')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'schedule'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>PM Schedule</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('bundles')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'bundles'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>Kits &amp; Bundles</span>
              <span className="font-mono text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                ({assetBundles.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'audit'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              <span>Audit Mode</span>
            </button>
          </div>

          {viewMode === 'audit' ? null : viewMode === 'bundles' ? (
            <button
              type="button"
              onClick={() => {
                setEditingBundle(null);
                setBundleBuilderOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Computer Set</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setSmartCategorizeOpen(true)}
                disabled={assets.length === 0}
                title="Smartly review and move assets into the most accurate category"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <FolderSync className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Smart Organize</span>
                {smartCategoryPlan.changedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono tabular-nums bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300">
                    {smartCategoryPlan.changedCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleAutoMatchAllPhotos}
                disabled={resolvingAllPhotos || assets.length === 0}
                title="Match real hardware photos across all assets by serial number or description (or set N/A)"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {resolvingAllPhotos ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-600" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-orange-600" />
                )}
                <span>{resolvingAllPhotos ? 'Matching Photos...' : 'Auto-Match Photos'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsCsvOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import CSV</span>
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Asset</span>
              </button>

              {viewMode === 'inventory' && (
                <div className="inline-flex items-center p-0.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800">
                  <button
                    type="button"
                    onClick={() => setInventoryLayout('table')}
                    title="Table view (desktop)"
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      inventoryLayout === 'table'
                        ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                        : 'text-stone-500 dark:text-stone-400'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Table</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInventoryLayout('cards')}
                    title="Card view"
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      inventoryLayout === 'cards'
                        ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs'
                        : 'text-stone-500 dark:text-stone-400'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Cards</span>
                  </button>
                </div>
              )}
            </>
          )}

          <ModuleGoogleSheetsBar
            links={googleSheetLinks}
            moduleTarget="assets"
            onAddLink={onAddSheetLink}
            onEditLink={onEditSheetLink}
          />
        </div>
      </div>

      {photoSyncNotice && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 text-xs text-stone-700 dark:text-stone-200">
          <div className="flex items-center gap-2 min-w-0">
            <ImageIcon className="w-4 h-4 text-orange-600 shrink-0" />
            <span className="truncate">{photoSyncNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setPhotoSyncNotice(null)}
            aria-label="Dismiss photo scan notice"
            className="p-1 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {disposalActionNotice && (
        <div className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-xs ${
          disposalActionNotice.startsWith('Moved ')
            ? 'border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
            : 'border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
        }`}>
          <div className="flex items-center gap-2 min-w-0">
            {disposalActionNotice.startsWith('Moved ') ? (
              <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            ) : (
              <Archive className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            )}
            <span className="truncate">{disposalActionNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setDisposalActionNotice(null)}
            aria-label="Dismiss disposal notice"
            className="p-1 rounded-md opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {categorySyncNotice && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200">
          <div className="flex items-center gap-2 min-w-0">
            <FolderSync className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">{categorySyncNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setCategorySyncNotice(null)}
            aria-label="Dismiss category notice"
            className="p-1 rounded-md opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Multi-column filter bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 p-3.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by name, asset code, serial, assignee..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          />
        </div>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          aria-label="Filter by Branch"
          className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
        >
          <option value="ALL">All Branches</option>
          {branchOptions.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by Category"
          className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
        >
          <option value="ALL">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by Operational Status"
          className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
        >
          <option value="ALL">All Statuses</option>
          {OPERATIONAL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={conditionFilter}
          onChange={(e) => setConditionFilter(e.target.value)}
          aria-label="Filter by Condition"
          className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
        >
          <option value="ALL">All Conditions</option>
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Clickable Category Breakdown Bar */}
      {(viewMode === 'inventory' || viewMode === 'schedule') && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-all ${
              categoryFilter === 'ALL'
                ? 'bg-stone-900 text-white border-stone-900 dark:bg-stone-100 dark:text-stone-900 dark:border-stone-100'
                : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800'
            }`}
          >
            <span>All</span>
            <span className="font-mono tabular-nums text-[10px] opacity-80">
              {branchFilter === 'ALL'
                ? assets.length
                : assets.filter((a) => a.branchLocation === branchFilter).length}
            </span>
          </button>
          {ALL_ASSET_CATEGORIES.map((cat) => {
            const count = categoryCounts[cat] || 0;
            if (count === 0 && categoryFilter !== cat) return null;
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() =>
                  setCategoryFilter((prev) => (prev === cat ? 'ALL' : cat))
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'ring-2 ring-orange-500/50 border-orange-400 ' +
                      getCategoryBadgeClass(cat)
                    : getCategoryBadgeClass(cat) + ' opacity-85 hover:opacity-100'
                }`}
              >
                <span>{cat}</span>
                <span className="font-mono tabular-nums text-[10px] font-semibold">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Data Table / Audit Mode */}
      {viewMode === 'audit' ? (
        <AssetAuditPanel
          assets={assets}
          auditSessions={auditSessions}
          operatorName={operatorName}
          onSaveAuditSession={(session) => onSaveAuditSession?.(session)}
        />
      ) : viewMode === 'bundles' ? (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
          {filteredBundles.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                No matching computer set bundles found
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Create a computer set bundle combining a PC, monitor, keyboard, mouse, and UPS to generate a scannable QR &amp; barcode sticker.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBundle(null);
                    setBundleBuilderOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Computer Set</span>
                </button>
                {(searchQuery || branchFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setBranchFilter('ALL');
                    }}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    <th className="px-4 py-3 whitespace-nowrap">Bundle Code</th>
                    <th className="px-4 py-3 whitespace-nowrap">Issued To &amp; Set Name</th>
                    <th className="px-4 py-3 whitespace-nowrap">Branch</th>
                    <th className="px-4 py-3 whitespace-nowrap">Bundled Equipment &amp; Peripherals</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Items</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">QR / Barcode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-xs">
                  {filteredBundles.map((bundle) => {
                    const totalItems = countBundleTotalItems(bundle);
                    const isConfirming = confirmDeleteBundleId === bundle.id;
                    return (
                      <tr
                        key={bundle.id}
                        className="hover:bg-stone-50/80 dark:hover:bg-stone-800/40 transition-colors"
                      >
                        <td className="px-4 py-3 align-top whitespace-nowrap">
                          <div className="font-mono font-bold tabular-nums text-orange-600 dark:text-orange-400">
                            {bundle.bundleCode}
                          </div>
                          <div className="font-mono text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
                            {bundle.issuedDate || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top min-w-[190px]">
                          <div className="font-semibold text-stone-900 dark:text-stone-100">
                            {bundle.assigneeName}
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                            {bundle.bundleName}
                            {bundle.department ? ` · ${bundle.department}` : ''}
                          </div>
                          {bundle.custodyStatus === 'checked_out' && (
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  isReturnOverdue(bundle.custodyStatus, bundle.expectedReturnDate)
                                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                    : 'bg-orange-100 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300'
                                }`}
                              >
                                {isReturnOverdue(bundle.custodyStatus, bundle.expectedReturnDate) && (
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                )}
                                Checked Out
                                {bundle.expectedReturnDate ? ` · Due ${bundle.expectedReturnDate}` : ''}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top whitespace-nowrap font-medium text-stone-800 dark:text-stone-200">
                          {bundle.branchLocation}
                        </td>
                        <td className="px-4 py-3 align-top min-w-[260px] max-w-[440px]">
                          <div className="space-y-1">
                            {bundle.registryAssets.length > 0 && (
                              <p className="text-xs text-stone-800 dark:text-stone-200 font-medium">
                                {bundle.registryAssets
                                  .map((r) => `[${r.assetCode}] ${r.equipmentName}`)
                                  .join(' · ')}
                              </p>
                            )}
                            {bundle.accessories.length > 0 && (
                              <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono">
                                {bundle.accessories
                                  .map(
                                    (a) =>
                                      `${Math.max(1, Number(a.quantity) || 1)}x ${a.name}`
                                  )
                                  .join(' · ')}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top text-right whitespace-nowrap font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100">
                          {totalItems}
                        </td>
                        <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteBundle(bundle.id);
                                    setConfirmDeleteBundleId(null);
                                  }}
                                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-md bg-rose-600 text-white hover:bg-rose-700"
                                >
                                  Remove
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBundleId(null)}
                                  className="px-2 py-1.5 text-[11px] font-medium rounded-md border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCheckoutAsset(null);
                                    setCheckoutPrintMode(false);
                                    setCheckoutPrintEvent(null);
                                    setCheckoutBundle(bundle);
                                  }}
                                  title={
                                    bundle.custodyStatus === 'checked_out'
                                      ? 'Check In entire kit'
                                      : 'Check Out entire kit in 1 click'
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                                    bundle.custodyStatus === 'checked_out'
                                      ? 'bg-amber-600 text-white hover:bg-amber-700'
                                      : 'bg-orange-600 text-white hover:bg-orange-700'
                                  }`}
                                >
                                  {bundle.custodyStatus === 'checked_out' ? (
                                    <>
                                      <ArrowDownLeft className="w-3.5 h-3.5" />
                                      <span>Check In Kit</span>
                                    </>
                                  ) : (
                                    <>
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                      <span>Check Out Kit</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setLabelBundle(bundle)}
                                  title="Generate QR & Barcode Sticker"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  <span>QR &amp; Barcode</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPreviewScannedBundle(bundle)}
                                  title="Preview Mobile Issued Page"
                                  aria-label={`Preview mobile view for ${bundle.bundleCode}`}
                                  className="p-1.5 rounded-md text-stone-500 hover:text-orange-600 hover:bg-orange-50 dark:text-stone-400 dark:hover:text-orange-400 dark:hover:bg-orange-950/40 transition-colors"
                                >
                                  <Smartphone className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBundle(bundle);
                                    setBundleBuilderOpen(true);
                                  }}
                                  title="Edit Computer Set"
                                  aria-label={`Edit ${bundle.bundleCode}`}
                                  className="p-1.5 rounded-md text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800 transition-colors"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBundleId(bundle.id)}
                                  title="Delete Bundle"
                                  aria-label={`Delete ${bundle.bundleCode}`}
                                  className="p-1.5 rounded-md text-stone-500 hover:text-rose-600 hover:bg-rose-50 dark:text-stone-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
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
        {filteredAssets.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              No matching assets found
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Try clearing your filters or add a new equipment unit to the master registry.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setBranchFilter('ALL');
                setCategoryFilter('ALL');
                setStatusFilter('ALL');
                setConditionFilter('ALL');
              }}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            {viewMode === 'inventory' && (
              <div
                className={
                  inventoryLayout === 'cards'
                    ? 'p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5'
                    : 'md:hidden p-3 space-y-3'
                }
              >
                {filteredAssets.map((asset) => {
                  const resolvedUrl = !brokenPhotoIds[asset.id]
                    ? resolveAssetPhotoDisplayUrl(asset.photoUrl)
                    : null;
                  const isSelected = selectedAssetIds.has(asset.id);
                  return (
                    <div
                      key={asset.id}
                      className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                        isSelected
                          ? 'border-orange-400 dark:border-orange-600 bg-orange-50/40 dark:bg-orange-950/20'
                          : 'border-stone-200 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/40'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleAssetSelected(asset.id)}
                          aria-label={`Select ${asset.assetCode}`}
                          className="mt-1 rounded border-stone-300 text-orange-600 focus:ring-orange-500 shrink-0 cursor-pointer"
                        />
                        {resolvedUrl ? (
                          <button
                            type="button"
                            onClick={() => setPhotoPreviewAsset(asset)}
                            className="w-14 h-12 rounded-lg overflow-hidden border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 shrink-0"
                          >
                            <img
                              src={resolvedUrl}
                              alt={asset.equipmentName}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenPhotoIds((prev) => ({ ...prev, [asset.id]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditModal(asset)}
                            className="inline-flex items-center justify-center w-14 h-12 rounded-lg border border-dashed border-stone-200 dark:border-stone-700 bg-stone-100/70 dark:bg-stone-900 font-mono text-[10px] font-semibold text-stone-400 shrink-0"
                          >
                            N/A
                          </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-stone-900 dark:text-stone-100 truncate">
                              {asset.assetCode}
                            </span>
                            <StatusBadge value={asset.operationalStatus} />
                          </div>
                          <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 mt-0.5 truncate">
                            {asset.equipmentName}
                          </p>
                          <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                            {[asset.brand, asset.model].filter(Boolean).join(' ') || asset.category}
                            {asset.serialNumber ? ` · SN: ${asset.serialNumber}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-stone-400">
                        <div>
                          <span className="font-semibold text-stone-800 dark:text-stone-200">
                            {asset.branchLocation}
                          </span>
                          {' · '}
                          <span>{asset.assignedTo || 'Unassigned'}</span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-medium ${getCategoryBadgeClass(
                              asset.category
                            )}`}
                          >
                            {asset.category}
                          </span>
                          <StatusBadge value={asset.condition} />
                          <span className="font-mono text-[10px]">
                            PM: {asset.lastMaintenanceDate || '—'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-stone-200/70 dark:border-stone-800">
                        {isAssetBadAndDown(asset) && (() => {
                          const existing = disposalByTagMap.get(
                            (asset.assetCode || '').replace(/\s+/g, '').toUpperCase()
                          );
                          return (
                            <>
                              {onSendAssetToDisposal && existing?.status !== 'For Disposal' && existing?.status !== 'Disposed' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSendAssetToDisposal(asset);
                                    setDisposalActionNotice(`Sent ${asset.assetCode} (${asset.equipmentName}) to Parts & Disposal.`);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                  <span>Disposal</span>
                                </button>
                              )}
                              {onMoveAssetToTrash && existing?.status !== 'Disposed' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (confirmTrashAssetId === asset.id) {
                                      onMoveAssetToTrash(asset);
                                      setConfirmTrashAssetId(null);
                                      setDisposalActionNotice(`Moved ${asset.assetCode} (${asset.equipmentName}) to Trash / Disposed and marked Retired.`);
                                    } else {
                                      setConfirmTrashAssetId(asset.id);
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
                                    confirmTrashAssetId === asset.id
                                      ? 'bg-rose-700 text-white'
                                      : 'bg-rose-600 text-white hover:bg-rose-700'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>{confirmTrashAssetId === asset.id ? 'Confirm?' : 'Trash'}</span>
                                </button>
                              )}
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => {
                            setCheckoutBundle(null);
                            setCheckoutPrintMode(false);
                            setCheckoutPrintEvent(null);
                            setCheckoutAsset(asset);
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border ${
                            asset.custodyStatus === 'checked_out'
                              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200'
                          }`}
                        >
                          {asset.custodyStatus === 'checked_out' ? (
                            <>
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              <span>Check In</span>
                            </>
                          ) : (
                            <>
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              <span>Check Out</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setLabelAsset(asset)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border border-orange-200 dark:border-orange-900/60 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR Label</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(asset)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (confirmDeleteId === asset.id) {
                              onDeleteAsset(asset.id);
                              setConfirmDeleteId(null);
                            } else {
                              setConfirmDeleteId(asset.id);
                            }
                          }}
                          className={`p-1.5 rounded-md transition-colors ${
                            confirmDeleteId === asset.id
                              ? 'bg-rose-600 text-white'
                              : 'text-stone-500 hover:text-rose-600 hover:bg-rose-50 dark:text-stone-400 dark:hover:bg-rose-950/40'
                          }`}
                          aria-label={`Delete ${asset.assetCode}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

          <div
            className={
              viewMode === 'inventory'
                ? inventoryLayout === 'table'
                  ? 'hidden md:block overflow-x-auto'
                  : 'hidden'
                : 'overflow-x-auto'
            }
          >
            {viewMode === 'inventory' ? (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    <th className="pl-4 pr-2 py-3 w-9">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        aria-label="Select all visible assets"
                        title="Select or deselect all visible assets"
                        className="rounded border-stone-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
                      />
                    </th>
                    <th className="px-4 py-3 whitespace-nowrap">Photo</th>
                    <th className="px-4 py-3 whitespace-nowrap">Asset Code</th>
                    <th className="px-4 py-3 whitespace-nowrap">Equipment &amp; Spec</th>
                    <th className="px-4 py-3 whitespace-nowrap">Category / Brand</th>
                    <th className="px-4 py-3 whitespace-nowrap">Branch / Assigned To</th>
                    <th className="px-4 py-3 whitespace-nowrap">Condition</th>
                    <th className="px-4 py-3 whitespace-nowrap">Operational Status</th>
                    <th className="px-4 py-3 whitespace-nowrap">Last PM</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-xs">
                  {filteredAssets.map((asset) => {
                    const resolvedUrl = !brokenPhotoIds[asset.id]
                      ? resolveAssetPhotoDisplayUrl(asset.photoUrl)
                      : null;
                    const isSelected = selectedAssetIds.has(asset.id);
                    return (
                    <tr
                      key={asset.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-orange-50/50 dark:bg-orange-950/20 hover:bg-orange-50/80 dark:hover:bg-orange-950/30'
                          : 'hover:bg-stone-50/80 dark:hover:bg-stone-800/40'
                      }`}
                    >
                      <td className="pl-4 pr-2 py-3 align-top">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleAssetSelected(asset.id)}
                          aria-label={`Select ${asset.assetCode}`}
                          className="mt-2.5 rounded border-stone-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        {resolvedUrl ? (
                          <button
                            type="button"
                            onClick={() => setPhotoPreviewAsset(asset)}
                            title={`View photo for ${asset.equipmentName}`}
                            className="group relative block w-12 h-10 rounded-lg overflow-hidden border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 focus:outline-none focus:ring-2 focus:ring-orange-500/40"
                          >
                            <img
                              src={resolvedUrl}
                              alt={`${asset.brand || ''} ${asset.model || asset.equipmentName}`.trim()}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenPhotoIds((prev) => ({ ...prev, [asset.id]: true }))
                              }
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                            />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditModal(asset)}
                            title="No verified photo available (N/A) — click to add or lookup"
                            className="inline-flex items-center justify-center w-12 h-10 rounded-lg border border-dashed border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-950/70 font-mono text-[10px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 hover:border-stone-300 dark:hover:border-stone-600 hover:text-stone-600 dark:hover:text-stone-300 transition-colors"
                          >
                            N/A
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                          {asset.assetCode}
                        </div>
                        <div className="font-mono text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                          SN: {asset.serialNumber || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top min-w-[220px] max-w-[300px]">
                        <div className="font-semibold text-stone-900 dark:text-stone-100">
                          {asset.equipmentName}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 line-clamp-2">
                          {asset.specification || asset.notes || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${getCategoryBadgeClass(
                            asset.category
                          )}`}
                        >
                          {asset.category}
                        </span>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                          {[asset.brand, asset.model].filter(Boolean).join(' ') || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top min-w-[170px]">
                        <div className="font-medium text-stone-900 dark:text-stone-100">
                          {asset.branchLocation}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                          {asset.custodyStatus === 'checked_out'
                            ? asset.checkedOutTo || asset.assignedTo || 'Checked Out'
                            : asset.assignedTo || 'Unassigned'}
                        </div>
                        {asset.custodyStatus === 'checked_out' && (
                          <div className="mt-1">
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isReturnOverdue(asset.custodyStatus, asset.expectedReturnDate)
                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                  : 'bg-orange-100 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300'
                              }`}
                            >
                              {isReturnOverdue(asset.custodyStatus, asset.expectedReturnDate) && (
                                <AlertTriangle className="w-2.5 h-2.5" />
                              )}
                              {isReturnOverdue(asset.custodyStatus, asset.expectedReturnDate)
                                ? `Overdue (${asset.expectedReturnDate})`
                                : asset.expectedReturnDate
                                  ? `Due ${asset.expectedReturnDate}`
                                  : 'Checked Out'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <StatusBadge value={asset.condition} />
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge value={asset.operationalStatus} />
                          {(() => {
                            const existing = disposalByTagMap.get(
                              (asset.assetCode || '').replace(/\s+/g, '').toUpperCase()
                            );
                            if (existing?.status === 'Disposed') {
                              return (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                                  In Trash
                                </span>
                              );
                            }
                            if (existing?.status === 'For Disposal') {
                              return (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                  In Disposal
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap font-mono tabular-nums text-stone-600 dark:text-stone-300">
                        {asset.lastMaintenanceDate || '—'}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isAssetBadAndDown(asset) && (() => {
                            const existing = disposalByTagMap.get(
                              (asset.assetCode || '').replace(/\s+/g, '').toUpperCase()
                            );
                            return (
                              <>
                                {onSendAssetToDisposal && existing?.status !== 'For Disposal' && existing?.status !== 'Disposed' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSendAssetToDisposal(asset);
                                      setDisposalActionNotice(`Sent ${asset.assetCode} (${asset.equipmentName}) to Parts & Disposal.`);
                                    }}
                                    title="Condition BAD & Status DOWN — Send to Disposal queue"
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition-colors"
                                  >
                                    <Archive className="w-3 h-3" />
                                    <span>Dispose</span>
                                  </button>
                                )}
                                {onMoveAssetToTrash && existing?.status !== 'Disposed' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (confirmTrashAssetId === asset.id) {
                                        onMoveAssetToTrash(asset);
                                        setConfirmTrashAssetId(null);
                                        setDisposalActionNotice(`Moved ${asset.assetCode} (${asset.equipmentName}) to Trash / Disposed and marked Retired.`);
                                      } else {
                                        setConfirmTrashAssetId(asset.id);
                                      }
                                    }}
                                    title={
                                      confirmTrashAssetId === asset.id
                                        ? 'Click again to move asset to Trash & retire it'
                                        : 'Condition BAD & Status DOWN — Move to Trash / Disposed'
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                                      confirmTrashAssetId === asset.id
                                        ? 'bg-rose-700 text-white'
                                        : 'bg-rose-600 text-white hover:bg-rose-700'
                                    }`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>{confirmTrashAssetId === asset.id ? 'Confirm?' : 'Trash'}</span>
                                  </button>
                                )}
                              </>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => {
                              setCheckoutBundle(null);
                              setCheckoutPrintMode(false);
                              setCheckoutPrintEvent(null);
                              setCheckoutAsset(asset);
                            }}
                            title={
                              asset.custodyStatus === 'checked_out'
                                ? 'Check In / Return Asset'
                                : 'Check Out / Digital Handover'
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                              asset.custodyStatus === 'checked_out'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                                : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-orange-50 hover:text-orange-700 dark:hover:bg-orange-950/40'
                            }`}
                          >
                            {asset.custodyStatus === 'checked_out' ? (
                              <>
                                <ArrowDownLeft className="w-3 h-3" />
                                <span>In</span>
                              </>
                            ) : (
                              <>
                                <ArrowUpRight className="w-3 h-3" />
                                <span>Out</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setLabelAsset(asset)}
                            title="Generate QR & Barcode Label"
                            aria-label={`QR Label for ${asset.assetCode}`}
                            className="p-1.5 rounded-md text-stone-500 hover:text-orange-600 hover:bg-orange-50 dark:text-stone-400 dark:hover:text-orange-400 dark:hover:bg-orange-950/40 transition-colors"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(asset)}
                            title="Edit Asset"
                            aria-label={`Edit ${asset.assetCode}`}
                            className="p-1.5 rounded-md text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800 transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirmDeleteId === asset.id) {
                                onDeleteAsset(asset.id);
                                setConfirmDeleteId(null);
                              } else {
                                setConfirmDeleteId(asset.id);
                              }
                            }}
                            title={
                              confirmDeleteId === asset.id
                                ? 'Click again to confirm delete'
                                : 'Delete Asset'
                            }
                            aria-label={`Delete ${asset.assetCode}`}
                            className={`p-1.5 rounded-md transition-colors ${
                              confirmDeleteId === asset.id
                                ? 'bg-rose-600 text-white'
                                : 'text-stone-500 hover:text-rose-600 hover:bg-rose-50 dark:text-stone-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40'
                            }`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-800/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    <th className="px-4 py-3 whitespace-nowrap">Asset Code</th>
                    <th className="px-4 py-3 whitespace-nowrap">Equipment Name</th>
                    <th className="px-4 py-3 whitespace-nowrap">Branch</th>
                    <th className="px-4 py-3 whitespace-nowrap">Status</th>
                    {QUARTERS.map((q) => {
                      const hasPending = maintenanceTasks.some(
                        (t) =>
                          t.quarter === q &&
                          t.status === 'Pending' &&
                          (latestTaskYear === null || t.year === latestTaskYear)
                      );
                      return (
                        <th
                          key={q}
                          className={`px-4 py-3 whitespace-nowrap ${
                            hasPending
                              ? 'text-rose-700 dark:text-rose-300 bg-rose-50/90 dark:bg-rose-950/40'
                              : ''
                          }`}
                        >
                          {q}
                          {hasPending && (
                            <span className="ml-1 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                              •
                            </span>
                          )}
                        </th>
                      );
                    })}
                    <th className="px-4 py-3 text-right whitespace-nowrap">PM Log</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200 dark:divide-stone-800 text-xs">
                  {filteredAssets.map((asset) => {
                    const qMap = tasksByAssetAndQuarter.get(asset.id);
                    return (
                      <tr
                        key={asset.id}
                        className="hover:bg-stone-50/80 dark:hover:bg-stone-800/40 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100 whitespace-nowrap">
                          {asset.assetCode}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-stone-900 dark:text-stone-100">
                            {asset.equipmentName}
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-stone-400">
                            {asset.assignedTo || 'Unassigned'}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-stone-700 dark:text-stone-300">
                          {asset.branchLocation}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge value={asset.operationalStatus} />
                        </td>
                        {QUARTERS.map((q) => {
                          const task = qMap?.[q];
                          return (
                            <td key={q} className="px-4 py-3 whitespace-nowrap">
                              {task ? (
                                <div>
                                  <StatusBadge value={task.status} />
                                  <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1 font-mono tabular-nums">
                                    {task.technician} · {task.actualDate || task.scheduledDate}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-stone-400 dark:text-stone-600">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenMaintenanceForAsset(asset.assetCode)}
                            className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                          >
                            View Tasks
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          </>
        )}
      </div>
      )}

      {/* Add / Edit Asset Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title={editingAsset ? `Edit Asset · ${editingAsset.assetCode}` : 'Register New Equipment Asset'}
        subtitle="Master inventory record linked to QR labels and quarterly preventive maintenance"
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveForm} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Equipment Name *
              </label>
              <input
                type="text"
                required
                value={formState.equipmentName}
                onChange={(e) => setFormState({ ...formState, equipmentName: e.target.value })}
                placeholder="e.g., Accounting Workstation 01"
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Asset Code *
              </label>
              <input
                type="text"
                required
                value={formState.assetCode}
                onChange={(e) => setFormState({ ...formState, assetCode: e.target.value })}
                placeholder="00541-01"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Serial Number
              </label>
              <input
                type="text"
                value={formState.serialNumber}
                onChange={(e) => setFormState({ ...formState, serialNumber: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Category
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const predicted = classifyAssetCategory(formState).category;
                    setFormState({ ...formState, category: predicted });
                  }}
                  className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Auto-detect</span>
                </button>
              </div>
              <select
                value={formState.category}
                onChange={(e) =>
                  setFormState({ ...formState, category: e.target.value as AssetCategory })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              >
                {CATEGORIES.map((c) => (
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
                value={formState.branchLocation}
                onChange={(e) => setFormState({ ...formState, branchLocation: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              >
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Brand
              </label>
              <input
                type="text"
                value={formState.brand}
                onChange={(e) => setFormState({ ...formState, brand: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Model
              </label>
              <input
                type="text"
                value={formState.model}
                onChange={(e) => setFormState({ ...formState, model: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Assigned To / Bound To
              </label>
              <input
                type="text"
                value={formState.assignedTo}
                onChange={(e) => setFormState({ ...formState, assignedTo: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
              Specification
            </label>
            <input
              type="text"
              value={formState.specification}
              onChange={(e) => setFormState({ ...formState, specification: e.target.value })}
              placeholder="CPU / RAM / Storage / Port specs"
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Condition
              </label>
              <select
                value={formState.condition}
                onChange={(e) =>
                  setFormState({ ...formState, condition: e.target.value as AssetCondition })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              >
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Operational Status
              </label>
              <select
                value={formState.operationalStatus}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    operationalStatus: e.target.value as OperationalStatus,
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              >
                {OPERATIONAL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                Last Maintenance Date
              </label>
              <input
                type="date"
                value={formState.lastMaintenanceDate}
                onChange={(e) =>
                  setFormState({ ...formState, lastMaintenanceDate: e.target.value })
                }
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>

          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-950/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                  Actual Hardware Photo (Serial / Description)
                </p>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Matches product photo by serial number or brand/model; displays N/A if unavailable.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleLookupFormPhoto}
                  disabled={resolvingFormPhoto}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors disabled:opacity-60"
                >
                  {resolvingFormPhoto ? (
                    <Loader2 className="w-3 h-3 animate-spin text-orange-600" />
                  ) : (
                    <Sparkles className="w-3 h-3 text-orange-600" />
                  )}
                  <span>Lookup Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => photoFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  <UploadCloud className="w-3 h-3" />
                  <span>Upload</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormState((prev) => ({ ...prev, photoUrl: 'N/A' }));
                    setFormPhotoNote('Set to N/A');
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  Set N/A
                </button>
                <input
                  ref={photoFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadFormPhoto}
                  className="hidden"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              {resolveAssetPhotoDisplayUrl(formState.photoUrl) ? (
                <img
                  src={resolveAssetPhotoDisplayUrl(formState.photoUrl) || undefined}
                  alt={formState.equipmentName || 'Asset hardware preview'}
                  referrerPolicy="no-referrer"
                  className="w-16 h-14 rounded-lg object-cover border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 shrink-0"
                />
              ) : (
                <div className="w-16 h-14 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 flex items-center justify-center font-mono text-xs font-semibold text-stone-400 shrink-0">
                  N/A
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-1">
                <input
                  type="text"
                  value={formState.photoUrl ?? ''}
                  onChange={(e) =>
                    setFormState({ ...formState, photoUrl: e.target.value })
                  }
                  placeholder="N/A or /assets/hardware/... or https://..."
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100"
                />
                {formPhotoNote && (
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    {formPhotoNote}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
              Notes / Remarks
            </label>
            <textarea
              rows={2}
              value={formState.notes}
              onChange={(e) => setFormState({ ...formState, notes: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-stone-200 dark:border-stone-800">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors"
            >
              {editingAsset ? 'Save Changes' : 'Register Asset'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(photoPreviewAsset)}
        onClose={() => setPhotoPreviewAsset(null)}
        title={
          photoPreviewAsset
            ? `${photoPreviewAsset.assetCode} · ${photoPreviewAsset.equipmentName}`
            : 'Asset Photo'
        }
        subtitle={
          photoPreviewAsset
            ? [
                photoPreviewAsset.brand,
                photoPreviewAsset.model,
                photoPreviewAsset.serialNumber
                  ? `SN: ${photoPreviewAsset.serialNumber}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        maxWidthClass="max-w-2xl"
        footer={
          photoPreviewAsset ? (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = photoPreviewAsset;
                    setPhotoPreviewAsset(null);
                    setCheckoutBundle(null);
                    setCheckoutPrintMode(false);
                    setCheckoutPrintEvent(null);
                    setCheckoutAsset(target);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg text-white transition-colors ${
                    photoPreviewAsset.custodyStatus === 'checked_out'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-orange-600 hover:bg-orange-700'
                  }`}
                >
                  {photoPreviewAsset.custodyStatus === 'checked_out' ? (
                    <>
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                      <span>Check In</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>Check Out</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = photoPreviewAsset;
                    setPhotoPreviewAsset(null);
                    setBulkTransferTargets([target]);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-sky-600" />
                  <span>Transfer Branch</span>
                </button>
                {onLogTicketForAsset && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = photoPreviewAsset;
                      setPhotoPreviewAsset(null);
                      onLogTicketForAsset(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800"
                  >
                    <Wrench className="w-3.5 h-3.5 text-orange-600" />
                    <span>Log Repair / Ticket</span>
                  </button>
                )}
                {isAssetBadAndDown(photoPreviewAsset) && (() => {
                  const existing = disposalByTagMap.get(
                    (photoPreviewAsset.assetCode || '').replace(/\s+/g, '').toUpperCase()
                  );
                  return (
                    <>
                      {onSendAssetToDisposal && existing?.status !== 'For Disposal' && existing?.status !== 'Disposed' && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = photoPreviewAsset;
                            onSendAssetToDisposal(target);
                            setPhotoPreviewAsset(null);
                            setDisposalActionNotice(`Sent ${target.assetCode} (${target.equipmentName}) to Parts & Disposal.`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Send to Disposal</span>
                        </button>
                      )}
                      {onMoveAssetToTrash && existing?.status !== 'Disposed' && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = photoPreviewAsset;
                            onMoveAssetToTrash(target);
                            setPhotoPreviewAsset(null);
                            setDisposalActionNotice(`Moved ${target.assetCode} (${target.equipmentName}) to Trash / Disposed and marked Retired.`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Move to Trash</span>
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = photoPreviewAsset;
                    setPhotoPreviewAsset(null);
                    openEditModal(target);
                  }}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  Edit / Photo
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoPreviewAsset(null)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:opacity-90 transition-opacity"
                >
                  Close
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {photoPreviewAsset && (
          <div className="space-y-4">
            {resolveAssetPhotoDisplayUrl(photoPreviewAsset.photoUrl) ? (
              <div className="rounded-xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950 flex items-center justify-center max-h-[280px]">
                <img
                  src={resolveAssetPhotoDisplayUrl(photoPreviewAsset.photoUrl) || undefined}
                  alt={`${photoPreviewAsset.brand || ''} ${photoPreviewAsset.model || photoPreviewAsset.equipmentName}`.trim()}
                  referrerPolicy="no-referrer"
                  className="max-h-[260px] w-auto object-contain"
                />
              </div>
            ) : (
              <div className="h-36 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 flex items-center justify-center font-mono text-sm font-semibold text-stone-400">
                N/A
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs bg-stone-50 dark:bg-stone-950/70 rounded-lg p-3 border border-stone-200/80 dark:border-stone-800">
              <div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">Serial Number</p>
                <p className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                  {photoPreviewAsset.serialNumber || 'N/A'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">Branch / Assignee</p>
                <p className="font-medium text-stone-900 dark:text-stone-100">
                  {photoPreviewAsset.branchLocation} · {photoPreviewAsset.assignedTo || 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">Custody Status</p>
                <p className="font-semibold text-stone-900 dark:text-stone-100">
                  {photoPreviewAsset.custodyStatus === 'checked_out'
                    ? `Checked Out${photoPreviewAsset.expectedReturnDate ? ` (Due ${photoPreviewAsset.expectedReturnDate})` : ''}`
                    : 'Available'}
                </p>
              </div>
              {photoPreviewAsset.specification && (
                <div className="col-span-2 sm:col-span-3">
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">Specification</p>
                  <p className="text-stone-700 dark:text-stone-300">
                    {photoPreviewAsset.specification}
                  </p>
                </div>
              )}
            </div>

            {/* Custody History Timeline */}
            <div className="space-y-2 border-t border-stone-200 dark:border-stone-800 pt-3">
              <div className="flex items-center justify-between">
                <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-900 dark:text-stone-100">
                  <History className="w-3.5 h-3.5 text-orange-600" />
                  Custody History Timeline ({(photoPreviewAsset.custodyHistory || []).length})
                </h4>
                {photoPreviewAsset.custodyStatus === 'checked_out' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = photoPreviewAsset;
                      setPhotoPreviewAsset(null);
                      setCheckoutBundle(null);
                      setCheckoutPrintEvent(null);
                      setCheckoutPrintMode(true);
                      setCheckoutAsset(target);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 hover:underline"
                  >
                    <Printer className="w-3 h-3" />
                    Print Handover Form
                  </button>
                )}
              </div>

              {(photoPreviewAsset.custodyHistory || []).length === 0 ? (
                <p className="text-xs text-stone-400 italic py-2">
                  No check-out or check-in events recorded yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {[...(photoPreviewAsset.custodyHistory || [])]
                    .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
                    .map((evt) => (
                      <div
                        key={evt.id}
                        className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                evt.action === 'checkout'
                                  ? 'bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300'
                                  : evt.action === 'transfer'
                                    ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                                    : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {evt.action === 'checkout'
                                ? 'Checked Out'
                                : evt.action === 'transfer'
                                  ? 'Branch Transfer'
                                  : 'Checked In'}
                            </span>
                            {evt.action === 'transfer' && (evt.fromBranch || evt.toBranch) && (
                              <span className="font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                {evt.fromBranch || '—'} → {evt.toBranch || '—'}
                              </span>
                            )}
                            <span className="font-semibold text-stone-900 dark:text-stone-100">
                              {evt.assignedTo}
                            </span>
                            {evt.department && (
                              <span className="text-stone-500">· {evt.department}</span>
                            )}
                            {evt.bundleCode && (
                              <span className="font-mono text-[10px] text-orange-600">
                                ({evt.bundleCode})
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-stone-500 font-mono">
                            {new Date(evt.timestamp).toLocaleString()} · by {evt.operatorName}
                            {evt.expectedReturnDate ? ` · Due ${evt.expectedReturnDate}` : ''}
                          </p>
                          {evt.notes && (
                            <p className="text-[11px] text-stone-600 dark:text-stone-300">
                              {evt.notes}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {evt.signatureDataUrl && (
                            <img
                              src={evt.signatureDataUrl}
                              alt="Signature"
                              className="h-8 w-16 object-contain border border-stone-200 rounded bg-white"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const target = photoPreviewAsset;
                              setPhotoPreviewAsset(null);
                              setCheckoutBundle(null);
                              setCheckoutPrintEvent(evt);
                              setCheckoutPrintMode(true);
                              setCheckoutAsset(target);
                            }}
                            title="Print this handover receipt"
                            className="p-1.5 rounded-md border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-orange-600"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <CheckoutHandoverModal
        isOpen={Boolean(checkoutAsset || checkoutBundle)}
        onClose={() => {
          setCheckoutAsset(null);
          setCheckoutBundle(null);
          setCheckoutPrintMode(false);
          setCheckoutPrintEvent(null);
        }}
        asset={checkoutAsset}
        bundle={checkoutBundle}
        operatorName={operatorName}
        initialPrintMode={checkoutPrintMode}
        printEvent={checkoutPrintEvent}
        onSubmit={(submission) => {
          if (checkoutBundle) {
            onCheckoutBundle?.(checkoutBundle, submission);
          } else if (checkoutAsset) {
            onCheckoutAsset?.(checkoutAsset, submission);
          }
        }}
      />

      <AssetLabelModal asset={labelAsset} onClose={() => setLabelAsset(null)} />

      <AssetBundleBuilderModal
        isOpen={bundleBuilderOpen}
        editingBundle={editingBundle}
        existingBundles={assetBundles}
        assets={assets}
        onClose={() => setBundleBuilderOpen(false)}
        onSave={onSaveBundle}
      />

      <BundleLabelModal
        bundle={labelBundle}
        onClose={() => setLabelBundle(null)}
        onPreviewMobile={(bundle) => {
          setLabelBundle(null);
          onPreviewScannedBundle(bundle);
        }}
      />

      <CsvImportModal
        isOpen={isCsvOpen}
        onClose={() => setIsCsvOpen(false)}
        title="Import Master Asset CSV or Maintenance Report CSV"
        description="Auto-detects Master Asset or PM Report headers. Duplicate Equipment Names are safely preserved using Asset Code and Serial Number."
        sampleHeaders={[
          'Equipment Name',
          'Asset Code',
          'Serial Number',
          'Category',
          'Brand',
          'Model',
          'Specification',
          'Branch Location',
          'Assigned To / Bound To',
          'Condition',
          'Operational Status',
          'Last Maintenance Date',
          'Notes / Remarks',
          'Photo URL',
        ]}
        sampleRow={[
          'Dispatch Laser Printer',
          '00542-09',
          'VNB3R99120',
          'Printer',
          'HP',
          'LaserJet Pro M404dn',
          'Monochrome Duplex LAN',
          'Conchu',
          'Conchu Dispatch Desk 2',
          'GOOD',
          'OPERATIONAL',
          '2026-11-10',
          'New backup printer unit',
          '/assets/hardware/hp-laserjet.jpg',
        ]}
        onImportRows={handleImportCsvRows}
      />

      <SmartCategorizeModal
        open={smartCategorizeOpen}
        onClose={() => setSmartCategorizeOpen(false)}
        plan={smartCategoryPlan}
        onApplyMoves={(updates) => {
          const movedCount = Object.keys(updates).length;
          if (onBatchUpdateAssetCategories) {
            onBatchUpdateAssetCategories(updates);
          } else {
            for (const asset of assets) {
              const nextCat = updates[asset.id];
              if (nextCat && nextCat !== asset.category) {
                onSaveAsset({ ...asset, category: nextCat });
              }
            }
          }
          setCategorySyncNotice(
            `Smart Organize moved ${movedCount} asset${movedCount === 1 ? '' : 's'} into updated categories.`
          );
        }}
      />

      {/* Floating Bulk Action Bar */}
      {viewMode === 'inventory' && selectedAssets.length > 0 && (
        <div
          role="toolbar"
          aria-label="Bulk asset actions"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[96vw] flex flex-wrap items-center justify-center gap-2 px-3.5 py-2.5 rounded-2xl border border-stone-700/80 dark:border-stone-600 bg-stone-900/95 dark:bg-stone-950/95 text-white shadow-2xl backdrop-blur-md print:hidden"
        >
          <div className="flex items-center gap-2 pr-2 border-r border-stone-700">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-orange-600 text-[11px] font-mono font-bold tabular-nums">
              {selectedAssets.length}
            </span>
            <span className="text-xs font-medium whitespace-nowrap">selected</span>
            {!allFilteredSelected && filteredAssets.length > selectedAssets.length && (
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                className="text-[11px] font-medium text-orange-300 hover:text-orange-200 underline whitespace-nowrap"
              >
                All ({filteredAssets.length})
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setBulkTransferTargets(selectedAssets)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Transfer</span>
          </button>

          <button
            type="button"
            onClick={() => setBulkEditOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-stone-700 hover:bg-stone-600 text-white transition-colors whitespace-nowrap"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Bulk Edit</span>
          </button>

          <button
            type="button"
            onClick={() => setBulkLabelsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-orange-600 hover:bg-orange-500 text-white transition-colors whitespace-nowrap"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Print Labels</span>
          </button>

          <button
            type="button"
            onClick={handleExportSelectedCsv}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-600 hover:bg-stone-800 text-stone-200 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">CSV</span>
          </button>

          <button
            type="button"
            onClick={clearSelection}
            aria-label="Clear selection"
            title="Clear selection"
            className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <BulkTransferModal
        isOpen={Boolean(bulkTransferTargets && bulkTransferTargets.length > 0)}
        assets={bulkTransferTargets || []}
        operatorName={operatorName}
        onClose={() => setBulkTransferTargets(null)}
        onConfirm={(payload) => {
          const targets = bulkTransferTargets || [];
          const ids = targets.map((a) => a.id);
          if (onBatchTransferAssets) {
            onBatchTransferAssets(ids, payload);
          } else {
            const nowIso = new Date().toISOString();
            for (const asset of targets) {
              const nextAssignee = payload.assignedTo || asset.assignedTo;
              const event: CustodyEvent = {
                id: generateUid('cst'),
                action: 'transfer',
                assignedTo: nextAssignee || 'Branch Stock',
                department: payload.department || '',
                notes: payload.notes,
                signatureDataUrl: payload.signatureDataUrl,
                operatorName: operatorName || 'IT Operator',
                timestamp: nowIso,
                fromBranch: asset.branchLocation,
                toBranch: payload.toBranch,
              };
              onSaveAsset({
                ...asset,
                branchLocation: payload.toBranch,
                assignedTo: nextAssignee,
                custodyHistory: [...(asset.custodyHistory || []), event],
              });
            }
          }
          clearSelection();
          setDisposalActionNotice(
            `Transferred ${ids.length} ${ids.length === 1 ? 'asset' : 'assets'} to ${payload.toBranch} and updated custody history.`
          );
        }}
      />

      <BulkEditAssetsModal
        isOpen={bulkEditOpen}
        assets={selectedAssets}
        onClose={() => setBulkEditOpen(false)}
        onConfirm={(patch) => {
          const ids = selectedAssets.map((a) => a.id);
          if (onBatchUpdateAssets) {
            onBatchUpdateAssets(ids, patch);
          } else {
            for (const asset of selectedAssets) {
              onSaveAsset({
                ...asset,
                ...(patch.category !== undefined ? { category: patch.category } : {}),
                ...(patch.condition !== undefined ? { condition: patch.condition } : {}),
                ...(patch.operationalStatus !== undefined
                  ? { operationalStatus: patch.operationalStatus }
                  : {}),
                ...(patch.assignedTo !== undefined ? { assignedTo: patch.assignedTo } : {}),
              });
            }
          }
          clearSelection();
          setDisposalActionNotice(
            `Updated ${ids.length} selected ${ids.length === 1 ? 'asset' : 'assets'}.`
          );
        }}
      />

      <BulkLabelsModal
        isOpen={bulkLabelsOpen}
        assets={selectedAssets}
        onClose={() => setBulkLabelsOpen(false)}
      />
    </div>
  );
};
