import type {
  AnyDeskEntry,
  Asset,
  AssetCategory,
  AssetCondition,
  CctvEntry,
  DisposalKeepItem,
  DisposalStatus,
  HelpdeskMonthRow,
  HelpdeskPersonnelCount,
  HelpdeskTicket,
  HelpdeskTicketStatus,
  HelpdeskYearReport,
  MaintenanceChecklistItem,
  MaintenanceStatus,
  MaintenanceTask,
  OperationalStatus,
  Quarter,
  RadioEntry,
  SparePartRequest,
  Technician,
  VoucherDeviceType,
  VoucherStatus,
  WifiAuthorizedDevice,
  WifiVoucher,
} from '../types/cmms.ts';
import { matchHardwarePhotoLocally } from './assetPhotos.ts';
import { classifyAssetCategory } from './assetCategorizer.ts';
import { generateUid, pickField } from './csv.ts';

export type ResolvedSyncModule =
  | 'assets'
  | 'maintenance'
  | 'helpdesk'
  | 'helpdeskReports'
  | 'spareParts'
  | 'disposal'
  | 'anydesk'
  | 'cctv'
  | 'radio'
  | 'wifiDevices'
  | 'wifiVouchers';

export interface SheetSyncInput {
  moduleTarget?: string;
  sheetName?: string;
  sheetUrl?: string;
  rows?: Record<string, string>[];
  csvText?: string;
}

export interface SheetSyncResult {
  nextPayload: Record<string, unknown>;
  moduleResolved: ResolvedSyncModule;
  processed: number;
  created: number;
  updated: number;
  summary: string;
}

const MONTHS_ORDER = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_SET = new Set(MONTHS_ORDER.map((m) => m.toLowerCase()));

const VALID_CONDITIONS = new Set<AssetCondition>(['GOOD', 'FAIR', 'POOR', 'BAD']);
const VALID_OP_STATUS = new Set<OperationalStatus>([
  'OPERATIONAL',
  'DEGRADED',
  'DOWN',
  'MAINTENANCE',
  'RETIRED',
]);
const VALID_QUARTERS = new Set<Quarter>(['Q1', 'Q2', 'Q3', 'Q4']);
const VALID_TECHNICIANS: Technician[] = ['Mac', 'Francis', 'Vhon'];

const DEFAULT_CHECKLIST_TEMPLATE: MaintenanceChecklistItem[] = [
  { itemNo: 1, section: 'GENERAL MAINTENANCE', label: 'BLOWER / CLEAN SYSTEM UNIT', checked: false, remarks: '' },
  { itemNo: 2, section: 'GENERAL MAINTENANCE', label: 'WIPE MONITOR, KEYBOARD, MOUSE & CASING', checked: false, remarks: '' },
  { itemNo: 3, section: 'GENERAL MAINTENANCE', label: 'CHECK POWER & DISPLAY CABLES', checked: false, remarks: '' },
  { itemNo: 4, section: 'SECURITY MAINTENANCE', label: 'CHECK WINDOWS DEFENDER / ANTIVIRUS STATUS', checked: false, remarks: '' },
  { itemNo: 5, section: 'SECURITY MAINTENANCE', label: 'VERIFY USER ACCOUNT & PASSWORD POLICY', checked: false, remarks: '' },
  { itemNo: 6, section: 'HARDWARE MAINTENANCE', label: 'CHECK COOLING FANS & THERMAL CONDITION', checked: false, remarks: '' },
  { itemNo: 7, section: 'HARDWARE MAINTENANCE', label: 'CHECK STORAGE HEALTH & FREE DISK SPACE', checked: false, remarks: '' },
  { itemNo: 8, section: 'HARDWARE MAINTENANCE', label: 'CHECK RAM & PERIPHERALS FUNCTIONALITY', checked: false, remarks: '' },
  { itemNo: 9, section: 'SOFTWARE MAINTENANCE', label: 'CHECK OS & DRIVER UPDATES', checked: false, remarks: '' },
  { itemNo: 10, section: 'SOFTWARE MAINTENANCE', label: 'TEST PRINTING & NETWORK CONNECTION', checked: false, remarks: '' },
];

function normalizeKey(v: string | undefined): string {
  return String(v || '').trim().toLowerCase();
}

function normalizeHeaderSet(headers: string[]): Set<string> {
  return new Set(headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, '')));
}

function normalizeBranchForHelpdesk(raw: string): string {
  const upper = (raw || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!upper) return '';
  if (upper === 'TANZA' || upper === 'TANZA WAREHOUSE' || upper === 'AMAYA') return 'TANZA WAREHOUSE';
  if (upper === 'JACK' || upper === 'JACK BUILDING') return 'JACK BUILDING';
  if (upper === 'CONCHU' || upper === 'CONCHU WAREHOUSE' || upper === 'MAIN') return 'CONCHU WAREHOUSE';
  if (upper.startsWith('BACOOR') || upper === 'TRISTELLAR BACOOR') return 'TRISTELLAR BACOOR';
  if (upper.startsWith('CATTALEY')) return 'CATTALEYA';
  return upper;
}

function fixYearTypo(raw: string): string {
  return String(raw || '').replace(/\b20226\b/g, '2026').trim();
}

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
  return matrix.filter((r) => r.some((cell) => cell.length > 0));
}

