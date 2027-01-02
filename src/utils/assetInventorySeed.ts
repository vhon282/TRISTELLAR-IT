import {
  Asset,
  AssetCategory,
  AssetCondition,
  OperationalStatus,
} from '../types/cmms';
import { matchHardwarePhotoLocally } from './assetPhotos';
import { classifyAssetCategory } from './assetCategorizer';

export const ASSET_INVENTORY_ASSET_PATH = `${import.meta.env.BASE_URL}assets/aistudio/ASSET_INVENTORY_e79f7d87`;

function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.replace(/\u00A0/g, ' ').trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.replace(/\u00A0/g, ' ').trim());
      matrix.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.replace(/\u00A0/g, ' ').trim());
      matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\u00A0/g, ' ').trim());
    matrix.push(row);
  }
  return matrix;
}

function normalizeBranch(raw: string): { canonical: string; tag: string; rawLabel: string } {
  const upper = raw.replace(/\s+/g, ' ').trim().toUpperCase();
  if (upper === 'CONCHU') return { canonical: 'Conchu', tag: 'CON', rawLabel: 'Conchu' };
  if (upper === 'TANZA MAIN' || upper === 'TANZA') {
    return { canonical: 'Main', tag: 'TAN', rawLabel: 'Tanza Main' };
  }
  if (upper === 'JACK' || upper === 'JACK BUILDING') {
    return { canonical: 'Jack Building', tag: 'JCK', rawLabel: 'Jack Building' };
  }
  return {
    canonical: raw.trim() || 'Main',
    tag: 'INV',
    rawLabel: raw.trim() || 'Main',
  };
}

function mapCategory(raw: string): { category: AssetCategory; label: string } {
  const upper = raw.replace(/\s+/g, ' ').trim().toUpperCase();
  if (upper.includes('PRINT')) return { category: 'Printer', label: 'Printer' };
  if (upper.includes('COMPUTER')) return { category: 'Computer', label: 'Computer' };
  if (upper.includes('STORAGE')) return { category: 'Peripherals', label: 'Storage Drive' };
  if (upper.includes('INTERNAL MEMORY') || upper.includes('MEMORY')) {
    return { category: 'Peripherals', label: 'Internal Memory' };
  }
  if (upper.includes('TOOL')) return { category: 'Peripherals', label: 'Tools' };
  if (upper.includes('CUNSUM') || upper.includes('CONSUM')) {
    return { category: 'Peripherals', label: 'Consumables' };
  }
  return { category: 'Peripherals', label: 'Peripherals' };
}

function mapCondition(raw: string): AssetCondition {
  const upper = raw.trim().toUpperCase();
  if (upper === 'FAIR') return 'FAIR';
  if (upper === 'POOR') return 'POOR';
  if (upper === 'BAD') return 'BAD';
  return 'GOOD';
}

function mapOperationalStatus(rawStatus: string, condition: AssetCondition): {
  status: OperationalStatus;
  rawLabel: string;
} {
  const upper = rawStatus.replace(/\s+/g, ' ').trim().toUpperCase();
  if (upper === 'USABLE' || upper === 'OPERATIONAL') {
    return { status: 'OPERATIONAL', rawLabel: 'Usable' };
  }
  if (upper.includes('DISPOSAL')) {
    return { status: 'RETIRED', rawLabel: 'For Disposal' };
  }
  if (upper.includes('DEFFECT') || upper.includes('DEFECT') || upper.includes('NOT WORKING')) {
    return {
      status: 'DOWN',
      rawLabel: upper.includes('NOT WORKING') ? 'Not Working' : 'Defective',
    };
  }
  if (condition === 'BAD') return { status: 'DOWN', rawLabel: '' };
  if (condition === 'POOR') return { status: 'DEGRADED', rawLabel: '' };
  return { status: 'OPERATIONAL', rawLabel: '' };
}

function extractIssuedTo(boundTo: string, remarks: string): string {
  const bound = boundTo.trim();
  const rem = remarks.trim();
  const issuedMatch = rem.match(/issued\s+to\s+([^/;,]+)/i);
  if (issuedMatch && issuedMatch[1]?.trim()) {
    const person = issuedMatch[1].trim();
    return bound ? `${person} (${bound})` : person;
  }
  return bound;
}