function parseHelpdeskMonitoringMatrixCsv(csvText: string): HelpdeskYearReport[] | null {
  const lines = parseCsvMatrix(csvText);
  if (lines.length === 0) return null;

  const preview = lines
    .slice(0, 20)
    .map((r) => r.join(' ').toLowerCase())
    .join(' ');
  const looksLikeMatrix =
    preview.includes('monthly status monitoring') ||
    (preview.includes('done / resolved') && preview.includes('overall') && preview.includes('month'));
  if (!looksLikeMatrix) return null;

  interface RawBlock {
    months: Map<string, HelpdeskMonthRow>;
    year: number | null;
    personnels: HelpdeskPersonnelCount[];
  }

  const blocks: RawBlock[] = [];
  let current: RawBlock | null = null;
  let inPersonnelSection = false;
  let monthColIdx = 1;
  let doneColIdx = 2;
  let pendingColIdx = 3;
  let ongoingColIdx = 4;

  for (const row of lines) {
    const foundMonthIdx = row.findIndex((c) => c.trim().toLowerCase() === 'month');
    if (foundMonthIdx >= 0) {
      if (current && current.months.size > 0) {
        blocks.push(current);
      }
      monthColIdx = foundMonthIdx;
      doneColIdx = foundMonthIdx + 1;
      pendingColIdx = foundMonthIdx + 2;
      ongoingColIdx = foundMonthIdx + 3;
      current = {
        months: new Map(),
        year: null,
        personnels: [],
      };
      inPersonnelSection = false;
      continue;
    }

    if (!current) continue;

    const monthCell = (row[monthColIdx] || '').trim();
    const monthLower = monthCell.toLowerCase();
    if (MONTH_SET.has(monthLower)) {
      const canonicalMonth = MONTHS_ORDER.find((m) => m.toLowerCase() === monthLower)!;
      current.months.set(canonicalMonth, {
        month: canonicalMonth,
        doneResolved: Math.max(0, Number(row[doneColIdx]) || 0),
        pending: Math.max(0, Number(row[pendingColIdx]) || 0),
        onGoing: Math.max(0, Number(row[ongoingColIdx]) || 0),
      });
    }

    // Look for OVERALL / Personnels block anywhere to the right of ongoingColIdx
    for (let c = ongoingColIdx + 1; c < row.length; c++) {
      const cell = (row[c] || '').trim();
      const lower = cell.toLowerCase();
      if (!cell) continue;
      if (lower === 'overall') {
        const y = Number((row[c + 2] || row[c + 1] || '').trim());
        if (Number.isFinite(y) && y >= 2000 && y <= 2100) {
          current.year = y;
        }
        inPersonnelSection = false;
        break;
      }
      if (lower.startsWith('personnel')) {
        inPersonnelSection = true;
        break;
      }
      if (inPersonnelSection && /^\d+$/.test((row[c + 1] || '').trim())) {
        current.personnels.push({
          id: generateUid('hp'),
          name: cell,
          count: Math.max(0, Number(row[c + 1]) || 0),
        });
        break;
      }
    }
  }

  if (current && current.months.size > 0) {
    blocks.push(current);
  }
  if (blocks.length === 0) return null;

  const results: HelpdeskYearReport[] = blocks.map((blk, idx) => {
    const year = blk.year ?? 2022 + idx;
    return {
      year,
      months: MONTHS_ORDER.map(
        (m) => blk.months.get(m) ?? { month: m, doneResolved: 0, pending: 0, onGoing: 0 }
      ),
      personnels: blk.personnels.map((p, pIdx) => ({
        ...p,
        id: `hp-${year}-${pIdx + 1}`,
      })),
    };
  });

  return results.sort((a, b) => b.year - a.year);
}

function parseCsvWithBannerDetection(csvText: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return { headers: [], rows: [] };

  const headerKeywords = [
    '#',
    'date',
    'branch',
    'department',
    'description',
    'concern',
    'asset',
    'equipment',
    'item name',
    'serial',
    'model',
    'brand',
    'category',
    'status',
    'actual date',
    'quarter',
    'technician',
    'anydesk',
    'camera',
    'callsign',
    'voucher',
  ];

  let headerIdx = 0;
  let bestScore = -1;
  const searchLimit = Math.min(12, matrix.length - 1);
  for (let i = 0; i < searchLimit; i++) {
    const nonEmpty = matrix[i].filter((c) => c.trim().length > 0);
    if (nonEmpty.length < 3) continue;
    const joined = nonEmpty.join(' ').toLowerCase();
    let keywordHits = 0;
    for (const kw of headerKeywords) {
      if (joined.includes(kw)) keywordHits += 1;
    }
    const score = keywordHits * 10 + nonEmpty.length;
    if (score > bestScore) {
      bestScore = score;
      headerIdx = i;
    }
  }

  const headers = matrix[headerIdx].map((h, idx) => h || `Column_${idx + 1}`);
  const rows = matrix
    .slice(headerIdx + 1)
    .map((r) => {
      const record: Record<string, string> = {};
      headers.forEach((header, idx) => {
        record[header] = r[idx] ?? '';
      });
      return record;
    })
    .filter((r) => Object.values(r).some((v) => String(v || '').trim() !== ''));

  return { headers, rows };
}

function resolveModuleTarget(
  requested: string | undefined,
  sheetName: string | undefined,
  headers: string[]
): ResolvedSyncModule {
  const req = String(requested || '').trim().toLowerCase();
  const hSet = normalizeHeaderSet(headers);
  const tab = String(sheetName || '').trim().toLowerCase();

  if (req === 'helpdesk') return 'helpdesk';
  if (req === 'maintenance' || req === 'pm') return 'maintenance';
  if (req === 'assets' || req === 'asset') return 'assets';
  if (req === 'parts' || req === 'spareparts') {
    return hSet.has('requestquantity') || hSet.has('stockleft') || hSet.has('fromjack')
      ? 'spareParts'
      : hSet.has('turnoverdate') || hSet.has('assettag') || hSet.has('frombranch')
      ? 'disposal'
      : 'spareParts';
  }
  if (req === 'disposal') return 'disposal';
  if (req === 'comms') {
    if (hSet.has('anydeskid') || hSet.has('serverorpcname')) return 'anydesk';
    if (hSet.has('camerano') || hSet.has('ipaddress')) return 'cctv';
    if (hSet.has('callsign') || hSet.has('channelno') || hSet.has('channel')) return 'radio';
    if (hSet.has('allowedqty') || hSet.has('devicebreakdown')) return 'wifiDevices';
    if (hSet.has('vouchercode') || hSet.has('voucher')) return 'wifiVouchers';
    if (tab.includes('cctv')) return 'cctv';
    if (tab.includes('radio')) return 'radio';
    if (tab.includes('voucher') || tab.includes('wifi')) return 'wifiVouchers';
    return 'anydesk';
  }

  if (
    hSet.has('ticketno') ||
    hSet.has('detailsofnarration') ||
    hSet.has('natureofwork') ||
    hSet.has('attendedby') ||
    hSet.has('descriptionconcern') ||
    tab.includes('helpdesk') ||
    tab.includes('ticket')
  ) {
    return 'helpdesk';
  }
  if (
    hSet.has('quarter') ||
    hSet.has('pmstatus') ||
    hSet.has('scheduleddate') ||
    hSet.has('actualdate') ||
    hSet.has('assetgroup') ||
    tab.includes('maintenance') ||
    tab.includes('pm')
  ) {
    return 'maintenance';
  }
  if (hSet.has('anydeskid') || hSet.has('serverorpcname') || tab.includes('anydesk')) {
    return 'anydesk';
  }
  if (hSet.has('camerano') || hSet.has('ipaddress') || tab.includes('cctv')) {
    return 'cctv';
  }
  if (hSet.has('callsign') || tab.includes('radio')) {
    return 'radio';
  }
  if (hSet.has('vouchercode') || tab.includes('voucher')) {
    return 'wifiVouchers';
  }
  if (hSet.has('allowedqty') || hSet.has('devicebreakdown')) {
    return 'wifiDevices';
  }
  if (hSet.has('requestquantity') || hSet.has('stockleft') || tab.includes('spare')) {
    return 'spareParts';
  }
  if (hSet.has('turnoverdate') || hSet.has('endbranch') || tab.includes('disposal')) {
    return 'disposal';
  }
  return 'assets';
}