function normalizeToken(val: string | undefined): string {
  return String(val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function isCustomPhoto(url: string | undefined): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed || trimmed.toUpperCase() === 'N/A') return false;
  if (trimmed.startsWith('data:image/')) return true;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return !trimmed.includes('assets/aistudio/');
  }
  return false;
}

function assetsDiffer(a: Asset, b: Asset): boolean {
  return (
    a.equipmentName !== b.equipmentName ||
    a.assetCode !== b.assetCode ||
    a.serialNumber !== b.serialNumber ||
    a.category !== b.category ||
    a.brand !== b.brand ||
    a.model !== b.model ||
    a.specification !== b.specification ||
    a.branchLocation !== b.branchLocation ||
    a.assignedTo !== b.assignedTo ||
    a.condition !== b.condition ||
    a.operationalStatus !== b.operationalStatus ||
    a.notes !== b.notes ||
    a.photoUrl !== b.photoUrl
  );
}

export function parseAssetInventoryCsvText(rawText: string): Asset[] {
  const matrix = parseCsvMatrix(rawText);
  if (matrix.length === 0) return [];

  let headerIdx = -1;
  for (let i = 0; i < Math.min(10, matrix.length); i++) {
    const joined = matrix[i].join(' ').toLowerCase();
    if (joined.includes('item name') && joined.includes('branch location')) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const headers = matrix[headerIdx].map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  );
  const col = (matchers: string[]): number =>
    headers.findIndex((h) => matchers.some((m) => h === m || h.includes(m)));

  const qtyIdx = col(['inventory quantity', 'quantity', 'qty']);
  const condIdx = col(['condition']);
  const nameIdx = col(['item name', 'description']);
  const catIdx = col(['category']);
  const branchIdx = col(['branch location', 'branch']);
  const specIdx = col(['specsification', 'specification', 'spec']);
  const serialIdx = col(['serial number', 'serial']);
  const codeIdx = col(['asset code', 'code']);
  const brandIdx = col(['brand']);
  const modelIdx = col(['model']);
  const boundIdx = col(['bound to', 'bound']);
  const statusIdx = col(['status']);
  const remarksIdx = col(['remarks', 'notes']);

  const assets: Asset[] = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || !row.some((cell) => cell.length > 0)) continue;

    const get = (idx: number) => (idx >= 0 ? (row[idx] || '').trim() : '');
    const qtyRaw = Number(get(qtyIdx)) || 1;
    const rawName = get(nameIdx);
    const rawAssetCode = get(codeIdx);
    const rawSerial = get(serialIdx);
    if (!rawName && !rawAssetCode && !rawSerial) continue;

    const branch = normalizeBranch(get(branchIdx));
    const cat = mapCategory(get(catIdx));
    const condition = mapCondition(get(condIdx));
    const rawStatus = get(statusIdx);
    const op = mapOperationalStatus(rawStatus, condition);
    const rawSpec = get(specIdx);
    const rawBrand = get(brandIdx);
    const rawModel = get(modelIdx);
    const rawBound = get(boundIdx);
    const rawRemarks = get(remarksIdx);

    const rowSeq = r - headerIdx;
    const paddedSeq = String(rowSeq).padStart(3, '0');
    const resolvedCode = rawAssetCode || `INV-${branch.tag}-${paddedSeq}`;
    const resolvedName = rawName || 'Unnamed Equipment';

    const resolvedCategory = classifyAssetCategory(
      {
        equipmentName: resolvedName,
        assetCode: resolvedCode,
        brand: rawBrand || 'N/A',
        model: rawModel || 'N/A',
        specification: rawSpec,
      },
      get(catIdx)
    ).category;

    const specParts = [
      rawSpec,
      cat.label !== resolvedCategory && cat.label !== 'Peripherals'
        ? `Type: ${cat.label}`
        : '',
      qtyRaw > 1 ? `Qty: ${qtyRaw}` : '',
    ].filter(Boolean);

    const noteParts = [
      branch.rawLabel !== branch.canonical ? `Branch: ${branch.rawLabel}` : '',
      op.rawLabel ? `Sheet Status: ${op.rawLabel}` : '',
      rawBound ? `Bound To: ${rawBound}` : '',
      rawRemarks,
    ].filter(Boolean);

    const draft: Asset = {
      id: `inv-${branch.tag.toLowerCase()}-${paddedSeq}`,
      equipmentName: resolvedName,
      assetCode: resolvedCode,
      serialNumber: rawSerial || 'N/A',
      category: resolvedCategory,
      brand: rawBrand || 'N/A',
      model: rawModel || 'N/A',
      specification: specParts.join(' · '),
      branchLocation: branch.canonical,
      assignedTo: extractIssuedTo(rawBound, rawRemarks),
      condition,
      operationalStatus: op.status,
      lastMaintenanceDate: '',
      notes: noteParts.join(' · '),
      photoUrl: 'N/A',
    };

    assets.push({
      ...draft,
      photoUrl: matchHardwarePhotoLocally(draft).photoUrl,
    });
  }

  return assets;
}

export async function fetchSeedAssetInventory(): Promise<Asset[]> {
  const res = await fetch(ASSET_INVENTORY_ASSET_PATH);
  if (!res.ok) {
    throw new Error(`Failed to fetch asset inventory CSV (${res.status})`);
  }
  const text = await res.text();
  return parseAssetInventoryCsvText(text);
}

export function mergeAssetInventoryRows(
  existing: Asset[],
  incoming: Asset[]
): { assets: Asset[]; addedCount: number; updatedCount: number; changed: boolean } {
  const next = [...existing];
  const claimedIndices = new Set<number>();
  let addedCount = 0;
  let updatedCount = 0;

  for (const item of incoming) {
    let idx = next.findIndex((a) => a.id === item.id);

    if (idx < 0 && !item.assetCode.startsWith('INV-')) {
      const codeKey = normalizeToken(item.assetCode);
      const nameKey = normalizeToken(item.equipmentName);
      if (codeKey) {
        // Prefer exact code + matching name, then unclaimed exact code
        idx = next.findIndex(
          (a, i) =>
            !claimedIndices.has(i) &&
            normalizeToken(a.assetCode) === codeKey &&
            normalizeToken(a.equipmentName) === nameKey
        );
        if (idx < 0) {
          idx = next.findIndex(
            (a, i) =>
              !claimedIndices.has(i) &&
              normalizeToken(a.assetCode) === codeKey
          );
        }
      }
    }

    if (idx >= 0) {
      claimedIndices.add(idx);
      const prev = next[idx];
      const merged: Asset = {
        ...prev,
        equipmentName: item.equipmentName || prev.equipmentName,
        assetCode:
          item.assetCode && !item.assetCode.startsWith('INV-')
            ? item.assetCode
            : prev.assetCode || item.assetCode,
        serialNumber:
          item.serialNumber && item.serialNumber !== 'N/A'
            ? item.serialNumber
            : prev.serialNumber || 'N/A',
        category: item.category,
        brand:
          item.brand && item.brand !== 'N/A' ? item.brand : prev.brand || 'N/A',
        model:
          item.model && item.model !== 'N/A' ? item.model : prev.model || 'N/A',
        specification: item.specification || prev.specification,
        branchLocation: item.branchLocation || prev.branchLocation,
        assignedTo: item.assignedTo || prev.assignedTo,
        condition: item.condition,
        operationalStatus: item.operationalStatus,
        lastMaintenanceDate: prev.lastMaintenanceDate || '',
        notes: item.notes || prev.notes,
        photoUrl: isCustomPhoto(prev.photoUrl) ? prev.photoUrl : item.photoUrl,
      };
      if (assetsDiffer(prev, merged)) {
        next[idx] = merged;
        updatedCount += 1;
      }
    } else {
      next.push(item);
      claimedIndices.add(next.length - 1);
      addedCount += 1;
    }
  }

  return {
    assets: next,
    addedCount,
    updatedCount,
    changed: addedCount > 0 || updatedCount > 0,
  };
}