function parseRowsFromInput(input: SheetSyncInput): {
  headers: string[];
  rows: Record<string, string>[];
} {
  if (Array.isArray(input.rows) && input.rows.length > 0) {
    const cleanRows = input.rows
      .filter((r) => r && typeof r === 'object')
      .map((r) => {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(r)) {
          out[String(k)] = v === null || v === undefined ? '' : String(v).trim();
        }
        return out;
      })
      .filter((r) => Object.values(r).some((v) => v.length > 0));
    const headers = cleanRows.length > 0 ? Object.keys(cleanRows[0]) : [];
    return { headers, rows: cleanRows };
  }

  if (typeof input.csvText === 'string' && input.csvText.trim()) {
    return parseCsvWithBannerDetection(input.csvText);
  }

  return { headers: [], rows: [] };
}

export function applySheetRowsToCmmsPayload(
  currentPayload: Record<string, unknown>,
  input: SheetSyncInput
): SheetSyncResult {
  // Check first if csvText is a Monthly Status Monitoring summary matrix (2022–2026)
  if (typeof input.csvText === 'string' && input.csvText.trim()) {
    const matrixReports = parseHelpdeskMonitoringMatrixCsv(input.csvText);
    if (matrixReports && matrixReports.length > 0) {
      const existingReports = Array.isArray(currentPayload.helpdeskReports)
        ? ([...currentPayload.helpdeskReports] as HelpdeskYearReport[])
        : [];
      const byYear = new Map<number, HelpdeskYearReport>();
      for (const r of existingReports) {
        if (r && Number.isFinite(Number(r.year))) {
          byYear.set(Number(r.year), r);
        }
      }

      let created = 0;
      let updated = 0;
      for (const incoming of matrixReports) {
        if (byYear.has(incoming.year)) {
          updated += 1;
        } else {
          created += 1;
        }
        byYear.set(incoming.year, incoming);
      }

      const mergedReports = Array.from(byYear.values()).sort((a, b) => b.year - a.year);
      const nextPayload: Record<string, unknown> = {
        ...currentPayload,
        helpdeskReports: mergedReports,
        updatedAt: new Date().toISOString(),
      };

      if (Array.isArray(nextPayload.googleSheetLinks) && input.sheetUrl) {
        const syncTime = new Date().toISOString();
        const msg = `${matrixReports.length} annual Helpdesk report(s) synced`;
        nextPayload.googleSheetLinks = (
          nextPayload.googleSheetLinks as Array<Record<string, unknown>>
        ).map((link) => {
          const linkUrl = String(link.url || '');
          const id = linkUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '';
          if (linkUrl === input.sheetUrl || (id && input.sheetUrl?.includes(id))) {
            return { ...link, lastSyncedAt: syncTime, lastSyncSummary: msg };
          }
          return link;
        });
      }

      const latest = matrixReports[0];
      const latestTotal = latest
        ? latest.months.reduce((s, m) => s + m.doneResolved + m.pending + m.onGoing, 0)
        : 0;
      return {
        nextPayload,
        moduleResolved: 'helpdeskReports',
        processed: matrixReports.length,
        created,
        updated,
        summary: `Synced ${matrixReports.length} annual Helpdesk summary block(s) (${latest?.year}: ${latestTotal} total).`,
      };
    }
  }

  const { headers, rows } = parseRowsFromInput(input);
  if (rows.length === 0) {
    throw new Error('No non-empty spreadsheet rows found to sync.');
  }

  const target = resolveModuleTarget(input.moduleTarget, input.sheetName, headers);
  const nextPayload: Record<string, unknown> = {
    ...currentPayload,
    updatedAt: new Date().toISOString(),
  };

  let created = 0;
  let updated = 0;

  if (target === 'assets') {
    const existingAssets = Array.isArray(currentPayload.assets)
      ? ([...currentPayload.assets] as Asset[])
      : [];
    const byCode = new Map<string, number>();
    const bySerial = new Map<string, number>();
    existingAssets.forEach((a, idx) => {
      if (a.assetCode) byCode.set(normalizeKey(a.assetCode), idx);
      if (a.serialNumber) bySerial.set(normalizeKey(a.serialNumber), idx);
    });

    for (const row of rows) {
      const equipmentName = pickField(row, [
        'Equipment Name',
        'ITEM NAME / DESCRIPTION',
        'Item Name',
        'Equipment',
        'Name',
        'Asset Name',
      ]);
      const assetCode = pickField(row, ['Asset Code', 'Code', 'Asset Tag', 'Tag']);
      const serialNumber = pickField(row, ['Serial Number', 'Serial No', 'Serial', 'SN']);
      if (!equipmentName && !assetCode && !serialNumber) continue;

      const matchIdx =
        (assetCode ? byCode.get(normalizeKey(assetCode)) : undefined) ??
        (serialNumber ? bySerial.get(normalizeKey(serialNumber)) : undefined);
      const prev = matchIdx !== undefined ? existingAssets[matchIdx] : undefined;

      const rawCat = pickField(row, ['Category', 'ASSET GROUP', 'Type']);
      const brandPreview = pickField(row, ['Brand', 'Manufacturer']);
      const modelPreview = pickField(row, ['Model']);
      const specPreview = pickField(row, ['Specification', 'Specs', 'Spec']);
      const category: AssetCategory = classifyAssetCategory(
        {
          equipmentName: equipmentName || prev?.equipmentName || '',
          assetCode: assetCode || prev?.assetCode || '',
          brand: brandPreview || prev?.brand || '',
          model: modelPreview || prev?.model || '',
          specification: specPreview || prev?.specification || '',
          category: prev?.category,
        },
        rawCat
      ).category;

      const rawCond = pickField(row, ['Condition']).toUpperCase() as AssetCondition;
      const condition: AssetCondition = VALID_CONDITIONS.has(rawCond)
        ? rawCond
        : prev?.condition || 'GOOD';

      const rawOpRaw = pickField(row, ['Operational Status', 'Op Status', 'Status']).toUpperCase();
      const rawOp = (
        rawOpRaw === 'USABLE'
          ? 'OPERATIONAL'
          : rawOpRaw.includes('DISPOSAL')
          ? 'RETIRED'
          : rawOpRaw.includes('DEFFECT') ||
            rawOpRaw.includes('DEFECT') ||
            rawOpRaw.includes('NOT WORKING')
          ? 'DOWN'
          : rawOpRaw
      ) as OperationalStatus;
      const operationalStatus: OperationalStatus = VALID_OP_STATUS.has(rawOp)
        ? rawOp
        : !rawOpRaw && condition === 'BAD'
        ? 'DOWN'
        : !rawOpRaw && condition === 'POOR'
        ? 'DEGRADED'
        : prev?.operationalStatus || 'OPERATIONAL';

      const brand = pickField(row, ['Brand', 'Manufacturer']) || prev?.brand || '';
      const model = pickField(row, ['Model']) || prev?.model || '';
      const specification =
        pickField(row, ['Specification', 'SPECSIFICATION', 'Specs', 'Spec']) ||
        prev?.specification ||
        '';
      const notes = pickField(row, ['Notes / Remarks', 'Notes', 'Remarks']) || prev?.notes || '';
      const rawPhoto = pickField(row, ['Photo URL', 'Photo', 'Image URL']);
      const rawBranch = pickField(row, ['Branch Location', 'Branch', 'Location']);
      const rawBranchUpper = rawBranch.replace(/\s+/g, ' ').trim().toUpperCase();
      const normalizedBranch =
        rawBranchUpper === 'CONCHU'
          ? 'Conchu'
          : rawBranchUpper === 'TANZA MAIN' || rawBranchUpper === 'TANZA'
          ? 'Main'
          : rawBranchUpper === 'JACK' || rawBranchUpper === 'JACK BUILDING'
          ? 'Jack Building'
          : rawBranch || prev?.branchLocation || 'Main';
      const resolvedName = equipmentName || prev?.equipmentName || 'Unnamed Equipment';
      const resolvedCode =
        assetCode || prev?.assetCode || `IMP-${Math.floor(10000 + Math.random() * 89999)}`;

      const merged: Asset = {
        id: prev?.id || generateUid('ast'),
        equipmentName: resolvedName,
        assetCode: resolvedCode,
        serialNumber: serialNumber || prev?.serialNumber || '',
        category,
        brand,
        model,
        specification,
        branchLocation: normalizedBranch,
        assignedTo:
          pickField(row, ['Assigned To / Bound To', 'Assigned To', 'Bound To', 'bound to', 'User']) ||
          prev?.assignedTo ||
          '',
        condition,
        operationalStatus,
        lastMaintenanceDate:
          fixYearTypo(pickField(row, ['Last Maintenance Date', 'Last PM', 'Actual Date'])) ||
          prev?.lastMaintenanceDate ||
          '',
        notes,
        photoUrl:
          rawPhoto ||
          prev?.photoUrl ||
          matchHardwarePhotoLocally({
            equipmentName: resolvedName,
            serialNumber: serialNumber || prev?.serialNumber || '',
            category,
            brand,
            model,
            specification,
            notes,
          }).photoUrl,
      };

      if (matchIdx !== undefined) {
        existingAssets[matchIdx] = merged;
        updated += 1;
      } else {
        existingAssets.push(merged);
        const newIdx = existingAssets.length - 1;
        byCode.set(normalizeKey(merged.assetCode), newIdx);
        if (merged.serialNumber) bySerial.set(normalizeKey(merged.serialNumber), newIdx);
        created += 1;
      }
    }

    nextPayload.assets = existingAssets;
  } else if (target === 'maintenance') {
    const existingTasks = Array.isArray(currentPayload.maintenanceTasks)
      ? ([...currentPayload.maintenanceTasks] as MaintenanceTask[])
      : [];
    const existingAssets = Array.isArray(currentPayload.assets)
      ? ([...currentPayload.assets] as Asset[])
      : [];

    const bySeq = new Map<string, number>();
    const byAssetQtrYear = new Map<string, number>();
    existingTasks.forEach((t, idx) => {
      if (t.seqNumber) bySeq.set(normalizeKey(t.seqNumber), idx);
      if (t.assetCode) {
        byAssetQtrYear.set(`${normalizeKey(t.assetCode)}|${t.quarter}|${t.year}`, idx);
      }
    });

    for (const row of rows) {
      const seqNumber = pickField(row, ['SEQ #', 'Seq', 'Sequence']);
      const assetCode = pickField(row, ['Asset Code', 'Code', 'Asset Tag']);
      const equipmentName = pickField(row, ['Equipment Name', 'ASSET NAME', 'Equipment', 'Name']);
      if (!seqNumber && !assetCode && !equipmentName) continue;

      const rawQ = pickField(row, ['Quarter', 'Qtr']).toUpperCase() as Quarter;
      const quarter: Quarter = VALID_QUARTERS.has(rawQ) ? rawQ : 'Q4';
      const parsedYear =
        Number(pickField(row, ['Year'])) ||
        Number((seqNumber || '').slice(0, 4)) ||
        new Date().getFullYear();
      const year = Number.isFinite(parsedYear) && parsedYear > 1990 ? parsedYear : new Date().getFullYear();

      const matchIdx =
        (seqNumber ? bySeq.get(normalizeKey(seqNumber)) : undefined) ??
        (assetCode ? byAssetQtrYear.get(`${normalizeKey(assetCode)}|${quarter}|${year}`) : undefined);
      const prev = matchIdx !== undefined ? existingTasks[matchIdx] : undefined;

      const matchedAsset = existingAssets.find(
        (a) =>
          (assetCode && normalizeKey(a.assetCode) === normalizeKey(assetCode)) ||
          (equipmentName && normalizeKey(a.equipmentName) === normalizeKey(equipmentName))
      );

      const rawTech = pickField(row, ['Technician', 'Tech', 'Assigned Tech', 'PERSONNELS']);
      const technician: Technician =
        VALID_TECHNICIANS.find((t) => t.toLowerCase() === rawTech.toLowerCase()) ||
        prev?.technician ||
        'Mac';

      const actualDate = fixYearTypo(pickField(row, ['Actual Date', 'ACTUAL DATE', 'Date Completed', 'Completed Date']));
      const scheduledDate =
        fixYearTypo(pickField(row, ['Scheduled Date', 'Schedule'])) ||
        actualDate ||
        prev?.scheduledDate ||
        new Date().toISOString().slice(0, 10);

      const rawStatus = pickField(row, ['PM Status', 'Status', 'STATUS']).toLowerCase();
      const status: MaintenanceStatus =
        rawStatus.includes('done') || rawStatus.includes('complete') || Boolean(actualDate)
          ? 'Done'
          : rawStatus.includes('pend')
          ? 'Pending'
          : prev?.status || 'Pending';

      const rawCond = pickField(row, ['Post-PM Condition', 'Condition']).toUpperCase() as AssetCondition;
      const resultCondition: AssetCondition = VALID_CONDITIONS.has(rawCond)
        ? rawCond
        : prev?.resultCondition || 'GOOD';

      const rawOp = pickField(row, ['Asset Operational Status', 'Operational Status']).toUpperCase() as OperationalStatus;
      const setAssetStatusTo: OperationalStatus = VALID_OP_STATUS.has(rawOp)
        ? rawOp
        : prev?.setAssetStatusTo || 'OPERATIONAL';

      const merged: MaintenanceTask = {
        id: prev?.id || generateUid('pm'),
        assetId: prev?.assetId || matchedAsset?.id || '',
        assetCode: assetCode || prev?.assetCode || matchedAsset?.assetCode || 'UNASSIGNED',
        equipmentName: equipmentName || prev?.equipmentName || matchedAsset?.equipmentName || 'Equipment Unit',
        branchLocation:
          pickField(row, ['Branch Location', 'Location', 'Branch']) ||
          prev?.branchLocation ||
          matchedAsset?.branchLocation ||
          'Main',
        seqNumber: seqNumber || prev?.seqNumber || `${year}4TH-${String(existingTasks.length + 1).padStart(2, '0')}`,
        formCode: prev?.formCode || 'INF-SUP-PRMC-2025 / SUP-PRMC-2022-00',
        description:
          pickField(row, ['Description', 'ASSET DESCRIPTION']) ||
          prev?.description ||
          (matchedAsset ? `${matchedAsset.brand} ${matchedAsset.model}`.trim() : ''),
        incharge: pickField(row, ['Incharge', 'ASSIGNED TO']) || prev?.incharge || matchedAsset?.assignedTo || '',
        position: pickField(row, ['Position']) || prev?.position || '',
        department: pickField(row, ['Department']) || prev?.department || '',
        quarter,
        year,
        technician,
        scheduledDate,
        actualDate: actualDate || prev?.actualDate || '',
        status,
        checklistItems:
          prev?.checklistItems && prev.checklistItems.length > 0
            ? prev.checklistItems
            : DEFAULT_CHECKLIST_TEMPLATE.map((c) => ({ ...c, checked: status === 'Done' })),
        remarks: pickField(row, ['Technician Remarks', 'Remarks', 'Notes']) || prev?.remarks || '',
        resultCondition,
        setAssetStatusTo,
      };

      if (matchIdx !== undefined) {
        existingTasks[matchIdx] = merged;
        updated += 1;
      } else {
        existingTasks.push(merged);
        const newIdx = existingTasks.length - 1;
        if (merged.seqNumber) bySeq.set(normalizeKey(merged.seqNumber), newIdx);
        byAssetQtrYear.set(`${normalizeKey(merged.assetCode)}|${merged.quarter}|${merged.year}`, newIdx);
        created += 1;
      }

      if (status === 'Done' && merged.actualDate && merged.assetId) {
        const aIdx = existingAssets.findIndex((a) => a.id === merged.assetId);
        if (aIdx >= 0 && (!existingAssets[aIdx].lastMaintenanceDate || merged.actualDate > existingAssets[aIdx].lastMaintenanceDate)) {
          existingAssets[aIdx] = {
            ...existingAssets[aIdx],
            lastMaintenanceDate: merged.actualDate,
          };
        }
      }
    }

    nextPayload.maintenanceTasks = existingTasks;
    nextPayload.assets = existingAssets;
  } else if (target === 'helpdesk') {
    const existingTickets = Array.isArray(currentPayload.helpdeskTickets)
      ? ([...currentPayload.helpdeskTickets] as HelpdeskTicket[])
      : [];
    const byTicketNo = new Map<number, number>();
    const bySignature = new Map<string, number>();
    let maxNo = 0;

    existingTickets.forEach((t, idx) => {
      if (t.ticketNo > 0) {
        byTicketNo.set(t.ticketNo, idx);
        if (t.ticketNo > maxNo) maxNo = t.ticketNo;
      }
      bySignature.set(
        `${normalizeKey(t.date)}|${normalizeKey(t.branchLocation)}|${normalizeKey(t.description)}`,
        idx
      );
    });

    for (const row of rows) {
      const description = pickField(row, [
        'DESCRIPTION / CONCERN',
        'Description',
        'Concern',
        'Issue',
        'Problem',
      ]);
      const date = fixYearTypo(pickField(row, ['Date', 'DATE']));
      const branchLocation = normalizeBranchForHelpdesk(
        pickField(row, ['BRANCH/LOCATION', 'Branch Location', 'Branch', 'Location'])
      );
      if (!description && !branchLocation && !date) continue;

      const rawNo = Number(pickField(row, ['#', 'No', 'Ticket #', 'Ticket No']).replace(/[^0-9]/g, ''));
      const sig = `${normalizeKey(date)}|${normalizeKey(branchLocation)}|${normalizeKey(description)}`;
      const matchIdx =
        (Number.isFinite(rawNo) && rawNo > 0 ? byTicketNo.get(rawNo) : undefined) ??
        bySignature.get(sig);
      const prev = matchIdx !== undefined ? existingTickets[matchIdx] : undefined;

      const ticketNo =
        Number.isFinite(rawNo) && rawNo > 0 ? rawNo : prev?.ticketNo || ++maxNo;
      const rawStatus = (pickField(row, ['Status', 'STATUS']) || prev?.status || '').trim().toUpperCase();
      const status: HelpdeskTicketStatus =
        rawStatus.includes('ON-GOING') || rawStatus.includes('ON GOING') || rawStatus === 'ONGOING'
          ? 'ON-GOING'
          : rawStatus.includes('DONE') ||
            rawStatus.includes('RESOLVED') ||
            rawStatus.includes('CLOSE') ||
            rawStatus.includes('COMPLETE')
          ? 'DONE / RESOLVED'
          : 'PENDING';

      const merged: HelpdeskTicket = {
        id: prev?.id || generateUid('hdt'),
        ticketNo,
        date: date || prev?.date || '',
        branchLocation: branchLocation || prev?.branchLocation || '',
        department: pickField(row, ['Department', 'DEPARTMENT', 'Dept']) || prev?.department || '',
        description: description || prev?.description || '',
        notedBy: pickField(row, ['Noted By', 'NOTED BY', 'Noted']) || prev?.notedBy || '',
        dateStart:
          fixYearTypo(pickField(row, ['Date Start', 'DATE START', 'Start Date', 'Start'])) ||
          prev?.dateStart ||
          date,
        dateFinish:
          fixYearTypo(pickField(row, ['Date Finish', 'DATE FINISH', 'Finish Date', 'Finish'])) ||
          prev?.dateFinish ||
          '',
        attendedBy: pickField(row, ['Attended By', 'ATTENDED BY', 'Attended', 'Technician']) || prev?.attendedBy || '',
        detailsOfNarration:
          pickField(row, ['Details of Narration', 'DETAILS OF NARRATION', 'Narration', 'Details']) ||
          prev?.detailsOfNarration ||
          description,
        solution: pickField(row, ['Solution', 'SOLUTION', 'Resolution']) || prev?.solution || '',
        classification:
          pickField(row, ['Classification', 'CLASSIFICATION']) || prev?.classification || 'Software',
        category: pickField(row, ['Category', 'CATEGORY']) || prev?.category || 'BIS/APPS',
        natureOfWork: pickField(row, ['Nature of Work', 'NATURE OF WORK', 'Nature']) || prev?.natureOfWork || '',
        remarks: pickField(row, ['Remarks', 'REMARKS', 'Notes']) || prev?.remarks || '',
        status,
        cost: pickField(row, ['Cost', 'COST', 'Amount']) || prev?.cost || '',
      };

      if (matchIdx !== undefined) {
        existingTickets[matchIdx] = merged;
        updated += 1;
      } else {
        existingTickets.push(merged);
        const newIdx = existingTickets.length - 1;
        byTicketNo.set(merged.ticketNo, newIdx);
        bySignature.set(sig, newIdx);
        created += 1;
      }
    }

    nextPayload.helpdeskTickets = existingTickets;
  } else if (target === 'spareParts') {
    const existing = Array.isArray(currentPayload.spareParts)
      ? ([...currentPayload.spareParts] as SparePartRequest[])
      : [];
    const byKey = new Map<string, number>();
    existing.forEach((p, idx) => byKey.set(`${normalizeKey(p.item)}|${normalizeKey(p.type)}`, idx));

    for (const row of rows) {
      const item = pickField(row, ['Item', 'Part Name', 'Name']);
      if (!item) continue;
      const type = pickField(row, ['Type', 'Category']) || 'Hardware';
      const key = `${normalizeKey(item)}|${normalizeKey(type)}`;
      const matchIdx = byKey.get(key);
      const prev = matchIdx !== undefined ? existing[matchIdx] : undefined;

      const reqQtyRaw = pickField(row, ['Request Quantity', 'Req Qty', 'Qty']);
      const stockRaw = pickField(row, ['Stock Left', 'Stock']);
      const urgentRaw = pickField(row, ['Urgent', 'Is Urgent']).toLowerCase();
      const jackRaw = pickField(row, ['From Jack', 'Jack']).toLowerCase();

      const merged: SparePartRequest = {
        id: prev?.id || generateUid('sp'),
        item,
        type,
        description: pickField(row, ['Description', 'Specs']) || prev?.description || '',
        requestQuantity: reqQtyRaw ? Number(reqQtyRaw) || 1 : prev?.requestQuantity || 1,
        stockLeft: stockRaw !== '' ? Number(stockRaw) || 0 : prev?.stockLeft || 0,
        isUrgent: urgentRaw ? ['yes', 'true', '1', 'urgent'].includes(urgentRaw) : Boolean(prev?.isUrgent),
        fromJack: jackRaw ? ['yes', 'true', '1', 'jack'].includes(jackRaw) : Boolean(prev?.fromJack),
        notes: pickField(row, ['Notes', 'Remarks']) || prev?.notes || '',
      };

      if (matchIdx !== undefined) {
        existing[matchIdx] = merged;
        updated += 1;
      } else {
        existing.push(merged);
        byKey.set(key, existing.length - 1);
        created += 1;
      }
    }
    nextPayload.spareParts = existing;
  } else if (target === 'disposal') {
    const existing = Array.isArray(currentPayload.disposalItems)
      ? ([...currentPayload.disposalItems] as DisposalKeepItem[])
      : [];
    const byTag = new Map<string, number>();
    const bySig = new Map<string, number>();
    existing.forEach((d, idx) => {
      if (d.assetTag) byTag.set(normalizeKey(d.assetTag), idx);
      bySig.set(`${normalizeKey(d.model)}|${normalizeKey(d.fromBranch)}|${normalizeKey(d.turnoverDate)}`, idx);
    });

    for (const row of rows) {
      const model = pickField(row, ['Model', 'Item', 'Equipment']);
      const assetTag = pickField(row, ['Asset Tag', 'Asset Code', 'Tag']);
      if (!model && !assetTag) continue;
      const fromBranch = pickField(row, ['From Branch', 'Branch']) || 'Main';
      const turnoverDate = fixYearTypo(pickField(row, ['Turnover Date', 'Date'])) || new Date().toISOString().slice(0, 10);
      const sig = `${normalizeKey(model)}|${normalizeKey(fromBranch)}|${normalizeKey(turnoverDate)}`;
      const matchIdx = (assetTag ? byTag.get(normalizeKey(assetTag)) : undefined) ?? bySig.get(sig);
      const prev = matchIdx !== undefined ? existing[matchIdx] : undefined;

      const rawStatus = pickField(row, ['Status']).toLowerCase();
      const status: DisposalStatus = rawStatus.includes('keep')
        ? 'Keep'
        : rawStatus.includes('defect')
        ? 'Defective'
        : rawStatus.includes('dispos')
        ? 'For Disposal'
        : prev?.status || 'For Disposal';

      const merged: DisposalKeepItem = {
        id: prev?.id || generateUid('dk'),
        model: model || prev?.model || 'Unknown Model',
        brand: pickField(row, ['Brand']) || prev?.brand || '',
        status,
        fromBranch,
        assetTag: assetTag || prev?.assetTag || '',
        turnoverDate,
        department: pickField(row, ['Department', 'Dept']) || prev?.department || '',
        equipmentType: pickField(row, ['Equipment Type', 'Type']) || prev?.equipmentType || '',
        endBranch: pickField(row, ['End Branch', 'Destination']) || prev?.endBranch || '',
        assortedItem: pickField(row, ['Assorted Item', 'Accessories']) || prev?.assortedItem || '',
        qty: Number(pickField(row, ['Qty', 'Quantity'])) || prev?.qty || 1,
        area: pickField(row, ['Area', 'Location']) || prev?.area || '',
      };

      if (matchIdx !== undefined) {
        existing[matchIdx] = merged;
        updated += 1;
      } else {
        existing.push(merged);
        if (merged.assetTag) byTag.set(normalizeKey(merged.assetTag), existing.length - 1);
        bySig.set(sig, existing.length - 1);
        created += 1;
      }
    }
    nextPayload.disposalItems = existing;
  } else if (target === 'anydesk') {
    const existing = Array.isArray(currentPayload.anydeskEntries)
      ? ([...currentPayload.anydeskEntries] as AnyDeskEntry[])
      : [];
    const byId = new Map<string, number>();
    existing.forEach((a, idx) => byId.set(normalizeKey(a.anydeskId), idx));

    for (const row of rows) {
      const anydeskId = pickField(row, ['AnyDesk ID / Address', 'AnyDesk ID', 'ID']);
      if (!anydeskId) continue;
      const matchIdx = byId.get(normalizeKey(anydeskId));
      const prev = matchIdx !== undefined ? existing[matchIdx] : undefined;
      const cat = pickField(row, ['Category / Status', 'Category', 'Status']) || prev?.categoryStatus || 'Workstation';
      const favRaw = pickField(row, ['Favorite', 'Is Favorite']).toLowerCase();
      const merged: AnyDeskEntry = {
        id: prev?.id || generateUid('ad'),
        anydeskId,
        serverOrPcName: pickField(row, ['Server / PC Name', 'Name', 'Host']) || prev?.serverOrPcName || '',
        branchDescription: pickField(row, ['Branch Description', 'Description', 'Branch']) || prev?.branchDescription || '',
        categoryStatus: cat,
        isFavorite: favRaw ? ['yes', 'true', '1', 'favorite'].includes(favRaw) : Boolean(prev?.isFavorite),
      };
      if (matchIdx !== undefined) {
        existing[matchIdx] = merged;
        updated += 1;
      } else {
        existing.push(merged);
        byId.set(normalizeKey(anydeskId), existing.length - 1);
        created += 1;
      }
    }
    nextPayload.anydeskEntries = existing;
  } else if (target === 'cctv') {
    const existing = Array.isArray(currentPayload.cctvEntries)
      ? ([...currentPayload.cctvEntries] as CctvEntry[])
      : [];
    const byKey = new Map<string, number>();
    existing.forEach((c, idx) => byKey.set(`${normalizeKey(c.branch)}|${normalizeKey(c.cameraNo)}`, idx));

    for (const row of rows) {
      const cameraNo = pickField(row, ['Camera No', 'Camera', 'Cam']);
      const ipAddress = pickField(row, ['IP Address', 'IP']);
      if (!cameraNo && !ipAddress) continue;
      const branch = pickField(row, ['Branch']) || 'Conchu';
      const key = `${normalizeKey(branch)}|${normalizeKey(cameraNo)}`;
      const matchIdx = byKey.get(key);
      const prev = matchIdx !== undefined ? existing[matchIdx] : undefined;
      const merged: CctvEntry = {
        id: prev?.id || generateUid('cam'),
        branch,
        cameraNo: cameraNo || prev?.cameraNo || '',
        ipAddress: ipAddress || prev?.ipAddress || '',
        locationArea: pickField(row, ['Location / Area', 'Area', 'Location']) || prev?.locationArea || '',
        statusNotes: pickField(row, ['Ping / Status Notes', 'Status Notes', 'Notes']) || prev?.statusNotes || 'Online',
      };
      if (matchIdx !== undefined) {
        existing[matchIdx] = merged;
        updated += 1;
      } else {
        existing.push(merged);
        byKey.set(key, existing.length - 1);
        created += 1;
      }
    }
    nextPayload.cctvEntries = existing;
  } else if (target === 'radio') {
    const existing = Array.isArray(currentPayload.radioEntries)
      ? ([...currentPayload.radioEntries] as RadioEntry[])
      : [];
    const byKey = new Map<string, number>();
    existing.forEach((r, idx) => byKey.set(normalizeKey(r.callsign || r.personnelOrUnit), idx));

    for (const row of rows) {
      const callsign = pickField(row, ['Callsign']);
      const personnelOrUnit = pickField(row, ['Personnel / Unit', 'Personnel', 'Unit']);
      if (!callsign && !personnelOrUnit) continue;
      const key = normalizeKey(callsign || personnelOrUnit);
      const matchIdx = byKey.get(key);
      const prev = matchIdx !== undefined ? existing[matchIdx] : undefined;
      const merged: RadioEntry = {
        id: prev?.id || generateUid('rad'),
        personnelOrUnit: personnelOrUnit || prev?.personnelOrUnit || '',
        departmentRole: pickField(row, ['Department / Role', 'Department', 'Role']) || prev?.departmentRole || 'IT',
        callsign: callsign || prev?.callsign || '',
        channelNo: pickField(row, ['Channel #', 'Channel']) || prev?.channelNo || '',
        notes: pickField(row, ['Notes']) || prev?.notes || '',
      };
      if (matchIdx !== undefined) {
        existing[matchIdx] = merged;
        updated += 1;
      } else {
        existing.push(merged);
        byKey.set(key, existing.length - 1);
        created += 1;
      }
    }
    nextPayload.radioEntries = existing;
  } else if (target === 'wifiDevices') {
    const existing = Array.isArray(currentPayload.wifiAuthorizedDevices)
      ? ([...currentPayload.wifiAuthorizedDevices] as WifiAuthorizedDevice[])
      : [];
    const byEmp = new Map<string, number>();
    existing.forEach((d, idx) => byEmp.set(normalizeKey(d.employeeName), idx));

    for (const row of rows) {
      const employeeName = pickField(row, ['Employee Name', 'Name']);
      if (!employeeName) continue;
      const matchIdx = byEmp.get(normalizeKey(employeeName));
      const prev = matchIdx !== undefined ? existing[matchIdx] : undefined;
      const merged: WifiAuthorizedDevice = {
        id: prev?.id || generateUid('wad'),
        employeeName,
        allowedQty: Number(pickField(row, ['Allowed Qty', 'Qty'])) || prev?.allowedQty || 1,
        deviceBreakdown: pickField(row, ['Device Breakdown', 'Devices']) || prev?.deviceBreakdown || '',
        department: pickField(row, ['Department']) || prev?.department || '',
      };
      if (matchIdx !== undefined) {
        existing[matchIdx] = merged;
        updated += 1;
      } else {
        existing.push(merged);
        byEmp.set(normalizeKey(employeeName), existing.length - 1);
        created += 1;
      }
    }
    nextPayload.wifiAuthorizedDevices = existing;
  } else if (target === 'wifiVouchers') {
    const existing = Array.isArray(currentPayload.wifiVouchers)
      ? ([...currentPayload.wifiVouchers] as WifiVoucher[])
      : [];
    const byCode = new Map<string, number>();
    existing.forEach((v, idx) => byCode.set(normalizeKey(v.voucherCode), idx));

    for (const row of rows) {
      const voucherCode = pickField(row, ['Voucher Code', 'Code', 'Voucher']);
      if (!voucherCode) continue;
      const matchIdx = byCode.get(normalizeKey(voucherCode));
      const prev = matchIdx !== undefined ? existing[matchIdx] : undefined;
      const emp = pickField(row, ['Employee Name', 'Employee']) || prev?.employeeName || '';
      const rawStatus = pickField(row, ['Status']).toLowerCase();
      const status: VoucherStatus =
        rawStatus === 'expired'
          ? 'Expired'
          : rawStatus === 'used' || rawStatus === 'in use' || Boolean(emp)
          ? 'Used'
          : prev?.status || 'Available';
      const rawDevice = pickField(row, ['Device Type', 'Device']).toLowerCase();
      const deviceType: VoucherDeviceType = rawDevice.includes('company phone')
        ? 'Company Phone'
        : rawDevice.includes('personal')
        ? 'Personal Phone'
        : rawDevice.includes('tablet')
        ? 'Tablet'
        : rawDevice.includes('guest')
        ? 'Guest Device'
        : prev?.deviceType || 'Company Laptop';
      const merged: WifiVoucher = {
        id: prev?.id || generateUid('wv'),
        date: fixYearTypo(pickField(row, ['Date'])) || prev?.date || new Date().toISOString().slice(0, 10),
        voucherCode,
        employeeName: emp,
        employeeNumber: pickField(row, ['Employee #', 'Employee Number', 'Emp No']) || prev?.employeeNumber || '',
        deviceType,
        status,
      };
      if (matchIdx !== undefined) {
        existing[matchIdx] = merged;
        updated += 1;
      } else {
        existing.push(merged);
        byCode.set(normalizeKey(voucherCode), existing.length - 1);
        created += 1;
      }
    }
    nextPayload.wifiVouchers = existing;
  }

  if (Array.isArray(nextPayload.googleSheetLinks) && input.sheetUrl) {
    const syncTime = new Date().toISOString();
    const msg = `${created} added, ${updated} updated (${target})`;
    nextPayload.googleSheetLinks = (nextPayload.googleSheetLinks as Array<Record<string, unknown>>).map(
      (link) => {
        const linkUrl = String(link.url || '');
        if (
          linkUrl &&
          (linkUrl === input.sheetUrl ||
            (linkUrl.includes('/spreadsheets/d/') &&
              input.sheetUrl &&
              input.sheetUrl.includes(linkUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || '___')))
        ) {
          return {
            ...link,
            lastSyncedAt: syncTime,
            lastSyncSummary: msg,
          };
        }
        return link;
      }
    );
  }

  const processed = created + updated;
  const summary = `Synced ${processed} ${target} row${processed === 1 ? '' : 's'} (${created} added, ${updated} updated).`;
  return {
    nextPayload,
    moduleResolved: target,
    processed,
    created,
    updated,
    summary,
  };
}
